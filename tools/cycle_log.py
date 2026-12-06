"""CycleTune cycle log: collects and stores her period start dates.

cycle_log.py collects the data; cycle_phase.py interprets it. cycle_phase only
ever sees a list of periods and never knows where a date came from.

Where dates come from (``source``)
----------------------------------
* "onboarding"  last period start she typed when signing up
* "user_tap"    the monthly one-tap "Has your period started?" (or a manual log)
* "healthkit"   Apple HealthKit menstrual-flow import (any wearable source name
                works the same way, e.g. "oura", "fitbit")

Dedupe: two starts less than ``SAME_PERIOD_DAYS`` apart are the same period.
The more trusted source wins: user_tap > any import > onboarding. So a tap and
a HealthKit sample for the same period are stored once.

Public functions
----------------
* ``save_onboarding(user, last_period_start, cycle_length)``
* ``should_ask_period_started(today, user, prompt_already_today)``
* ``record_period_start(user, day, source="user_tap")``
* ``record_period_not_started(user, today)``  her "No" on the tap
* ``import_period_dates(user, dates, source="healthkit")``  wearable entry point
* ``periods_from_flow_days(days)``  groups daily flow samples into periods
* ``pick_prompt(today, user, nudge_asked_today)``  max 1 prompt a day
* ``save_users(path, users)`` / ``load_users(path)``  JSON storage

HealthKit itself is not integrated here: the app reads the menstrual-flow
samples and passes their dates to ``import_period_dates``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable, Optional, Union

try:  # imported as tools.cycle_log
    from .cycle_phase import is_reliable, predict_next_start
except ImportError:  # run as a script from inside tools/
    from cycle_phase import is_reliable, predict_next_start

ASK_DAYS_BEFORE = 2  # start asking 2 days before the predicted period
ASK_DAYS_AFTER = 10  # stop asking 10 days after; she can still log manually
SAME_PERIOD_DAYS = 10  # starts closer than this are the same period
MIN_CYCLE_INPUT, MAX_CYCLE_INPUT = 15, 60  # accepted onboarding cycle length
MAX_ONBOARDING_AGE_DAYS = 90  # last period start can be at most this old

SOURCE_RANK = {"onboarding": 0, "user_tap": 2}  # anything else (imports) = 1


def _rank(source: str) -> int:
    return SOURCE_RANK.get(source, 1)


@dataclass
class PeriodEntry:
    start: date
    source: str
    end: Optional[date] = None  # last bleeding day, if known


@dataclass
class UserCycle:
    user_id: str
    periods: list = field(default_factory=list)  # PeriodEntry, sorted by start
    usual_cycle_length: Optional[int] = None  # from onboarding
    hormonal_contraception: bool = False
    no_answers: list = field(default_factory=list)  # dates she tapped "No"

    def logged_periods(self) -> list:
        """What cycle_phase reads: start dates or (start, end) tuples."""
        return [(p.start, p.end) if p.end else p.start for p in self.periods]

    def predicted_next_start(self, today: date) -> Optional[date]:
        """cycle_phase prediction; falls back to the onboarding cycle length."""
        logged = self.logged_periods()
        nxt = predict_next_start(today, logged)
        if nxt is None and self.usual_cycle_length:
            past = [p.start for p in self.periods if p.start <= today]
            if past:
                nxt = past[-1] + timedelta(days=self.usual_cycle_length)
        return nxt

    def phase_reliable(self) -> bool:
        return is_reliable(self.logged_periods(), self.hormonal_contraception)


# ---------------------------------------------------------------- writing


def _add_period(user: UserCycle, start: date, source: str, end: Optional[date] = None) -> bool:
    """Insert or merge one period. Returns True if stored or updated."""
    for p in user.periods:
        if abs((p.start - start).days) < SAME_PERIOD_DAYS:
            if _rank(source) > _rank(p.source):
                p.start, p.source = start, source
                p.end = end or p.end
                return True
            if end and not p.end:  # keep her start, take the import's end date
                p.end = end
                return True
            return False
    user.periods.append(PeriodEntry(start, source, end))
    user.periods.sort(key=lambda p: p.start)
    return True


def save_onboarding(
    user: UserCycle,
    last_period_start: date,
    cycle_length: Optional[int] = None,
    hormonal_contraception: bool = False,
    today: Optional[date] = None,
) -> None:
    """Validate and store onboarding answers; seeds the first cycle."""
    today = today or date.today()
    if last_period_start > today:
        raise ValueError("last period start cannot be in the future")
    if (today - last_period_start).days > MAX_ONBOARDING_AGE_DAYS:
        raise ValueError(f"last period start must be within {MAX_ONBOARDING_AGE_DAYS} days")
    if cycle_length is not None and not MIN_CYCLE_INPUT <= cycle_length <= MAX_CYCLE_INPUT:
        raise ValueError(f"cycle length must be {MIN_CYCLE_INPUT}-{MAX_CYCLE_INPUT} days")
    user.usual_cycle_length = cycle_length
    user.hormonal_contraception = hormonal_contraception
    _add_period(user, last_period_start, "onboarding")


def record_period_start(
    user: UserCycle,
    day: date,
    source: str = "user_tap",
    end: Optional[date] = None,
    today: Optional[date] = None,
) -> bool:
    """Save a period start (her "Yes" tap, a manual log, or one import)."""
    if day > (today or date.today()):
        raise ValueError("period start cannot be in the future")
    return _add_period(user, day, source, end)


def record_period_not_started(user: UserCycle, today: date) -> None:
    """Her "No" on the tap: don't ask again today."""
    if today not in user.no_answers:
        user.no_answers.append(today)


