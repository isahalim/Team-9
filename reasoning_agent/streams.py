"""Data stream adapters: one small adapter per stream, behind one interface.

Every adapter turns a source's own format into a few plain records, so the rest
of the agent never sees HealthKit, Plaid or WeatherKit shapes. This module holds
only the record types, the adapter interface, UserStreams and the parsed-receipt
adapter. The adapters that read the synthetic personas live in
reasoning_agent/simulator/, which only the demo imports: the agent never opens a
persona file. A real integration supplies live adapters instead, and nothing
else changes.

    class StreamAdapter:
        name: str
        def fetch(self, start: date, end: date) -> list   # records, end inclusive

The agent only ever asks for data up to the moment it runs, so the demo cannot
peek at the future.
"""

from __future__ import annotations

import re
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
    time: Optional[datetime] = None  # often unknown (Plaid authorized_datetime is null)
    source: str = "plaid"
    items: tuple = ()  # item names, when the source has them (Gmail receipts)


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


class GmailReceipts(StreamAdapter):
    """Item-level order receipts parsed from Gmail (mock).

    The real feed needs gmail.readonly, a restricted scope (CASA review), so the
    demo reads a small hand-made fixture instead: reasoning_agent/mock_data/gmail_receipts.json.
    Unlike Plaid, a receipt has the time and the items, which is what know_11
    (sweet purchase) and know_16 (afternoon caffeine) need. One receipt becomes
    one Purchase per category found in its items.
    """

    name = "gmail_receipts"
    SWEET = ("cookie", "brownie", "donut", "doughnut", "pastry", "chocolate", "candy", "ice cream", "boba",
             "cake", "cupcake", "muffin", "cinnamon roll", "macaron", "gelato")
    CAFFEINE = ("latte", "coffee", "cold brew", "espresso", "americano", "cappuccino", "energy drink",
                "matcha", "mocha")
    ALCOHOL = ("wine", "beer", "seltzer", "vodka", "tequila", "whiskey", "gin", "rum", "cocktail", "margarita",
               "sake", "soju", "sangria", "mimosa", "prosecco", "champagne", "lager", "ipa", "cider")

    def __init__(self, receipts=None):
        self.receipts = list(receipts or [])

    def classify(self, items):
        text = " ".join(items).lower()
        # Whole words (plurals allowed), so "ginger" is not gin and "drumstick" is not rum.
        cats = [c for c, words in (("sweet", self.SWEET), ("caffeine", self.CAFFEINE), ("alcohol", self.ALCOHOL))
                if any(re.search(rf"\b{re.escape(w)}(e?s)?\b", text) for w in words)]
        return cats or ["other"]

    def fetch(self, start, end):
        out = []
        for r in self.receipts:
            t = datetime.fromisoformat(r["received_at"])
            if not start <= t.date() <= end:
                continue
            if r.get("kind") == "takeout":
                # Takeout receipts give restaurant + items for the know_28 tips. Not counted as an
                # order here: Plaid already counts food_delivery.
                out.append(Purchase(t.date(), r["merchant"], float(r.get("total_usd", 0)), "takeout", t, "gmail",
                                    tuple(r["items"])))
                continue
            for cat in self.classify(r["items"]):
                out.append(Purchase(t.date(), r["merchant"], float(r.get("total_usd", 0)), cat, t, "gmail"))
        return sorted(out, key=lambda p: p.time)


@dataclass
class UserStreams:
    """Everything the agent can read for one user. Swap any adapter for a live one."""

    profile: UserProfile
    sleep: StreamAdapter
    activity: StreamAdapter
    symptoms: StreamAdapter
    period_flow: StreamAdapter
    purchases: list  # several purchase streams are merged (Plaid, Gmail receipts, ...)
    weather: StreamAdapter
    checkins: StreamAdapter

    def fetch_purchases(self, start, end):
        out = []
        for a in self.purchases:
            out.extend(a.fetch(start, end))
        return sorted(out, key=lambda p: p.day)
