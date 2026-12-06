"""The reasoning agent: one pass per user per day.

    plan = agent.run_day(streams, day, ...)     # decide today's single prompt
    result = agent.answer(plan, "yes", chosen)  # her tap; written to Personal_Memory

Order of the day (GR check_order: crisis, safety_gate, protected_patterns,
nudge_rules, tip_screen, language), one prompt a day at most (GR R1):

  1. signals     compute_signals(): her data vs her own baseline (code)
  2. PC          her Personal Context file: cycle_state and check-in scores updated
                 (tools/personal_context.py)
  3. GR gate     safety_gate (GR-SAFETY low mood, crisis pause, her pause), then
                 track_protected (P1-P8, E1/E2 messages) (tools/guardrail_check.py)
  4. rules       match_rules(): medical safety, gates, cooldown, triggers (code)
  5. slot        safety > period question > nudge > check-in. The period question is
                 skipped when an import (HealthKit) already logs her periods.
  6. PC filter   personal_context.filter_rules(): her overrides and food stage
  7. GR nudge    nudge_allowed() for each candidate at its delivery time (R1-R10)
  8. tips        tip_filter.filter_tips() -> GR screen_tips() -> ranked by PC tip weight
  9. reasoner    ONE call: Claude Opus 5.5 (rule-based fallback if it fails)
 10. post-check  guardrails.check_decision(); on failure use the rule-based decision
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Optional

from tools import personal_context as PC
from tools.cycle_log import should_ask_period_started
from tools.stress_mood_checkin import CycleData, should_show_checkin
from tools.tip_filter import filter_tips

from . import guardrails as GR
from .config import AgentConfig
from .guardrails import check_decision
from .knowledge import default_knowledge
from .memory import PersonalMemory
from .observations import render, slots
from .reasoner import ReasonerError, RuleBasedReasoner, make_reasoner
from .rules import CLINICIAN_LINE, SUPPORT_MESSAGE, RuleContext, match_rules, safety_log_id
from .signals import compute_signals

MAX_CANDIDATES_TO_MODEL = 3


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
    message: Optional[str] = None  # safety / escalation text
    show_resources: bool = False  # GR-SAFETY: show support resources with the message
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


def _hhmm(t: str) -> int:
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def _fmt(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


def delivery_time(profile, gr, preferred: Optional[str] = None, busy=()) -> str:
    """When today's nudge goes out.

    Her first preferred window outside GR quiet hours (R3, 21:00-08:00), or the
    event time for know_11 / know_16. If a busy calendar event covers that time,
    it moves to the end of the event, as long as that is still before quiet hours.
    """
    r3 = gr["nudge_rules"]["R3"]
    open_from, open_to = _hhmm(r3["end"]), _hhmm(r3["start"])  # 08:00 .. 21:00
    t = None
    if preferred:
        t = _hhmm(preferred)
    else:
        for w in profile.preferred_windows or []:
            m = _hhmm(w.split("-")[0])
            if open_from <= m < open_to:
                t = m
                break
    t = 12 * 60 if t is None else t
    moved = t
    for start, end in sorted(busy):
        s, e = start.hour * 60 + start.minute, end.hour * 60 + end.minute
        if end.date() > start.date():
            e = 24 * 60
        if s <= moved < e:
            moved = e
    return _fmt(moved if moved < open_to else t)


class ReasoningAgent:
    def __init__(self, memory=None, config: Optional[AgentConfig] = None, knowledge=None, reasoner=None, gr=None):
        self.config = config or AgentConfig()
        self.knowledge = knowledge or default_knowledge()
        self.gr = gr or GR.gr()
        self.memory = memory or PersonalMemory(gr=self.gr)
        self.reasoner = reasoner or make_reasoner(self.config)
        self.fallback = RuleBasedReasoner()

    # ------------------------------------------------------------ one day

    def run_day(self, streams, day: date, history_start: date, onboarding_start: Optional[date] = None,
                checkin_filter=None) -> DayPlan:
        profile = streams.profile
        uid = profile.user_id
        s = compute_signals(streams, day, history_start, onboarding_start, checkin_filter)
        pc = self._update_pc(uid, day, profile, s)
        ctx = RuleContext(s, profile, self.memory, uid, self.knowledge, self.config,
                          periods=s.cycle.logged_periods())
        plan = DayPlan(day, uid, None, signals=s,
                       delivery_time=delivery_time(profile, self.gr, busy=s.calendar_busy))
        try:
            return self._plan(plan, pc, ctx, streams)
        finally:
            self.memory.save(uid)

    def _update_pc(self, uid, day, profile, s):
        """Today's cycle state and recent check-in scores into her PC file."""
        pc = self.memory.pc(uid, day, profile)
        PC.update_cycle_state(pc, day, s.cycle.logged_periods(), self.gr, signals=s.context_flags,
                              hormonal=s.cycle.hormonal_contraception)
        for d, c in sorted(s.checkins_by_day.items()):
            if (day - d).days <= 7:
                PC.add_checkin(pc, d, c.mood, c.stress)
        return pc

    def _plan(self, plan, pc, ctx, streams):
        s, uid, day = ctx.s, ctx.user_id, ctx.day
        safety_log = self.memory.safety_log(uid)

        # GR first: crisis pause, her own pause, GR-SAFETY low mood.
        gate = GR.safety_gate(pc, day, safety_log, self.gr)
        if gate["stop"]:
            plan.reasoning = gate["reason"]
            if gate["show_resources"]:
                plan.slot, plan.message, plan.show_resources = "safety", SUPPORT_MESSAGE, True
                plan.rule_id = "GR-SAFETY:low_mood"
                self.memory.record_delivery(uid, day, plan.rule_id)
            return plan

        # Protected patterns: quiet tracking, and an E1/E2 message uses the day's prompt.
        cs = pc["cycle_state"]
        protected = {}
        if not any(e.get("type") == "protected" and e.get("date") == day.isoformat() for e in safety_log):
            protected = GR.track_protected({"nights_under_4h_last_7": s.nights_under_4h_7d}, safety_log, day,
                                           self.gr, cs.get("current_phase"), cs.get("cycle_number"))
            if protected["message"]:
                msg = protected["message"]
                plan.slot, plan.message = "safety", msg["text"]
                plan.rule_id = f"GR-{msg['level']}:{msg['pattern']}"
                plan.reasoning = f"protected pattern {msg['pattern']} at {msg['level']}"
                self.memory.record_delivery(uid, day, plan.rule_id)
                return plan
        protected_active = list(protected.get("occurrences", []))

        m = match_rules(ctx)
        plan.candidates, plan.blocked, plan.background = m.candidates, m.blocked, m.background

        # Medical safety from the knowledge file (severe pain, long bleeding, missed periods).
        if m.safety:
            plan.slot, plan.message = "safety", m.safety.message
            plan.reasoning = f"GR-SAFETY: {m.safety.reason}"
            plan.rule_id = safety_log_id(m.safety)
            self.memory.record_delivery(uid, day, plan.rule_id)
            return plan

        # The period question goes next: every phase depends on it.
        if self.period_question_due(s, day):
            plan.slot, plan.deferred = "period_question", list(m.candidates)
            self.memory.record_delivery(uid, day, "period_question")
            return plan

        if m.candidates:
            m.candidates = self._personal_and_gr_filter(plan, pc, ctx, m.candidates, safety_log)
            if m.candidates:
                self._decide_nudge(plan, pc, ctx, m, protected_active)
                if plan.slot == "nudge":
                    self.memory.record_delivery(uid, day, plan.rule_id, variant=plan.variant)
                    return plan

        plan.slot = "checkin" if self.checkin_due(s, day) else None
        return plan

    def _personal_and_gr_filter(self, plan, pc, ctx, candidates, safety_log):
        """PC.filter_rules (her overrides, food stage), then GR nudge_allowed at the delivery time."""
        uid, day = ctx.user_id, ctx.day
        history = self.memory.nudge_history(uid)
        kept_ids, dropped = PC.filter_rules(pc, [c.rule_id for c in candidates], self.gr, history)
        for rid, why in dropped:
            plan.blocked[rid] = f"personal memory: {why}"
        by_id = {c.rule_id: c for c in candidates}
        out = []
        for rid in kept_ids:
            c = by_id[rid]
            t = delivery_time(ctx.profile, self.gr, c.deliver_at, ctx.s.calendar_busy) if c.deliver_at \
                else plan.delivery_time
            now = datetime.combine(day, datetime.strptime(t, "%H:%M").time())
            ok, why = GR.nudge_allowed(pc, now, history, self.gr, rid, safety_log=safety_log,
                                       context_flags=ctx.s.context_flags)
            if ok:
                out.append(c)
            else:
                plan.blocked[rid] = f"GR {why}"
        if candidates and not out:
            plan.deferred = list(candidates)
        return out

    # ------------------------------------------------------------ slot rules

    def period_question_due(self, s, day) -> bool:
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

    @staticmethod
    def checkin_due(s, day) -> bool:
        cycle = CycleData(period_starts=s.cycle.logged_periods(),
                          hormonal_contraception=s.cycle.hormonal_contraception)
        return should_show_checkin(day, cycle, False).show

    def _tips_for(self, pc, ctx, rule_id, protected_active):
        """tip_filter (literature rules and her profile) -> GR screen_tips -> ranked by her PC tip weights."""
        s = ctx.s
        prof = dict(PC.filter_profile(pc), flags=sorted(set(ctx.profile.avoid_if_flags())))
        tips = filter_tips(
            self.knowledge.tips, rule_id, user_profile=prof,
            context={"flags": s.context_flags, "steps_below_baseline": s.steps_below_baseline},
            history=self.memory.tip_history(ctx.user_id), demo=self.config.allow_unverified_tips, today=s.day)
        sleep_h = s.sleep_last_night_min / 60 if s.sleep_last_night_min is not None else None
        tips, _ = GR.screen_tips(tips, self.gr, s.context_flags, sleep_h, protected_active)
        return sorted(tips, key=lambda t: -PC.tip_weight(pc, t))  # stable: tip_filter order breaks ties

    def _decide_nudge(self, plan, pc, ctx, m, protected_active):
        s, profile = ctx.s, ctx.profile
        filtered = {}
        kept = []
        for c in m.candidates:
            tips = self._tips_for(pc, ctx, c.rule_id, protected_active)
            # A yes must lead somewhere: skip rules with no tip left (know_06 shows the clinician line).
            if tips or c.escalate or c.rule_id == "know_20":
                filtered[c.rule_id] = tips
                kept.append(c)
            else:
                plan.blocked[c.rule_id] = "no tip passed the filters today"
        kept = kept[:MAX_CANDIDATES_TO_MODEL]
        if not kept:
            return
        # The user-facing question is rendered in code: an observation of her data + the fixed ask.
        sv = slots(s, self.knowledge.policy["observation_phrases"], self.memory, ctx.user_id)
        log = self.memory.nudge_log(ctx.user_id)
        rendered = {c.rule_id: render(self.knowledge.rules[c.rule_id], sv,
                                      [n.get("variant") for n in log
                                       if n["rule_id"] == c.rule_id and n.get("variant") is not None])
                    for c in kept}
        qs = {k: v[0] for k, v in rendered.items()}
        payload = self.build_payload(ctx, pc, kept, filtered, m.background, qs, m.learning_phase)
        decision = self._call(payload)
        plan.post_check += [f"Claude call failed, used the rule-based choice: {n}" for n in decision.notes]
        cands = {c.rule_id: c for c in kept}
        phase_known = self.memory.phase_pattern_known(ctx.user_id)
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
            plan.delivery_time = delivery_time(profile, self.gr, cands[decision.rule_id].deliver_at,
                                               s.calendar_busy)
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

    def build_payload(self, ctx, pc, candidates, filtered, background, questions=None, learning_phase=1):
        s, p = ctx.s, ctx.profile
        rules = self.knowledge.rules
        cands = []
        for c in candidates:
            r = rules[c.rule_id]
            cands.append({
                "rule_id": c.rule_id, "type": r["type"], "confidence": c.confidence,
                "inferred_state": r.get("inferred_state") or r.get("rule"), "nudge_field": r["nudge"]["nudge_field"],
                "question": (questions or {}).get(c.rule_id) or r["nudge"]["question"], "evidence": c.evidence,
                "rationale": r.get("rationale", ""),
                "do_not_fire_when": r.get("do_not_fire_when") or r.get("never") or [],
                "her_yes_rate": c.yes_rate,
                "tips": [{"tip_id": t["tip_id"], "evidence_tier": t["evidence_tier"],
                          "evidence_basis": t.get("evidence_basis", "direct_literature"),
                          "text": t["safety_tags"]["alternative"] if t.get("use_alternative") else t["text"],
                          "when_to_use": t["when_to_use"],
                          "her_weight": PC.tip_weight(pc, t)} for t in filtered[c.rule_id]],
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
                            "over the domain knowledge when they conflict (GR and safety rules still apply)"),
            },
            "personal_memory": {
                "pattern_overrides": [{"rule_id": o["lit_id"], "phase": o["phase"], "status": o["status"],
                                       "stance": o["level"] or o["user_stance"]}
                                      for o in pc["pattern_overrides"] if o["status"] != "expired"],
                "food_stage": pc["food_pattern"]["food_stage"],
                "recent_answers": [{"date": a.day.isoformat(), "rule_id": a.rule_id, "answer": a.answer}
                                   for a in answers if a.rule_id != "know_06"],
                "nudges_last_7_days": [{"date": n["day"].isoformat(), "rule_id": n["rule_id"]}
                                       for n in self.memory.nudge_log(ctx.user_id)
                                       if 0 < (s.day - n["day"]).days <= 7],
            },
        }

    # ------------------------------------------------------------ her answer

    def answer(self, plan: DayPlan, answer: Optional[str], chosen_tip: Optional[str] = None) -> AnswerResult:
        """Handle her Yes / No / I'm not sure (or no answer) to today's nudge, and write it to her memory.

        Where it is written is GR's call (guardrail_check.record_route): know_06 answers go
        to the safety log only; a No to a stress pattern can become a PC override; "I'm not
        sure" records nothing; no answer only counts toward nudge fatigue.
        """
        if plan.slot != "nudge":
            return AnswerResult([], {})
        uid, day, rid = plan.user_id, plan.day, plan.rule_id
        ans = answer if answer in ("yes", "no", "not_sure") else None
        pc = self.memory.pc(uid)
        route = self.memory.record_answer(uid, day, rid, ans)
        self.memory.record_delivery(uid, day, rid, ans or "none", plan.variant)
        shown = []
        if ans == "yes":
            if rid == "know_06":  # escalation: the clinician line instead of tips (plus optional follow-ups)
                shown = [CLINICIAN_LINE] + [self._tip_text(t) for t in plan.tips]
                log = self.memory.safety_log(uid)
                if log and log[-1].get("type") == "know_06":
                    log[-1]["clinician_line_shown"] = True
            elif rid != "know_20":  # know_20 only records a stress week (PC food_pattern); no tips
                shown = [self._tip_text(t) for t in plan.tips]
                support = self.knowledge.rules[rid]["nudge"].get("support_line")
                if support:  # know_29: a support resource with the tips
                    shown.append(support)
            if plan.tips and rid != "know_06":
                self.memory.record_tips(uid, day, rid, plan.tips, chosen_tip if chosen_tip in plan.tip_ids else None)
        self.memory.save(uid)
        return AnswerResult(shown, {"rule_id": rid, "answer": ans, "chosen_tip": chosen_tip, "route": route,
                                    "food_stage": pc["food_pattern"]["food_stage"]})

    @staticmethod
    def _tip_text(t):
        return t["safety_tags"]["alternative"] if t.get("use_alternative") else t["text"]