def periods_from_flow_days(days: Iterable[date]) -> list:
    """Group daily flow samples (e.g. HealthKit menstrualFlow) into (start, end).

    A gap of more than 2 days starts a new period.
    """
    out = []
    for d in sorted(set(days)):
        if out and (d - out[-1][1]).days <= 2:
            out[-1] = (out[-1][0], d)
        else:
            out.append((d, d))
    return out


def import_period_dates(
    user: UserCycle,
    dates: Iterable[Union[date, tuple]],
    source: str = "healthkit",
    flow_days: bool = False,
    today: Optional[date] = None,
) -> int:
    """Wearable / HealthKit entry point. Returns how many periods changed.

    dates: period starts, (start, end) tuples, or, with flow_days=True, every
    day that had a flow sample. Future dates are ignored. Dedupes against taps.
    """
    items = periods_from_flow_days(dates) if flow_days else list(dates)
    changed = 0
    for item in items:
        start, end = item if isinstance(item, tuple) else (item, None)
        if start <= (today or date.today()):
            changed += _add_period(user, start, source, end)
    return changed


# ---------------------------------------------------------------- asking


def should_ask_period_started(
    today: date, user: UserCycle, prompt_already_today: bool = False
) -> bool:
    """Show the one-tap "Has your period started?" today?

    From ASK_DAYS_BEFORE days before the predicted start until she says yes
    (a logged start moves the prediction on), at most ASK_DAYS_AFTER days late.
    Not on a day another prompt already ran, or she already said "No".
    """
    if prompt_already_today or today in user.no_answers:
        return False
    nxt = user.predicted_next_start(today)
    if nxt is None:
        return False
    return -ASK_DAYS_BEFORE <= (today - nxt).days <= ASK_DAYS_AFTER


def pick_prompt(today: date, user: UserCycle, nudge_asked_today: bool = False) -> Optional[str]:
    """The one prompt for today: "period_question", "checkin" or None.

    The period question goes first because every phase depends on it.
    """
    try:
        from .stress_mood_checkin import CycleData, should_show_checkin
    except ImportError:
        from stress_mood_checkin import CycleData, should_show_checkin

    if should_ask_period_started(today, user, nudge_asked_today):
        return "period_question"
    cycle = CycleData(
        period_starts=user.logged_periods(),
        hormonal_contraception=user.hormonal_contraception,
    )
    if should_show_checkin(today, cycle, nudge_asked_today).show:
        return "checkin"
    return None


# ---------------------------------------------------------------- storage


def _to_dict(u: UserCycle) -> dict:
    return {
        "user_id": u.user_id,
        "usual_cycle_length": u.usual_cycle_length,
        "hormonal_contraception": u.hormonal_contraception,
        "no_answers": [d.isoformat() for d in u.no_answers],
        "periods": [
            {"start": p.start.isoformat(), "end": p.end.isoformat() if p.end else None, "source": p.source}
            for p in u.periods
        ],
    }


def _from_dict(d: dict) -> UserCycle:
    return UserCycle(
        user_id=d["user_id"],
        usual_cycle_length=d.get("usual_cycle_length"),
        hormonal_contraception=d.get("hormonal_contraception", False),
        no_answers=[date.fromisoformat(x) for x in d.get("no_answers", [])],
        periods=[
            PeriodEntry(
                date.fromisoformat(p["start"]),
                p["source"],
                date.fromisoformat(p["end"]) if p.get("end") else None,
            )
            for p in d.get("periods", [])
        ],
    )


def save_users(path: Union[str, Path], users: Iterable[UserCycle]) -> None:
    Path(path).write_text(json.dumps([_to_dict(u) for u in users], indent=2))


def load_users(path: Union[str, Path]) -> dict:
    """Returns {user_id: UserCycle}; empty if the file doesn't exist."""
    p = Path(path)
    if not p.exists():
        return {}
    return {d["user_id"]: _from_dict(d) for d in json.loads(p.read_text())}
