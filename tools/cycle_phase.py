"""CycleTune cycle phase: the one source of truth for which phase a day is in.

Main function: ``get_phase(day, logged_periods)`` -> PhaseResult.

Phases (heuristic, tunable; not taken from the cited abstracts)
----------------------------------------------------------------
* menses       Logged bleeding days (default: 5 days from the logged start).
               Also the predicted period days, if it is due but not logged.
* follicular   End of menses to predicted ovulation.
* ovulation    Predicted next period minus 14 days, +/- 1 day.
* luteal       After ovulation until the late luteal phase.
* late_luteal  Last 7 days before the predicted period.
* unknown      Prediction is unreliable and the day is not a logged period day.

Reliability (phase confidence)
------------------------------
Predicted phases are trusted only with at least 2 logged cycles, every cycle
21-35 days long, at most 7 days variation, and no hormonal contraception.
Otherwise ``reliable`` is False and only logged bleeding days get a phase
(menses); every other day is "unknown". Rules that depend on predicted phases
(know_01, know_02, know_03) should stay off then; know_04 and know_06 can use logged menses.

``logged_periods`` items are either a start date, or a (start, end) tuple when
the last bleeding day is known.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Iterable, Optional, Sequence, Tuple, Union

MIN_LOGGED_CYCLES = 2
MIN_CYCLE_LEN = 21
MAX_CYCLE_LEN = 35
MAX_CYCLE_VARIATION = 7
DEFAULT_MENSES_DAYS = 5
OVULATION_BEFORE_PERIOD = 14  # days before next period
OVULATION_SPREAD = 1  # +/- days
LATE_LUTEAL_DAYS = 7

PHASES = ("menses", "follicular", "ovulation", "luteal", "late_luteal", "unknown")

Period = Union[date, Tuple[date, date]]


@dataclass(frozen=True)
class PhaseResult:
    phase: str  # one of PHASES
    reliable: bool  # True if predicted phases can be trusted
    last_start: Optional[date]  # last logged period start on or before the day
    next_start: Optional[date]  # predicted next period start (None if unknown)
    cycle_day: Optional[int]  # 0 = first day of the last logged period
    days_to_next: Optional[int]  # 1 = the day before the predicted period
    menses_logged: bool  # True if the day is inside a logged bleed


def _normalise(logged_periods: Iterable[Period]) -> list:
    """Return sorted (start, end) pairs, de-duplicated by start."""
    by_start = {}
    for p in logged_periods:
        if isinstance(p, tuple):
            start, end = p
        else:
            start, end = p, p + timedelta(days=DEFAULT_MENSES_DAYS - 1)
        by_start[start] = end
    return sorted(by_start.items())


def cycle_lengths(logged_periods: Iterable[Period]) -> list:
    starts = [s for s, _ in _normalise(logged_periods)]
    return [(b - a).days for a, b in zip(starts, starts[1:])]


def is_reliable(logged_periods: Iterable[Period], hormonal_contraception: bool = False) -> bool:
    """Phase-confidence check."""
    lengths = cycle_lengths(logged_periods)
    if hormonal_contraception or len(lengths) < MIN_LOGGED_CYCLES:
        return False
    if any(not MIN_CYCLE_LEN <= n <= MAX_CYCLE_LEN for n in lengths):
        return False
    return max(lengths) - min(lengths) <= MAX_CYCLE_VARIATION


def predict_next_start(
    day: date, logged_periods: Iterable[Period], predicted_next_start: Optional[date] = None
) -> Optional[date]:
    """Next period after the last logged start on or before ``day``.

    Uses ``predicted_next_start`` if given and later than that start,
    otherwise last start + mean logged cycle length.
    """
    periods = _normalise(logged_periods)
    past = [s for s, _ in periods if s <= day]
    if not past:
        return None
    last = past[-1]
    if predicted_next_start and predicted_next_start > last:
        return predicted_next_start
    lengths = cycle_lengths(logged_periods)
    if not lengths:
        return None
    return last + timedelta(days=round(sum(lengths) / len(lengths)))


def get_phase(
    day: date,
    logged_periods: Sequence[Period],
    hormonal_contraception: bool = False,
    predicted_next_start: Optional[date] = None,
) -> PhaseResult:
    """Phase of ``day`` and whether the prediction can be trusted."""
    periods = _normalise(logged_periods)
    reliable = is_reliable(logged_periods, hormonal_contraception)

    past = [(s, e) for s, e in periods if s <= day]
    last_start, last_end = past[-1] if past else (None, None)
    menses_logged = last_end is not None and day <= last_end
    cycle_day = (day - last_start).days if last_start else None

    nxt = predict_next_start(day, logged_periods, predicted_next_start)
    days_to_next = (nxt - day).days if nxt else None

    def result(phase: str) -> PhaseResult:
        return PhaseResult(phase, reliable, last_start, nxt, cycle_day, days_to_next, menses_logged)

    if menses_logged:
        return result("menses")
    if not reliable or days_to_next is None:
        return result("unknown")
    if days_to_next <= 0:
        # Period is due but not logged yet: predicted menses for its usual
        # length, then "unknown" (late period; don't guess).
        return result("menses" if -days_to_next < DEFAULT_MENSES_DAYS else "unknown")
    if days_to_next <= LATE_LUTEAL_DAYS:
        return result("late_luteal")
    if abs(days_to_next - OVULATION_BEFORE_PERIOD) <= OVULATION_SPREAD:
        return result("ovulation")
    if days_to_next < OVULATION_BEFORE_PERIOD:
        return result("luteal")
    return result("follicular")
