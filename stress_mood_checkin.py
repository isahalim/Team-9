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
Self-contained: the phase rules are constants in this file (no JSON read).
Predicted phases are only trusted with at least 2 logged cycles, every cycle
21-35 days, at most 7 days variation, and no hormonal contraception. If that
fails, the whole daily window is off and we fall back to twice a week.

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

# Phase-confidence thresholds (phase_definitions.phase_confidence_required).
MIN_LOGGED_CYCLES = 2
MIN_CYCLE_LEN = 21
MAX_CYCLE_LEN = 35
MAX_CYCLE_VARIATION = 7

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

    period_starts: logged first-bleeding days, any order.
    predicted_next_start: next predicted period; if None it is computed as
        last logged start + mean logged cycle length.
    hormonal_contraception: True turns off predicted phases.
    window: daily window; personal memory can replace it.
    weekly_days: weekdays (Mon=0) for the twice-weekly check-in.
    """

    period_starts: Sequence[date] = field(default_factory=list)
    predicted_next_start: Optional[date] = None
    hormonal_contraception: bool = False
    window: DailyWindow = DEFAULT_WINDOW
    weekly_days: Sequence[int] = DEFAULT_WEEKLY_DAYS

    @property
    def starts(self) -> list:
        return sorted(set(self.period_starts))

    def cycle_lengths(self) -> list:
        s = self.starts
        return [(b - a).days for a, b in zip(s, s[1:])]

    def phase_reliable(self) -> bool:
        """True if predicted phases can be trusted (rules in the constants above)."""
        lengths = self.cycle_lengths()
        if self.hormonal_contraception or len(lengths) < MIN_LOGGED_CYCLES:
            return False
        if any(not MIN_CYCLE_LEN <= n <= MAX_CYCLE_LEN for n in lengths):
            return False
        return max(lengths) - min(lengths) <= MAX_CYCLE_VARIATION

    def next_start(self, after: date) -> Optional[date]:
        """Predicted start of the period following the last start <= after."""
        last = self.last_start(after)
        if last is None:
            return None
        if self.predicted_next_start and self.predicted_next_start > last:
            return self.predicted_next_start
        lengths = self.cycle_lengths()
        if not lengths:
            return None
        return last + timedelta(days=round(sum(lengths) / len(lengths)))

    def last_start(self, on_or_before: date) -> Optional[date]:
        past = [d for d in self.starts if d <= on_or_before]
        return past[-1] if past else None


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

    window = cycle.window
    reliable = cycle.phase_reliable()

    if reliable:
        # First period days: from her log ...
        last = cycle.last_start(today)
        if last is not None and (today - last).days in window.period():
            return CheckinDecision(today, True, "period_day")
        nxt = cycle.next_start(today)
        if nxt is not None:
            days_to = (nxt - today).days
            if days_to in window.before():
                return CheckinDecision(today, True, "late_luteal")
            # ... or predicted, if the period is due but not logged yet.
            if -days_to in window.period():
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
