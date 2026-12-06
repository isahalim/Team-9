"""Code before the model: match today's signals to rules in reasoning_knowledge.json.

Each nudge rule (know_01 ... know_16, plus the know_20 question) has a trigger
function that encodes its `trigger.threshold` and `do_not_fire_when` in code.
A rule only reaches the model if it matched here. The model can then decide
not to nudge, or pick among the matched rules, but it can never add one.

Order of checks for every rule:
  1. GR-SAFETY first (crisis / clinician). If it fires, nothing else runs today.
  2. Hard gates: profile flags (eating-disorder flag, food or activity opt-out),
     phase reliability for cycle rules, enough baseline data.
  3. Personal memory: a mute pattern, two recent "no"s, or the cooldown blocks
     a rule; a boost pattern ranks it higher. Memory can never unblock a gate
     or a guardrail.
  4. The rule's own two-signal trigger.
Then candidates are ranked: escalation first, then confidence (High, Medium,
Low), then personal memory (boost, then her yes-rate for the rule), then
product tie-breaks: a fresh receipt event first, then cycle-specific rules
before "any phase" rules.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional

from .knowledge import CONFIDENCE_RANK, confidence_level

FOOD_RULES = {"know_01", "know_02", "know_09", "know_11", "know_20", "know_28"}
ACTIVITY_RULES = {"know_03", "know_12", "know_13"}
PREDICTED_PHASE_RULES = {"know_01", "know_02", "know_03"}  # need a reliable prediction
STEP_RULES = {"know_03", "know_12", "know_13"}  # know_22: never on a bleeding-day dip
CRAVING_WORDS = {"sweet", "salty", "chocolate"}

SUPPORT_MESSAGE = ("It sounds like things have been really hard lately. You don't have to handle this alone: "
                   "talking to someone you trust, your doctor, or a support line can help. "
                   "In the US you can call or text 988 any time.")
CLINICIAN_LINE = "This pattern is worth mentioning to a clinician."


@dataclass
class SafetyAction:
    kind: str  # crisis_support | clinician
    reason: str
    message: str


@dataclass
class RuleMatch:
    rule_id: str
    confidence: str
    evidence: list
    boosted: bool = False
    yes_rate: Optional[float] = None
    escalate: bool = False
    deliver_at: Optional[str] = None  # event-driven rules (know_11, know_16): right after the receipt
    cycle_specific: bool = False  # tied to a cycle phase (product choice: wins ties)
    personal_first: bool = False  # learning phase 2: her own history ranks before literature confidence

    def rank_key(self):
        conf = CONFIDENCE_RANK.get(self.confidence, 9)
        mine = (0 if self.boosted else 1, -(self.yes_rate if self.yes_rate is not None else 0.5))
        order = (*mine, conf) if self.personal_first else (conf, *mine)
        return (0 if self.escalate else 1, *order, 0 if self.deliver_at else 1,
                0 if self.cycle_specific else 1, self.rule_id)


@dataclass
class MatchResult:
    safety: Optional[SafetyAction] = None
    candidates: list = field(default_factory=list)  # ranked RuleMatch
    blocked: dict = field(default_factory=dict)  # rule_id -> why it did not fire (gates/memory only)
    background: list = field(default_factory=list)  # context notes from background rules
    learning_phase: int = 1  # 1: first cycle, domain knowledge leads; 2: personal memory leads


@dataclass
class RuleContext:
    s: object  # DaySignals
    profile: object
    memory: object
    user_id: str
    knowledge: object
    config: object
    periods: list = field(default_factory=list)  # her logged periods (cycle_log.UserCycle.logged_periods())

    @property
    def day(self) -> date:
        return self.s.day

    def yes_within(self, rule_id, days):
        return any(a.answer == "yes" and (self.day - a.day).days <= days for a in self.memory.answers(self.user_id, rule_id))

    def ever_yes(self, rule_id):
        return any(a.answer == "yes" for a in self.memory.answers(self.user_id, rule_id))


# ---------------------------------------------------------------- safety


def check_safety(ctx: RuleContext) -> Optional[SafetyAction]:
    s, p = ctx.s, ctx.profile
    recent = {n["rule_id"] for n in ctx.memory.nudge_log(ctx.user_id) if (ctx.day - n["day"]).days < 7}
    if s.mood_one_streak >= 3:
        return SafetyAction("crisis_support", f"mood 1/5 on {s.mood_one_streak} check-ins in a row", SUPPORT_MESSAGE)
    if s.severe_pain_today and not seen_pain_safety(ctx):
        # Shown once per pattern. After that, severe period pain gets know_04 tips
        # (the tip filter still drops tips tagged severe_pain_checkin).
        return SafetyAction("clinician", "severe pain logged today",
                            "Severe pain is worth checking with a clinician, especially if it's new or getting worse.")
    if s.bleeding_days_this_period > 8 and "GR-SAFETY:bleeding" not in recent:
        return SafetyAction("clinician", f"bleeding logged on {s.bleeding_days_this_period} days this period",
                            "Bleeding for this long is worth checking with a clinician.")
    if s.days_since_last_start is not None and s.days_since_last_start > 60 and not s.bleeding_today \
            and "GR-SAFETY:missed" not in recent:
        return SafetyAction("clinician", f"no period logged for {s.days_since_last_start} days",
                            "Cycle length naturally varies, but if periods are missing for months it's worth "
                            "talking to a clinician.")
    return None


def seen_pain_safety(ctx) -> bool:
    return any(n["rule_id"] == "GR-SAFETY:pain" for n in ctx.memory.nudge_log(ctx.user_id))


def safety_log_id(action: SafetyAction) -> str:
    if action.kind == "crisis_support":
        return "GR-SAFETY:crisis"
    r = action.reason
    return "GR-SAFETY:pain" if "pain" in r else "GR-SAFETY:bleeding" if "bleeding" in r else "GR-SAFETY:missed"


# ---------------------------------------------------------------- triggers
# Each returns a list of evidence strings if the rule fires, else None.


def _late_luteal(s):
    return s.phase.reliable and s.phase.phase == "late_luteal"


def t_know_01(ctx):
    s = ctx.s
    if not _late_luteal(s):
        return None
    cravings = CRAVING_WORDS & set(s.recent_cravings)
    if cravings:
        return [f"late luteal (day {s.phase.days_to_next} before predicted period)",
                f"craving check-in in last 3 days: {', '.join(sorted(cravings))}"]
    base = s.food_orders_follicular_per3d
    if base is not None and s.food_orders_3d >= 2 and s.food_orders_3d > base:
        # Medium confidence: a purchase-only trigger also needs her own history.
        if ctx.ever_yes("know_01"):
            return [f"late luteal (day {s.phase.days_to_next} before predicted period)",
                    f"{s.food_orders_3d} food orders in 3 days vs her follicular {base:.1f}",
                    "she said yes to this question before"]
    return None


def t_know_03(ctx):
    s = ctx.s
    if not (s.phase.reliable and s.phase.phase in ("luteal", "late_luteal")):
        return None
    if ctx.s.pain_today:
        return None
    if not s.steps_7d_below_baseline:
        return None
    second = []
    if s.low_mood_this_week:
        second.append("low-mood check-in this week")
    hi = [c for c in s.checkins_by_day.values() if c.day >= ctx.day - timedelta(days=7) and (c.stress or 0) >= 4]
    if hi:
        second.append("high-stress check-in this week")
    if ctx.yes_within("know_03", 40):
        second.append("she said yes to this question last cycle")
    if not second:
        return None
    return [f"{s.phase.phase} phase", f"7-day mean steps {s.steps_7d_mean:.0f} vs her typical {s.steps_median:.0f}"] + second


def t_know_04(ctx):
    s = ctx.s
    if not s.bleeding_today or s.phase.cycle_day is None:
        return None
    if s.severe_pain_today and not seen_pain_safety(ctx):
        return None  # SAFETY handles it the first time
    if s.phase.cycle_day <= 2:
        return [f"bleeding day {s.phase.cycle_day + 1}"]
    if ctx.ever_yes("know_04"):
        return [f"bleeding day {s.phase.cycle_day + 1}", "she said yes to cramps before"]
    return None


def t_know_06(ctx):
    """Premenstrual low-mood pattern in 2 consecutive cycles, clearing after the period."""
    s = ctx.s
    if s.phase.cycle_day is None or not 4 <= s.phase.cycle_day <= 12:
        return None
    starts = _logged_starts(ctx)
    if len(starts) < 2:
        return None
    cks = s.checkins_by_day
    yes_low = {a.day for r in ("know_12", "know_14") for a in ctx.memory.answers(ctx.user_id, r) if a.answer == "yes"}
    hits = []
    for st in starts[-2:]:
        pre = [cks[d].mood for d in cks if st - timedelta(days=7) <= d < st and cks[d].mood is not None]
        post = [cks[d].mood for d in cks if st + timedelta(days=1) <= d <= st + timedelta(days=10)
                and d < ctx.day and cks[d].mood is not None]
        low_pre = sum(1 for m in pre if m <= 2) + sum(1 for d in yes_low if st - timedelta(days=7) <= d < st)
        low_post = sum(1 for m in post if m <= 2)
        if not pre or not post or low_pre == 0 or low_post:
            return None  # no dip before, or it did not clear after the period started
        if sum(post) / len(post) <= sum(pre) / len(pre):
            return None
        hits.append(f"cycle starting {st.isoformat()}: {low_pre} low-mood check-in(s) in the week before, "
                    f"mood {sum(pre) / len(pre):.1f} before vs {sum(post) / len(post):.1f} after")
    return hits


def _logged_starts(ctx):
    """Period starts in her log up to today."""
    starts = sorted(p[0] if isinstance(p, tuple) else p for p in ctx.periods)
    return [st for st in starts if st <= ctx.day]


def t_know_07(ctx):
    s = ctx.s
    in_window = s.bleeding_today or _late_luteal(s)
    if not in_window or not s.sleep_below_typical:
        return None
    if not (s.pms_symptoms_this_cycle or s.pain_this_cycle):
        return None
    where = "bleeding day" if s.bleeding_today else "late luteal"
    what = "period pain" if s.pain_this_cycle else "premenstrual symptoms"
    return [f"{where}", f"slept {abs(s.sleep_delta_min):.0f} min under her typical", f"{what} logged this cycle"]


def t_know_08(ctx):
    s, p = ctx.s, ctx.profile
    if not (p.perimenopause or ((p.age or 0) >= 40 and any(x.kind == "perimenopause" for x in
                                                           ctx.memory.confirmed_patterns(ctx.user_id, ctx.day)))):
        return None
    second = []
    if s.recent_low_mood:
        second.append("low-mood check-in in the last 2 days")
    if s.below_typical_nights_7d >= 2:
        second.append(f"{s.below_typical_nights_7d} below-typical nights this week")
    if not second:
        return None
    return ["perimenopause flag in her profile"] + second


def t_know_09(ctx):
    s = ctx.s
    if not s.sleep_short:
        return None
    if ctx.profile.shift_worker:
        return None
    return [f"slept {s.sleep_last_night_min / 60:.1f} h vs her typical {s.sleep_median_min / 60:.1f} h"]


def t_know_10(ctx):
    s = ctx.s
    signal1 = None
    if s.high_stress_recent:
        signal1 = f"stress check-in {s.last_checkin.stress}/5, top of her own range"
    elif any(x.kind == "confirmed_stress_week" for x in ctx.memory.confirmed_patterns(ctx.user_id, ctx.day)):
        signal1 = "she confirmed a stressful week (know_20 answer)"
    if not signal1:
        return None
    if s.steps_above_baseline and not s.sleep_below_typical:
        return None  # already active above baseline
    second = []
    if s.sleep_below_typical:
        second.append(f"slept {abs(s.sleep_delta_min):.0f} min under her typical")
    if s.steps_below_baseline:
        second.append(f"steps yesterday {s.steps_yesterday_ratio:.0%} of her typical")
    if not second:
        return None
    return [signal1] + second


def t_know_11(ctx):
    """Event-driven: a timed sweet receipt today (Gmail receipts) + a second signal."""
    s = ctx.s
    if not s.sweet_buy_time:
        return None
    second = []
    if s.recent_low_mood:
        second.append("low-mood check-in recently")
    if s.sleep_below_typical:
        second.append(f"slept {abs(s.sleep_delta_min):.0f} min under her typical")
    if s.steps_below_baseline:
        second.append("steps below her typical yesterday")
    if not second:
        return None
    return [f"sweet item on a receipt at {s.sweet_buy_time:%H:%M}"] + second


def t_know_12(ctx):
    s = ctx.s
    if s.pain_today or s.yesterday_was_bleeding:
        return None
    if not s.steps_very_low:
        return None
    first = []
    if s.recent_low_mood:
        first.append("low-mood check-in in the last 2 days")
    if s.steps_day_before_below:
        first.append("steps also below typical the day before")
    if not first:
        return None
    return first + [f"steps yesterday {s.steps_yesterday_ratio:.0%} of her typical"]


def t_know_13(ctx):
    s = ctx.s
    if s.steps_7d_mean is None or s.steps_7d_mean >= 7000:
        return None
    if ctx.s.pain_today:
        return None
    # Medium confidence: needs a second signal (check-in or her own history).
    second = []
    if s.low_mood_this_week:
        second.append("low-mood check-in this week")
    if any((c.stress or 0) >= 4 for c in s.checkins_by_day.values() if c.day >= ctx.day - timedelta(days=7)):
        second.append("high-stress check-in this week")
    if ctx.ever_yes("know_13"):
        second.append("she said yes to this question before")
    if not second:
        return None
    return [f"7-day mean {s.steps_7d_mean:.0f} steps/day (non-bleeding days, {s.steps_7d_days} days)"] + second


def t_know_14(ctx):
    s = ctx.s
    if not s.sleep_below_typical:
        return None
    second = []
    if s.recent_low_mood:
        second.append("low-mood check-in in the last 2 days")
    if s.below_typical_nights_7d >= 2:
        second.append(f"{s.below_typical_nights_7d} below-typical nights this week")
    if s.steps_below_baseline:
        second.append("steps below her typical yesterday")
    if not second:
        return None
    return [f"slept {abs(s.sleep_delta_min):.0f} min under her typical"] + second


def t_know_15(ctx):
    s = ctx.s
    if s.weather is None or not s.weather.overcast:
        return None
    second = []
    if s.recent_low_mood:
        second.append("low-mood check-in in the last 2 days")
    if s.steps_below_baseline:
        second.append("steps below her typical yesterday")
    if s.sleep_below_typical:
        second.append("short night")
    if not second:
        return None
    return [f"{s.weather.condition} today"] + second


def t_know_16(ctx):
    """Event-driven: short night + an afternoon caffeine receipt that is unusual for her."""
    s = ctx.s
    if not (s.sleep_below_typical and s.pm_caffeine_buy_time):
        return None
    if s.pm_caffeine_usual_rate is None or s.pm_caffeine_usual_rate >= 0.5:
        return None  # afternoon caffeine is normal for her, or no receipt history yet
    return [f"slept {abs(s.sleep_delta_min):.0f} min under her typical",
            f"caffeine receipt at {s.pm_caffeine_buy_time:%H:%M}; she buys afternoon caffeine on "
            f"{s.pm_caffeine_usual_rate:.0%} of days"]


# Stage 2 of the food / spending guardrail (global_policy.personal_override). Tunable.
UNLOCK_MIN_STARTS = 2  # two period starts logged while using the app = one complete cycle of data
UNLOCK_NO_LOG_DAYS = 35  # if she does not log periods: about one cycle plus a week
UNLOCK_MIN_YES = 2  # yes answers to the know_20 question, at least a week apart


def learning_phase(ctx) -> int:
    """1 during her first cycle in the app (domain knowledge leads), 2 after it (personal memory leads)."""
    logged = _logged_starts(ctx)
    if not logged:  # she doesn't log periods: fall back to days of data
        return 2 if ctx.s.data_days >= UNLOCK_NO_LOG_DAYS else 1
    first_day = ctx.day - timedelta(days=ctx.s.data_days)
    in_app = [st for st in logged if st >= first_day]  # an imported period-app history doesn't count
    return 2 if len(in_app) >= UNLOCK_MIN_STARTS else 1


def food_stress_unlocked(ctx) -> bool:
    """Stage 2: learning phase 2 (one full cycle of data), and she confirmed the pattern herself twice."""
    if learning_phase(ctx) < 2:
        return False
    yes_days = sorted(a.day for a in ctx.memory.answers(ctx.user_id, "know_20") if a.answer == "yes")
    separate = [d for i, d in enumerate(yes_days) if i == 0 or (d - yes_days[i - 1]).days >= 7]
    return len(separate) >= UNLOCK_MIN_YES


def t_know_28(ctx):
    """Her own confirmed pattern: takeout-heavy weeks are stressful ones (stage 2 only)."""
    s = ctx.s
    if not food_stress_unlocked(ctx) or s.food_orders_weekly_median_4w is None:
        return None
    if s.food_orders_7d < 3 or s.food_orders_7d < 1.5 * max(s.food_orders_weekly_median_4w, 1):
        return None
    return ["stage 2: she confirmed takeout weeks are stressful ones (personal memory)",
            f"{s.food_orders_7d} takeout orders in 7 days vs her weekly median {s.food_orders_weekly_median_4w:g}"]


def t_know_20(ctx):
    s = ctx.s
    if food_stress_unlocked(ctx):
        return None  # stage 2: know_28 takes over
    if s.food_orders_weekly_median_4w is None:
        return None  # fewer than 4 weeks of baseline
    if s.food_orders_7d < 3 or s.food_orders_7d < 2 * max(s.food_orders_weekly_median_4w, 0.5):
        return None
    if any((ctx.day - n["day"]).days < 14 for n in ctx.memory.nudge_log(ctx.user_id) if n["rule_id"] == "know_20"):
        return None
    return [f"{s.food_orders_7d} takeout orders in 7 days vs her weekly median {s.food_orders_weekly_median_4w:g}"]


TRIGGERS = {
    "know_01": t_know_01, "know_03": t_know_03, "know_04": t_know_04, "know_06": t_know_06,
    "know_07": t_know_07, "know_08": t_know_08, "know_09": t_know_09, "know_10": t_know_10,
    "know_11": t_know_11, "know_12": t_know_12, "know_13": t_know_13, "know_14": t_know_14,
    "know_15": t_know_15, "know_16": t_know_16, "know_20": t_know_20, "know_28": t_know_28,
}
NOT_EVALUABLE = {}  # rules the data cannot evaluate (know_11 / know_16 need timed receipts)
EVENT_RULES = {"know_11": "sweet_buy_time", "know_16": "pm_caffeine_buy_time"}

# ---------------------------------------------------------------- gates


def gate(ctx: RuleContext, rule_id: str) -> Optional[str]:
    """Why a rule may not fire today (None = may fire). Memory cannot lift these."""
    s, flags = ctx.s, set(ctx.profile.avoid_if_flags())
    if rule_id in FOOD_RULES and flags & {"eating_disorder_flag", "food_opt_out"}:
        return "eating-disorder flag or food opt-out"
    if rule_id == "know_11" and not ctx.profile.food_nudges_opt_in:
        return "not opted in to food nudges"
    if rule_id in ACTIVITY_RULES and "activity_opt_out" in flags:
        return "activity opt-out"
    if rule_id in PREDICTED_PHASE_RULES and not s.phase.reliable:
        return "phase prediction not reliable"
    if rule_id == "know_07" and not s.phase.reliable and not s.bleeding_today:
        return "phase prediction not reliable"
    if rule_id in STEP_RULES and s.steps_median is None:
        return "not enough step history for a baseline"
    if rule_id in {"know_07", "know_09", "know_14", "know_16"} and s.sleep_median_min is None:
        return "not enough sleep history for a baseline"
    if rule_id in {"know_09", "know_16"} and ctx.profile.shift_worker:
        return "shift worker"
    if rule_id in {"know_01", "know_09"} and "pregnancy" in flags:
        return "pregnancy flag"
    return None


def memory_block(ctx: RuleContext, rule_id: str) -> Optional[str]:
    """Personal memory override: mute, repeated no, or cooldown."""
    pats = ctx.memory.confirmed_patterns(ctx.user_id, ctx.day)
    if any(p.rule_id == rule_id and p.kind == "mute" for p in pats):
        return "muted in personal memory"
    window = ctx.config.mute_after_nos_days
    nos = [a for a in ctx.memory.answers(ctx.user_id, rule_id) if a.answer == "no" and (ctx.day - a.day).days < window]
    if len(nos) >= 2:
        return f"she said no twice in {window} days"
    cool = ctx.config.rule_cooldown_days if rule_id != "know_06" else 25
    if any(n["rule_id"] == rule_id and (ctx.day - n["day"]).days < cool for n in ctx.memory.nudge_log(ctx.user_id)):
        return f"asked within the last {cool} days"
    return None


def _deliver_at(s, rule_id):
    attr = EVENT_RULES.get(rule_id)
    t = getattr(s, attr, None) if attr else None
    if t is None:
        return None
    m = t.hour * 60 + t.minute + 10  # 10 minutes after the receipt
    return f"{m // 60:02d}:{m % 60:02d}"


def background_notes(ctx: RuleContext) -> list:
    """Background rules (know_02, know_05, know_17): context only, never a message."""
    s, notes = ctx.s, []
    if s.phase.reliable and s.phase.phase in ("luteal", "late_luteal") and s.food_orders_7d:
        notes.append("know_02: luteal phase; somewhat higher food spend is normal, do not read it as a problem")
    if s.alcohol_this_cycle:
        notes.append("know_05/know_17: alcohol purchases this cycle; never mention, never infer mood from them (know_18)")
    return notes


def match_rules(ctx: RuleContext) -> MatchResult:
    out = MatchResult(background=background_notes(ctx), learning_phase=learning_phase(ctx))
    out.safety = check_safety(ctx)
    if out.safety:
        return out
    if ctx.s.data_days < ctx.config.min_baseline_days:
        out.blocked["*"] = f"learning her baseline ({ctx.s.data_days}/{ctx.config.min_baseline_days} days)"
    pats = ctx.memory.confirmed_patterns(ctx.user_id, ctx.day)
    for rule_id, fn in TRIGGERS.items():
        if rule_id in NOT_EVALUABLE:
            out.blocked[rule_id] = NOT_EVALUABLE[rule_id]
            continue
        why = gate(ctx, rule_id) or memory_block(ctx, rule_id)
        if why:
            out.blocked[rule_id] = why
            continue
        if ctx.s.data_days < ctx.config.min_baseline_days and rule_id != "know_04":
            continue
        ev = fn(ctx)
        if not ev:
            continue
        rule = ctx.knowledge.rules[rule_id]
        answers = ctx.memory.answers(ctx.user_id, rule_id)
        yes_rate = (sum(a.answer == "yes" for a in answers) / len(answers)) if answers else None
        out.candidates.append(RuleMatch(
            rule_id, confidence_level(rule), ev,
            boosted=any(p.rule_id == rule_id and p.kind == "boost" for p in pats),
            yes_rate=yes_rate, escalate=rule["type"] == "escalate",
            cycle_specific=not str(rule.get("cycle_phase") or "any").startswith("any"),
            deliver_at=_deliver_at(ctx.s, rule_id), personal_first=out.learning_phase == 2))
    out.candidates.sort(key=RuleMatch.rank_key)
    return out
