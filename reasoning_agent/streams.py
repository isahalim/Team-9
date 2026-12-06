"""Record types, the adapter interface, and UserStreams: everything the agent reads for one user.

Each API client in clients/ turns its source's format into these plain records,
so the rest of the agent never sees HealthKit, Plaid, Google Calendar or WeatherKit shapes.

    class StreamAdapter:
        name: str
        def fetch(self, start: date, end: date) -> list   # records, end inclusive

The agent only ever asks for data up to the day it runs.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Optional


# ---------------------------------------------------------------- records


@dataclass(frozen=True)
class SleepNight:
    day: date  # the morning the night ended
    asleep_min: int
    source: str  # "watch_stages" or "phone_in_bed" (less precise)


@dataclass(frozen=True)
class DailyActivity:
    day: date
    steps: int
    exercise_min: Optional[int] = None


@dataclass(frozen=True)
class Purchase:
    day: date
    merchant: str
    amount: float
    category: str  # food_delivery | grocery | caffeine | alcohol | sweet | subscription | other
    time: Optional[datetime] = None  # her local time; often unknown (Plaid authorized_datetime is null)
    source: str = "plaid"


@dataclass(frozen=True)
class BusyEvent:
    """A calendar event she is busy for (Google Calendar). Only the times are kept, never the title."""

    start: datetime  # her local time
    end: datetime


@dataclass(frozen=True)
class Weather:
    day: date
    condition: str
    cloud_cover: Optional[float]
    precip_chance: Optional[float]
    temp_max_c: Optional[float]
    sunset: Optional[datetime] = None

    @property
    def bad_weather(self) -> bool:
        return self.condition in BAD_WEATHER_CODES or (self.precip_chance or 0) >= 0.6

    @property
    def overcast(self) -> bool:
        return self.condition in OVERCAST_CODES or (self.cloud_cover or 0) >= 0.7


@dataclass(frozen=True)
class CheckIn:
    day: date
    mood: Optional[int]  # 1-5
    stress: Optional[int]  # 1-5
    energy: Optional[int] = None
    cravings: tuple = ()


@dataclass(frozen=True)
class Symptom:
    day: date
    kind: str  # cramps, bloating, mood_changes, breast_pain, fatigue, hot_flashes, ...
    severity: str  # mild | moderate | severe | present


@dataclass(frozen=True)
class FlowDay:
    day: date
    flow: str  # light | medium | heavy | unspecified
    cycle_start: bool = False


@dataclass
class UserProfile:
    """Slow-changing profile from onboarding. Feeds the tip filter and rule gates."""

    user_id: str
    display_name: str
    age: Optional[int] = None
    timezone: str = "UTC"
    diet: Optional[str] = None  # e.g. "vegan"; None = no special diet
    allergies: list = field(default_factory=list)  # food allergens only
    avoided_foods: list = field(default_factory=list)
    flags: list = field(default_factory=list)  # long-term avoid_if flags (tip_filter.AVOID_IF_FLAGS)
    opt_outs: list = field(default_factory=list)  # "food", "activity", "tracking"
    food_nudges_opt_in: bool = False  # know_11 needs an explicit opt-in
    perimenopause: bool = False
    hormonal_contraception: bool = False
    shift_worker: bool = False
    self_reported_diagnoses: list = field(default_factory=list)  # only these may ever be named
    preferred_windows: list = field(default_factory=list)  # ["11:45-12:30", ...]
    quiet_hours: Optional[str] = None  # "00:30-09:30"
    tone: Optional[str] = None
    prior_cycle_lengths: list = field(default_factory=list)  # from an imported period-app history

    def avoid_if_flags(self):
        flags = set(self.flags)
        if "food" in self.opt_outs:
            flags.add("food_opt_out")
        if "activity" in self.opt_outs:
            flags.add("activity_opt_out")
        if "tracking" in self.opt_outs:
            flags.add("tracking_opt_out")
        if self.shift_worker:
            flags.add("shift_worker")
        return sorted(flags)


BAD_WEATHER_CODES = {
    "Rain", "HeavyRain", "Drizzle", "Thunderstorms", "IsolatedThunderstorms", "ScatteredThunderstorms",
    "StrongStorms", "Snow", "HeavySnow", "Sleet", "FreezingRain", "FreezingDrizzle", "Blizzard",
    "Hail", "Hurricane", "TropicalStorm", "Hot", "Frigid",
}
OVERCAST_CODES = {"Cloudy", "MostlyCloudy", "Foggy", "Haze", "Smoky", "Drizzle", "Rain"}
class StreamAdapter:
    name = "stream"

    def fetch(self, start: date, end: date) -> list:  # pragma: no cover - interface
        raise NotImplementedError


@dataclass
class UserStreams:
    """Everything the agent can read for one user. Swap any adapter for a live one."""

    profile: UserProfile
    sleep: StreamAdapter
    activity: StreamAdapter
    symptoms: StreamAdapter
    period_flow: StreamAdapter
    purchases: list  # purchase streams, merged (Plaid; one per linked account)
    weather: StreamAdapter
    checkins: StreamAdapter
    calendar: Optional[StreamAdapter] = None  # Google Calendar busy times, if she connected it

    def fetch_purchases(self, start, end):
        out = []
        for a in self.purchases:
            out.extend(a.fetch(start, end))
        return sorted(out, key=lambda p: p.day)
