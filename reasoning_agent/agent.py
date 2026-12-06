"""The reasoning agent: one pass per user per day.

    plan = agent.run_day(streams, day, ...)     # decide today's single prompt
    result = agent.answer(plan, "yes", chosen)  # her tap; logs to personal memory

Flow of run_day:
  1. signals     compute_signals(): her data vs her own baseline (code)
  2. rules       match_rules(): GR-SAFETY, gates, personal memory, triggers (code)
  3. slot        safety > period question > nudge > check-in, max 1 prompt a day.
                 The period question is skipped when an import (HealthKit) already logs
                 her periods, and otherwise asked at most every 3 days. Nudges are
                 capped at 3 per 7 days and never on two days in a row.
  4. tips        tools/tip_filter.filter_tips() for each candidate rule (code)
  5. reasoner    ONE call: Claude Opus 5.5 (rule-based fallback if it fails)
  6. post-check  guardrails.check_decision(); on failure use the rule-based decision
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional

from tools.cycle_log import should_ask_period_started
from tools.stress_mood_checkin import CycleData, should_show_checkin
from tools.tip_filter import filter_tips

from .config import AgentConfig
from .guardrails import check_decision
from .knowledge import default_knowledge
from .memory import Answer, InMemoryPersonalMemory, Pattern
from .observations import render, slots
from .reasoner import ReasonerError, RuleBasedReasoner, make_reasoner
from .takeout import fill_context
from .rules import CLINICIAN_LINE, RuleContext, match_rules, safety_log_id
from .signals import compute_signals

MAX_CANDIDATES_TO_MODEL = 3
NO_NUDGE_HOURS = (8, 21)  # nudge_policy: none between 21:00 and 08:00


@dataclass
class DayPlan:
    day: date
    user_id: str
    slot: Optional[str]  # safety | period_question | nudge | checkin | None
    rule_id: Optional[str] = None
    question: Optional[str] = None
    variant: Optional[int] = None  # which observation wording (rotates per user and rule)
    tip_ids: list = field(default_factory=list)
    tips: list = field(default_factory=list)  # tip dicts (with use_alternative)
    message: Optional[str] = None  # safety text
    reasoning: str = ""
    reasoner: Optional[str] = None  # claude | rules | rules-fallback (None = no call made)
    candidates: list = field(default_factory=list)  # RuleMatch, ranked
    deferred: list = field(default_factory=list)  # candidates that lost the slot today
    blocked: dict = field(default_factory=dict)
    post_check: list = field(default_factory=list)
    background: list = field(default_factory=list)
    delivery_time: Optional[str] = None
    signals: object = None


@dataclass
class AnswerResult:
    shown: list  # what she sees after her tap: tip texts, clinician line, or nothing
    logged: dict


def delivery_time(profile) -> str:
    """First preferred window that is inside 08:00-21:00 (and outside her quiet hours)."""
    for w in profile.preferred_windows or []:
        start = w.split("-")[0]
        h = int(start.split(":")[0])
        if NO_NUDGE_HOURS[0] <= h < NO_NUDGE_HOURS[1]:
            return start
    return "12:00"


class ReasoningAgent:
    def __init__(self, memory=None, config: Optional[AgentConfig] = None, knowledge=None, reasoner=None):
        self.config = config or AgentConfig()
        self.knowledge = knowledge or default_knowledge()
        self.memory = memory or InMemoryPersonalMemory()
        self.reasoner = reasoner or make_reasoner(self.config)
        self.fallback = RuleBasedReasoner()

    # ------------------------------------------------------------ one day

    def run_day(self, streams, day: date, history_start: date, onboarding_start: Optional[date] = None,
                checkin_filter=None) -> DayPlan:
        profile = streams.profile
        uid = profile.user_id
        s = compute_signals(streams, day, history_start, onboarding_start, checkin_filter)
        ctx = RuleContext(s, profile, self.memory, uid, self.knowledge, self.config,
                          periods=s.cycle.logged_periods())
        m = match_rules(ctx)
        plan = DayPlan(day, uid, None, candidates=m.candidates, blocked=m.blocked, background=m.background,
                       signals=s, delivery_time=delivery_time(profile))

        # Safety overrides everything, including personal memory.
        if m.safety:
            plan.slot, plan.message = "safety", m.safety.message
            plan.reasoning = f"GR-SAFETY: {m.safety.reason}"
            plan.rule_id = safety_log_id(m.safety)
            self.memory.record_nudge(uid, day, plan.rule_id, "shown")
            return plan

        # The period question goes first: every phase depends on it.
        if self.period_question_due(streams, s, day):
            plan.slot, plan.deferred = "period_question", list(m.candidates)
            self.memory.record_nudge(uid, day, "period_question", "shown")
            return plan

        if m.candidates:
            capped = self.nudge_cap(uid, day)
            if capped:
                esc = [c for c in m.candidates if c.escalate]  # know_06 is exempt from the cap
                if not esc:
                    plan.blocked["*"] = capped
                    plan.deferred = list(m.candidates)
                m.candidates = esc
            if m.candidates:
                self._decide_nudge(plan, ctx, m)
                if plan.slot == "nudge":
                    return plan

        plan.slot = "checkin" if self.checkin_due(s, day) else None
        return plan

    # ------------------------------------------------------------ slot rules

    def period_question_due(self, streams, s, day) -> bool:
        """cycle_log's window, minus days an import already covers, at most every N days."""
        if not should_ask_period_started(day, s.cycle):
            return False
        if any(p.source not in ("onboarding", "user_tap", "period_app_export")
               and p.start >= day - timedelta(days=60)
               for p in s.cycle.periods):
            return False  # HealthKit / a wearable is logging her periods: no need to ask
        every = self.config.period_question_every_days
        return not any(n["rule_id"] == "period_question" and 0 < (day - n["day"]).days < every
                       for n in self.memory.nudge_log(s.cycle.user_id))

    def nudge_cap(self, uid, day) -> Optional[str]:
        nudges = [n for n in self.memory.nudge_log(uid) if n["rule_id"].startswith("know_")]
        if not self.config.allow_consecutive_nudges and any((day - n["day"]).days == 1 for n in nudges):
            return "nudged yesterday (never two days in a row)"
        week = [n for n in nudges if 0 < (day - n["day"]).days < 7]
        if len(week) >= self.config.max_nudges_per_week:
            return f"weekly cap reached ({len(week)} nudges in the last 7 days)"
        return None

    @staticmethod
    def checkin_due(s, day) -> bool:
        cycle = CycleData(period_starts=s.cycle.logged_periods(),
                          hormonal_contraception=s.cycle.hormonal_contraception)
        return should_show_checkin(day, cycle, False).show

    def _decide_nudge(self, plan, ctx, m):
        s, profile = ctx.s, ctx.profile
        filtered = {}
        kept = []
        for c in m.candidates:
            tips = filter_tips(
                self.knowledge.tips, c.rule_id,
                user_profile={"flags": profile.avoid_if_flags(), "allergies": profile.allergies,
                              "avoided_foods": profile.avoided_foods, "diet": profile.diet,
                              "chosen_before": self.memory.chosen_tips(ctx.user_id)},
                context={"flags": s.context_flags, "steps_below_baseline": s.steps_below_baseline},
                history=self.memory.tip_history(ctx.user_id), demo=self.config.allow_unverified_tips,
                today=s.day)
            tips = fill_context(tips, s.takeout)  # food tips name only her own restaurant and items
            # A yes must lead somewhere: skip rules with no tip left (know_06 shows the clinician line).
            if tips or c.escalate or c.rule_id == "know_20":
                filtered[c.rule_id] = tips
                kept.append(c)
            else:
                plan.blocked[c.rule_id] = "no tip passed the filter today"
        kept = kept[:MAX_CANDIDATES_TO_MODEL]
        if not kept:
            return
        # The user-facing question is rendered in code: an observation of her data + the fixed ask.
        sv = slots(s, self.memory, ctx.user_id)
        log = self.memory.nudge_log(ctx.user_id)
        rendered = {c.rule_id: render(self.knowledge.rules[c.rule_id], sv,
                                      [n.get("variant") for n in log
                                       if n["rule_id"] == c.rule_id and n.get("variant") is not None])
                    for c in kept}
        payload = self.build_payload(ctx, kept, filtered, m.background, {k: v[0] for k, v in rendered.items()},
                                     m.learning_phase)
        decision = self._call(payload)
        plan.post_check += [f"Claude call failed, used the rule-based choice: {n}" for n in decision.notes]
        cands = {c.rule_id: c for c in kept}
        phase_known = any(p.kind == "boost" and p.rule_id == "know_06"
                          for p in self.memory.confirmed_patterns(ctx.user_id, s.day))
        qs = {k: v[0] for k, v in rendered.items()}
        res = check_decision(decision, cands, filtered, self.knowledge, profile, phase_known, qs)
        if not res.ok and decision.source != "rules":
            plan.post_check = [f"rejected {decision.source} output: {n}" for n in res.notes]
            decision = self.fallback.decide(payload)
            decision.source = "rules-fallback"
            res = check_decision(decision, cands, filtered, self.knowledge, profile, phase_known, qs)
        plan.post_check += res.notes
        plan.reasoner = decision.source
        plan.reasoning = decision.reasoning
        if not (res.ok and decision.nudge):
            plan.deferred = kept
            return
        plan.slot, plan.rule_id, plan.question = "nudge", decision.rule_id, decision.question
        plan.variant = rendered[decision.rule_id][1]
        if cands[decision.rule_id].deliver_at:
            plan.delivery_time = cands[decision.rule_id].deliver_at
        plan.tip_ids = decision.tip_ids
        by_id = {t["tip_id"]: t for t in filtered.get(decision.rule_id, [])}
        plan.tips = [by_id[t] for t in decision.tip_ids]
        plan.deferred = [c for c in kept if c.rule_id != decision.rule_id]

    def _call(self, payload):
        try:
            return self.reasoner.decide(payload)
        except ReasonerError as e:
            if not self.config.fallback_to_rules:
                raise
            d = self.fallback.decide(payload)
            d.source = "rules-fallback"
            d.notes.append(str(e))
            return d

    def build_payload(self, ctx, candidates, filtered, background, questions=None, learning_phase=1):
        s, p = ctx.s, ctx.profile
        rules = self.knowledge.rules
        cands = []
        for c in candidates:
            r = rules[c.rule_id]
            cands.append({
                "rule_id": c.rule_id, "type": r["type"], "confidence": c.confidence,
                "inferred_state": r.get("inferred_state") or r.get("rule"), "nudge_field": r["nudge"]["nudge_field"],
                "question": (questions or {}).get(c.rule_id) or r["nudge"]["question"], "evidence": c.evidence, "rationale": r.get("rationale", ""),
                "do_not_fire_when": r.get("do_not_fire_when") or r.get("never") or [],
                "her_yes_rate": c.yes_rate, "boosted_by_personal_memory": c.boosted,
                "tips": [{"tip_id": t["tip_id"], "evidence_tier": t["evidence_tier"],
                          "evidence_basis": t.get("evidence_basis", "direct_literature"),
                          "text": t["safety_tags"]["alternative"] if t.get("use_alternative") else t["text"],
                          "when_to_use": t["when_to_use"]} for t in filtered[c.rule_id]],
            })
        answers = self.memory.answers(ctx.user_id)[-10:]
        return {
            "user": {"first_name": p.display_name.split()[0], "age": p.age, "tone": p.tone,
                     "self_reported_diagnoses": p.self_reported_diagnoses},
            "today": s.summary(),
            "candidates": cands,
            "background_notes": background,
            "learning_phase": {
                "phase": learning_phase,
                "meaning": ("phase 1: her first cycle in the app; infer patterns from the domain knowledge"
                            if learning_phase == 1 else
                            "phase 2: at least one full cycle of her own data; personal memory leads, and wins "
                            "over the domain knowledge when they conflict (safety rules still apply)"),
            },
            "personal_memory": {
                "confirmed_patterns": [{"rule_id": x.rule_id, "kind": x.kind, "note": x.note}
                                       for x in self.memory.confirmed_patterns(ctx.user_id, s.day)],
                "recent_answers": [{"date": a.day.isoformat(), "rule_id": a.rule_id, "answer": a.answer}
                                   for a in answers],
                "nudges_last_7_days": [{"date": n["day"].isoformat(), "rule_id": n["rule_id"]}
                                       for n in self.memory.nudge_log(ctx.user_id)
                                       if 0 < (s.day - n["day"]).days <= 7],
            },
        }

    # ------------------------------------------------------------ her answer

    def answer(self, plan: DayPlan, answer: Optional[str], chosen_tip: Optional[str] = None) -> AnswerResult:
        """Handle her yes / no / no answer to today's nudge, and log it."""
        if plan.slot != "nudge":
            return AnswerResult([], {})
        uid, day, rid = plan.user_id, plan.day, plan.rule_id
        ans = answer if answer in ("yes", "no") else "none"
        self.memory.record_nudge(uid, day, rid, ans, plan.variant)
        self.memory.record_answer(uid, Answer(day, rid, ans, plan.question))
        shown = []
        if ans == "yes":
            if rid == "know_06":  # escalation: the clinician line instead of tips (plus optional follow-ups)
                shown = [CLINICIAN_LINE] + [self._tip_text(t) for t in plan.tips]
            elif rid == "know_20":  # store a user-confirmed stress week; no tips, never cite the orders
                self.memory.add_pattern(uid, Pattern("know_10", "confirmed_stress_week", day,
                                                     date.fromordinal(day.toordinal() + 6),
                                                     "she said this week was stressful (know_20)"))
                yes = [a for a in self.memory.answers(uid, "know_20") if a.answer == "yes"]
                if len(yes) >= 2 and not any(p.kind == "confirmed_food_stress_pattern"
                                             for p in self.memory.confirmed_patterns(uid, day)):
                    self.memory.add_pattern(uid, Pattern("know_28", "confirmed_food_stress_pattern", day, None,
                                                         "she confirmed twice that takeout weeks are stressful "
                                                         "(know_20); stage 2 unlocks once one full "
                                                         "cycle of data is in"))
            else:
                shown = [self._tip_text(t) for t in plan.tips]
            self.memory.record_tips(uid, day, rid, plan.tip_ids, chosen_tip if chosen_tip in plan.tip_ids else None)
        return AnswerResult(shown, {"rule_id": rid, "answer": ans, "chosen_tip": chosen_tip})

    @staticmethod
    def _tip_text(t):
        return t["safety_tags"]["alternative"] if t.get("use_alternative") else t["text"]
