"""Turn raw stream records into today's signals and her personal deviations.

All of this is plain code: no model call. Baselines are her own (medians of her
own recent days), never population norms. Thresholds marked "tunable" are
product choices, not from the papers.

Timing model (one run per day, around midday):
  sleep       last night (the night ending this morning)
  steps       yesterday and earlier (today's steps are not complete yet)
  purchases   up to yesterday (card data lags)
  check-ins   up to yesterday (today's slot is decided after this run)
  period flow up to today (logged the same day)
  weather     today's forecast
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional

from tools.cycle_log import UserCycle, import_period_dates, save_onboarding
from tools.cycle_phase import PhaseResult, get_phase


SLEEP_BASELINE_NIGHTS = 14
STEPS_BASELINE_DAYS = 28
BELOW_TYPICAL_SLEEP_MIN = 30  # tunable: "below her typical" = 30+ min under her median
SHORT_SLEEP_MIN = 90  # know_09: 1.5 h under her median
SHORT_SLEEP_ABS = 6 * 60  # know_09: or under 6 h
STEPS_BELOW_RATIO = 0.8  # tunable: "below baseline" = under 80% of her median
STEPS_VERY_LOW_RATIO = 0.5  # know_12: under 50% of her median
LOW_MOOD = 2  # check-in mood <= 2
HIGH_STRESS = 4  # check-in stress >= 4 (and in the top of her own range)


@dataclass
class DaySignals:
    day: date
    data_days: int  # days of data before today
    phase: PhaseResult
    cycle: Optional[UserCycle] = None  # her period log as of today (for pick_prompt and know_06)
    bleeding_today: bool = False
    bleeding_days_this_period: int = 0
    days_since_last_start: Optional[int] = None

    sleep_last_night_min: Optional[int] = None
    sleep_source: Optional[str] = None
    sleep_median_min: Optional[float] = None
    sleep_delta_min: Optional[float] = None
    sleep_below_typical: bool = False
    sleep_short: bool = False
    below_typical_nights_7d: int = 0

    steps_yesterday: Optional[int] = None
    steps_median: Optional[float] = None
    steps_yesterday_ratio: Optional[float] = None
    steps_below_baseline: bool = False
    steps_very_low: bool = False
    steps_above_baseline: bool = False
    steps_day_before_below: bool = False
    steps_7d_mean: Optional[float] = None  # bleeding days excluded (know_22)
    steps_7d_below_baseline: bool = False
    steps_7d_days: int = 0
    yesterday_was_bleeding: bool = False

    last_checkin: Optional[object] = None
    recent_low_mood: bool = False  # mood <= 2 in the last 2 days
    low_mood_this_week: bool = False
    high_stress_recent: bool = False
    stress_p80: Optional[float] = None
    recent_cravings: tuple = ()
    mood_one_streak: int = 0
    checkins_by_day: dict = field(default_factory=dict)

    pain_today: bool = False
    severe_pain_today: bool = False
    pain_this_cycle: bool = False
    pms_symptoms_this_cycle: bool = False

    food_orders_7d: int = 0
    food_orders_weekly_median_4w: Optional[float] = None
    purchase_weeks: float = 0.0
    food_orders_3d: int = 0
    food_orders_follicular_per3d: Optional[float] = None
    alcohol_this_cycle: bool = False
    alcohol_days_7d: int = 0  # days with an alcohol purchase in the last 7 (up to yesterday)
    alcohol_days_weekly_median_4w: Optional[float] = None  # her usual, over the 4 weeks before
    # Timed purchases from today (Plaid, when it has the time): event-driven rules know_11 / know_16.
    sweet_buy_time: Optional[object] = None  # datetime of today's first sweet item, 08:00-21:00
    pm_caffeine_buy_time: Optional[object] = None  # today's caffeine purchase after 12:00 (Plaid time)
    pm_caffeine_usual_rate: Optional[float] = None  # share of her prior 14 days with one

    nights_under_4h_7d: int = 0  # GR protected pattern P4
    calendar_busy: list = field(default_factory=list)  # (start, end) datetimes of busy events today
    weather: Optional[object] = None
    context_flags: list = field(default_factory=list)

    def summary(self) -> dict:
        """Compact, model-friendly view (what the reasoner sees)."""
        p = self.phase
        ck = self.last_checkin
        return {
            "date": self.day.isoformat(),
            "weekday": self.day.strftime("%A"),
            "cycle": {
                "phase": p.phase, "phase_reliable": p.reliable,
                "cycle_day": (p.cycle_day + 1) if p.cycle_day is not None else None,
                "days_to_predicted_period": p.days_to_next,
                "bleeding_today": self.bleeding_today,
            },
            "sleep": {
                "last_night_h": _h(self.sleep_last_night_min), "her_typical_h": _h(self.sleep_median_min),
                "delta_min": _r(self.sleep_delta_min), "below_typical": self.sleep_below_typical,
                "below_typical_nights_7d": self.below_typical_nights_7d, "source": self.sleep_source,
            },
            "activity": {
                "steps_yesterday": self.steps_yesterday, "her_typical_steps": _r(self.steps_median),
                "yesterday_vs_typical": _r(self.steps_yesterday_ratio, 2),
                "mean_steps_7d_non_bleeding": _r(self.steps_7d_mean),
            },
            "checkin": {
                "last": None if ck is None else {"date": ck.day.isoformat(), "mood_1to5": ck.mood,
                                                 "stress_1to5": ck.stress, "cravings": list(ck.cravings)},
                "low_mood_recent": self.recent_low_mood, "high_stress_recent": self.high_stress_recent,
                "recent_cravings": list(self.recent_cravings),
            },
            "symptoms": {"pain_today": self.pain_today, "pain_this_cycle": self.pain_this_cycle,
                         "pms_symptoms_this_cycle": self.pms_symptoms_this_cycle},
            "food_orders": {"last_7d": self.food_orders_7d, "weekly_median_prev_4w": self.food_orders_weekly_median_4w},
            "weather": None if self.weather is None else {
                "condition": self.weather.condition, "bad_weather": self.weather.bad_weather,
                "overcast": self.weather.overcast},
            "context_flags": self.context_flags,
        }


def _h(m):
    return None if m is None else round(m / 60, 1)


def _r(x, n=0):
    return None if x is None else round(x, n) if n else round(x)


def _pct(values, q):
    v = sorted(values)
    if not v:
        return None
    k = (len(v) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (k - lo)


# ---------------------------------------------------------------- cycle


def build_cycle(profile, flow_days, onboarding_start: Optional[date], today: date) -> UserCycle:
    """UserCycle from onboarding + an imported period-app history + HealthKit flow up to today."""
    user = UserCycle(profile.user_id)
    if onboarding_start:
        try:
            save_onboarding(user, onboarding_start, None, profile.hormonal_contraception, today=today)
        except ValueError:
            pass
        # One-time import of her old period app's history (onboarding profile: prior cycle lengths).
        starts, s = [], onboarding_start
        for length in reversed(profile.prior_cycle_lengths):
            s = s - timedelta(days=length)
            starts.append(s)
        import_period_dates(user, starts, source="period_app_export", today=today)
    user.hormonal_contraception = profile.hormonal_contraception
    import_period_dates(user, [f.day for f in flow_days if f.day <= today], source="healthkit",
                        flow_days=True, today=today)
    return user


# ---------------------------------------------------------------- main


def compute_signals(streams, day: date, history_start: date, onboarding_start: Optional[date] = None,
                    checkin_filter=None) -> DaySignals:
    """Signals for ``day`` using only data available by midday on ``day``.

    checkin_filter: optional set of dates whose check-ins she actually saw (the
    caller may pass the days the scheduler offered a check-in).
    """
    y = day - timedelta(days=1)
    lookback = max(history_start, day - timedelta(days=60))
    profile = streams.profile

    flows = streams.period_flow.fetch(lookback - timedelta(days=10), day)
    flow_dates = {f.day for f in flows}
    user = build_cycle(profile, flows, onboarding_start, day)
    phase = get_phase(day, user.logged_periods(), user.hormonal_contraception)

    s = DaySignals(day=day, data_days=(day - history_start).days, phase=phase, cycle=user)
    s.bleeding_today = day in flow_dates
    if s.bleeding_today and phase.last_start:
        s.bleeding_days_this_period = len([d for d in flow_dates if phase.last_start <= d <= day])
    s.days_since_last_start = phase.cycle_day
    s.yesterday_was_bleeding = y in flow_dates

    # Sleep: last night vs her median of the 14 nights before.
    nights = {n.day: n for n in streams.sleep.fetch(lookback, day)}
    if day in nights:
        s.sleep_last_night_min, s.sleep_source = nights[day].asleep_min, nights[day].source
    s.nights_under_4h_7d = sum(1 for d, n in nights.items() if 0 <= (day - d).days < 7 and n.asleep_min < 240)
    prior = [nights[d].asleep_min for d in sorted(nights) if day - timedelta(days=SLEEP_BASELINE_NIGHTS) <= d < day]
    if len(prior) >= 7:
        s.sleep_median_min = statistics.median(prior)
        if s.sleep_last_night_min is not None:
            s.sleep_delta_min = s.sleep_last_night_min - s.sleep_median_min
            s.sleep_below_typical = s.sleep_delta_min <= -BELOW_TYPICAL_SLEEP_MIN
            s.sleep_short = s.sleep_delta_min <= -SHORT_SLEEP_MIN or s.sleep_last_night_min < SHORT_SLEEP_ABS
        for d in range(7):
            dd = day - timedelta(days=d)
            if dd in nights:
                base = [nights[x].asleep_min for x in nights if dd - timedelta(days=SLEEP_BASELINE_NIGHTS) <= x < dd]
                if len(base) >= 7 and nights[dd].asleep_min <= statistics.median(base) - BELOW_TYPICAL_SLEEP_MIN:
                    s.below_typical_nights_7d += 1

    # Steps: yesterday vs her median of the 28 days before.
    acts = {a.day: a.steps for a in streams.activity.fetch(lookback, y)}
    base_days = [d for d in acts if y - timedelta(days=STEPS_BASELINE_DAYS) <= d < y and d not in flow_dates]
    if len(base_days) >= 7:
        s.steps_median = statistics.median(acts[d] for d in base_days)
        if y in acts and s.steps_median:
            s.steps_yesterday = acts[y]
            s.steps_yesterday_ratio = acts[y] / s.steps_median
            s.steps_below_baseline = s.steps_yesterday_ratio < STEPS_BELOW_RATIO
            s.steps_very_low = s.steps_yesterday_ratio < STEPS_VERY_LOW_RATIO
            s.steps_above_baseline = s.steps_yesterday_ratio > 1.0
        y2 = y - timedelta(days=1)
        s.steps_day_before_below = y2 in acts and acts[y2] < STEPS_BELOW_RATIO * s.steps_median
        week = [acts[d] for d in acts if y - timedelta(days=6) <= d <= y and d not in flow_dates]
        s.steps_7d_days = len(week)
        if len(week) >= 5:
            s.steps_7d_mean = sum(week) / len(week)
            s.steps_7d_below_baseline = s.steps_7d_mean < STEPS_BELOW_RATIO * s.steps_median

    # Check-ins up to yesterday.
    cks = [c for c in streams.checkins.fetch(lookback, y) if checkin_filter is None or c.day in checkin_filter]
    s.checkins_by_day = {c.day: c for c in cks}
    if cks:
        s.last_checkin = cks[-1]
        recent = [c for c in cks if c.day >= day - timedelta(days=2)]
        s.recent_low_mood = any(c.mood is not None and c.mood <= LOW_MOOD for c in recent)
        s.low_mood_this_week = any(c.mood is not None and c.mood <= LOW_MOOD
                                   for c in cks if c.day >= day - timedelta(days=7))
        stresses = [c.stress for c in cks if c.stress is not None]
        if len(stresses) >= 5:
            s.stress_p80 = _pct(stresses, 0.8)
        s.high_stress_recent = any(
            c.stress is not None and c.stress >= HIGH_STRESS and (s.stress_p80 is None or c.stress >= s.stress_p80)
            for c in recent)
        s.recent_cravings = tuple(sorted({x for c in cks if c.day >= day - timedelta(days=3) for x in c.cravings}))
        for c in reversed(cks):
            if c.mood == 1:
                s.mood_one_streak += 1
            else:
                break

    # Symptoms (HealthKit symptom logs).
    syms = streams.symptoms.fetch(lookback, day)
    pain_kinds = {"cramps", "pelvic_pain"}
    s.pain_today = any(x.day == day and x.kind in pain_kinds for x in syms)
    s.severe_pain_today = any(x.day == day and x.kind in pain_kinds and x.severity == "severe" for x in syms)
    cycle_start = phase.last_start or lookback
    s.pain_this_cycle = any(x.day >= cycle_start and x.kind in pain_kinds for x in syms)
    s.pms_symptoms_this_cycle = any(x.day >= cycle_start - timedelta(days=0) and x.kind in
                                    {"bloating", "mood_changes", "breast_pain"} for x in syms)

    # Purchases up to yesterday.
    buys = streams.fetch_purchases(history_start, y)
    food = [b for b in buys if b.category == "food_delivery"]
    s.purchase_weeks = (y - history_start).days / 7
    s.food_orders_7d = len([b for b in food if b.day > y - timedelta(days=7)])
    s.food_orders_3d = len([b for b in food if b.day > y - timedelta(days=3)])
    if s.purchase_weeks >= 5:  # 7-day window + 4 full weeks before it
        weekly = []
        for w in range(1, 5):
            end = y - timedelta(days=7 * w)
            weekly.append(len([b for b in food if end - timedelta(days=7) < b.day <= end]))
        s.food_orders_weekly_median_4w = statistics.median(weekly)
    if phase.reliable:
        foll_days = [history_start + timedelta(days=i) for i in range((y - history_start).days + 1)]
        foll_days = [d for d in foll_days if get_phase(d, user.logged_periods()).phase == "follicular"]
        if len(foll_days) >= 6:
            n = len([b for b in food if b.day in set(foll_days)])
            s.food_orders_follicular_per3d = n / len(foll_days) * 3
    s.alcohol_this_cycle = any(b.category == "alcohol" and b.day >= cycle_start for b in buys)
    alc = {b.day for b in buys if b.category == "alcohol"}
    s.alcohol_days_7d = len([d for d in alc if d > y - timedelta(days=7)])
    if s.purchase_weeks >= 5:
        weekly = []
        for w in range(1, 5):
            end = y - timedelta(days=7 * w)
            weekly.append(len([d for d in alc if end - timedelta(days=7) < d <= end]))
        s.alcohol_days_weekly_median_4w = statistics.median(weekly)

    # Timed purchases (Plaid authorized_datetime, in her time zone, when Plaid has it):
    # today's events, plus her usual afternoon caffeine pattern.
    timed = [b for b in streams.fetch_purchases(day - timedelta(days=14), day) if b.time is not None]
    today = [b for b in timed if b.day == day and 8 <= b.time.hour < 21]
    sweet = [b for b in today if b.category == "sweet"]
    s.sweet_buy_time = min((b.time for b in sweet), default=None)
    pm = [b for b in today if b.category == "caffeine" and b.time.hour >= 12]
    s.pm_caffeine_buy_time = min((b.time for b in pm), default=None)
    timed_days = {b.day for b in timed if b.day < day}
    if timed_days and (day - min(timed_days)).days >= 7:
        pm_days = {b.day for b in timed if b.day < day and b.category == "caffeine" and b.time.hour >= 12}
        s.pm_caffeine_usual_rate = len(pm_days) / 14

    # Calendar: today's busy events, to move the nudge out of meetings.
    if streams.calendar is not None:
        s.calendar_busy = [(e.start, e.end) for e in streams.calendar.fetch(day, day)]

    # Weather today.
    w = streams.weather.fetch(day, day)
    s.weather = w[0] if w else None

    flags = []
    if s.pain_today:
        flags.append("pain_checkin")
    if s.severe_pain_today:
        flags.append("severe_pain_checkin")
    if s.weather is not None and s.weather.bad_weather:
        flags.append("bad_weather")
    if s.below_typical_nights_7d >= 3:
        flags.append("repeated_poor_sleep")
    s.context_flags = flags
    return s
