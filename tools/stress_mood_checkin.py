"""CycleTune stress and mood check-in scheduler for the 1-5 mood and stress check-in.

Answers one question: should we show the check-in today?

Schedule
--------
* Daily window (about 9 days per cycle): the late luteal phase, meaning the
  last 7 days before the predicted period, plus the first 2 period days.
* Twice a week everywhere else, on spread-out weekdays (Mon and Thu by default).
* Never on a day a nudge already asked her something (max 1 prompt a day).

Phase confidence
----------------
Phases and reliability come from ``cycle_phase.get_phase`` (one source of
truth). If the prediction is unreliable, the whole daily window is off and we
fall back to twice a week.

Personal memory
---------------
The daily window is a ``DailyWindow`` (days before the period + period days).
Personal memory can pass its own window, e.g. ``DailyWindow(range(4, 11), ())``
if her own peaks sit 10 to 4 days before her period. Nothing else changes.

Public functions
----------------
* ``should_show_checkin(today, cycle, nudge_asked_today)`` -> CheckinDecision
* ``checkin_dates_for_cycle(cycle_start, cycle, nudge_dates)`` -> list of
  CheckinDecision for every day of one cycle that gets a check-in.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Iterable, Optional, Sequence

try:  # imported as tools.stress_mood_checkin
    from .cycle_phase import Period, get_phase, is_reliable, predict_next_start
except ImportError:  # run as a script from inside tools/
    from cycle_phase import Period, get_phase, is_reliable, predict_next_start

# Twice-weekly days: Monday (0) and Thursday (3), 3-4 days apart.
DEFAULT_WEEKLY_DAYS = (0, 3)


@dataclass(frozen=True)
class DailyWindow:
    """Days that get a daily check-in, relative to the period start.

    days_before_period: 1 = the day before the period starts.
    period_days: 0 = first period day, 1 = second period day.
    """

    days_before_period: Iterable[int] = range(1, 8)  # late luteal, 7 days
    period_days: Iterable[int] = (0, 1)  # first 2 period days

    def before(self) -> frozenset:
        return frozenset(self.days_before_period)

    def period(self) -> frozenset:
        return frozenset(self.period_days)


DEFAULT_WINDOW = DailyWindow()


@dataclass
class CycleData:
    """What the scheduler needs to know about her cycle.

    period_starts: logged periods, as start dates or (start, end) tuples.
    predicted_next_start: next predicted period; if None it is computed by
        cycle_phase (last logged start + mean logged cycle length).
    hormonal_contraception: True turns off predicted phases.
    window: daily window; personal memory can replace it.
    weekly_days: weekdays (Mon=0) for the twice-weekly check-in.
    """

    period_starts: Sequence[Period] = field(default_factory=list)
    predicted_next_start: Optional[date] = None
    hormonal_contraception: bool = False
    window: DailyWindow = DEFAULT_WINDOW
    weekly_days: Sequence[int] = DEFAULT_WEEKLY_DAYS

    def phase_reliable(self) -> bool:
        return is_reliable(self.period_starts, self.hormonal_contraception)

    def next_start(self, after: date) -> Optional[date]:
        return predict_next_start(after, self.period_starts, self.predicted_next_start)


@dataclass(frozen=True)
class CheckinDecision:
    day: date
    show: bool
    reason: str  # late_luteal | period_day | twice_weekly | nudge_today | off_day


def should_show_checkin(
    today: date, cycle: CycleData, nudge_asked_today: bool = False
) -> CheckinDecision:
    """Should we show the 1-5 mood and stress check-in today?"""
    if nudge_asked_today:
        return CheckinDecision(today, False, "nudge_today")

    p = get_phase(
        today, cycle.period_starts, cycle.hormonal_contraception, cycle.predicted_next_start
    )
    window = cycle.window

    if p.reliable:
        # First period days: from her log ...
        if p.cycle_day is not None and p.cycle_day in window.period():
            return CheckinDecision(today, True, "period_day")
        if p.days_to_next is not None:
            if p.days_to_next in window.before():
                return CheckinDecision(today, True, "late_luteal")
            # ... or predicted, if the period is due but not logged yet.
            if -p.days_to_next in window.period():
                return CheckinDecision(today, True, "period_day")

    if today.weekday() in cycle.weekly_days:
        return CheckinDecision(today, True, "twice_weekly")
    return CheckinDecision(today, False, "off_day")


def checkin_dates_for_cycle(
    cycle_start: date,
    cycle: CycleData,
    nudge_dates: Iterable[date] = (),
) -> list:
    """All check-in days from cycle_start up to the day before the next period.

    The next period's first 2 days belong to the next cycle. If no next start
    can be predicted, a 28-day cycle is listed.
    """
    nudges = set(nudge_dates)
    nxt = cycle.next_start(cycle_start)
    length = (nxt - cycle_start).days if nxt else 28
    out = []
    for i in range(length):
        d = cycle_start + timedelta(days=i)
        decision = should_show_checkin(d, cycle, d in nudges)
        if decision.show:
            out.append(decision)
    return out


if __name__ == "__main__":
    demo = CycleData(period_starts=[date(2026, 9, 14), date(2026, 10, 12), date(2026, 11, 9)])
    for c in checkin_dates_for_cycle(date(2026, 11, 9), demo, nudge_dates=[date(2026, 12, 3)]):
        print(c.day.isoformat(), c.day.strftime("%a"), c.reason)
