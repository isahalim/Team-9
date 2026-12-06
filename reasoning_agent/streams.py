"""Data stream adapters: one small adapter per stream, behind one interface.

Every adapter turns a source's own format into a few plain records, so the rest
of the agent never sees HealthKit, Plaid or WeatherKit shapes. For the demo the
adapters read the synthetic personas in Persona-data-to-ingest/. A real
integration replaces one adapter (for example PlaidPurchases with a live Plaid
webhook, or GmailReceipts with a parsed-receipt feed) and nothing else changes.

    class StreamAdapter:
        name: str
        def fetch(self, start: date, end: date) -> list   # records, end inclusive

The agent only ever asks for data up to the moment it runs, so the demo cannot
peek at the future. ``latent_ground_truth`` in the persona files is never read
here; only the demo's answer simulator uses it.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional

from .config import PERSONA_DIR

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
FOOD_ALLERGENS = {"dairy", "milk", "gluten", "wheat", "nuts", "tree nuts", "peanut", "peanuts", "soy",
                  "egg", "eggs", "fish", "shellfish", "sesame"}

# ---------------------------------------------------------------- persona file source


def _d(s: str) -> date:
    return date.fromisoformat(s[:10])


class PersonaSource:
    """Loads one synthetic persona (profile + 60 days of user data)."""

    ALIASES = {"maya": "cyt-p01-maya", "denise": "cyt-p02-denise"}

    def __init__(self, persona: str, folder: Path = PERSONA_DIR):
        pid = self.ALIASES.get(persona.lower(), persona)
        self.persona_id = pid
        with open(Path(folder) / f"persona_{pid}.json", encoding="utf-8") as f:
            self.persona = json.load(f)
        with open(Path(folder) / f"user_data_{pid}.json", encoding="utf-8") as f:
            self.user_data = json.load(f)
        self.records = {_d(r["date"]): r for r in self.user_data["daily_records"]}
        w = self.user_data["_meta"]["window"]
        self.start, self.end = _d(w["start"]), _d(w["end"])

    def days(self, start: date, end: date):
        d = start
        while d <= end:
            if d in self.records:
                yield d, self.records[d]
            d += timedelta(days=1)

    def source(self, day: date, name: str):
        r = self.records.get(day)
        return (r or {}).get("sources", {}).get(name)


class StreamAdapter:
    name = "stream"

    def fetch(self, start: date, end: date) -> list:  # pragma: no cover - interface
        raise NotImplementedError


class HealthKitSleep(StreamAdapter):
    """HealthKit SleepAnalysis. Watch stages if present, else the phone's in-bed window."""

    name = "sleep"
    ASLEEP = ("AsleepCore", "AsleepDeep", "AsleepREM", "AsleepUnspecified", "Asleep")

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            hk = self.src.source(day, "apple_healthkit") or {}
            asleep = in_bed = 0.0
            for s in hk.get("category_samples", []):
                if s["sampleType"] != "HKCategoryTypeIdentifierSleepAnalysis":
                    continue
                mins = (datetime.fromisoformat(s["endDate"]) - datetime.fromisoformat(s["startDate"])).total_seconds() / 60
                if s["value"].endswith(self.ASLEEP):
                    asleep += mins
                elif s["value"].endswith("InBed"):
                    in_bed += mins
            if asleep:
                out.append(SleepNight(day, round(asleep), "watch_stages"))
            elif in_bed:
                out.append(SleepNight(day, round(in_bed), "phone_in_bed"))
        return out


class HealthKitActivity(StreamAdapter):
    name = "activity"

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            hk = self.src.source(day, "apple_healthkit") or {}
            steps = ex = None
            for q in hk.get("quantity_statistics", []):
                if q["quantityType"].endswith("StepCount"):
                    steps = int(q["sumQuantity"]["value"])
                elif q["quantityType"].endswith("AppleExerciseTime"):
                    ex = int(q["sumQuantity"]["value"])
            if steps is not None:
                out.append(DailyActivity(day, steps, ex))
        return out


class HealthKitSymptoms(StreamAdapter):
    name = "symptoms"
    KINDS = {
        "AbdominalCramps": "cramps", "PelvicPain": "pelvic_pain", "Bloating": "bloating",
        "MoodChanges": "mood_changes", "BreastPain": "breast_pain", "Fatigue": "fatigue",
        "HotFlashes": "hot_flashes", "NightSweats": "night_sweats", "SleepChanges": "sleep_changes",
        "Headache": "headache", "GeneralizedBodyAche": "body_ache", "MemoryLapse": "memory_lapse",
        "IntermenstrualBleeding": "intermenstrual_bleeding",
    }

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            hk = self.src.source(day, "apple_healthkit") or {}
            for s in hk.get("category_samples", []):
                key = s["sampleType"].replace("HKCategoryTypeIdentifier", "")
                if key in self.KINDS:
                    sev = s["value"] if s["value"] in ("mild", "moderate", "severe") else "present"
                    out.append(Symptom(day, self.KINDS[key], sev))
        return out


class HealthKitPeriods(StreamAdapter):
    """HealthKit menstrualFlow samples (written by Apple Cycle Tracking, Clue, Flo...)."""

    name = "period_flow"

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            hk = self.src.source(day, "apple_healthkit") or {}
            for s in hk.get("category_samples", []):
                if s["sampleType"] == "HKCategoryTypeIdentifierMenstrualFlow":
                    md = s.get("metadata") or {}
                    out.append(FlowDay(day, s["value"], bool(md.get("HKMenstrualCycleStart"))))
        return out


class PlaidPurchases(StreamAdapter):
    """Card transactions via Plaid: merchant, amount, date (no item lists)."""

    name = "purchases"
    CAFFEINE = ("STARBUCKS", "COFFEE", "CAFE", "DUNKIN", "PEET", "BLUE BOTTLE", "ESPRESSO")
    ALCOHOL = ("LIQUOR", "WINE", "SPIRITS", "BREWERY", "TAPROOM", "SPEC'S", "TOTAL WINE", "BINNY")
    SWEET = ("INSOMNIA", "BOBA", "DONUT", "CANDY", "BAKERY", "ICE CREAM", "CRUMBL", "GELATO", "SWEETS")

    def __init__(self, src: PersonaSource):
        self.src = src

    def classify(self, p):
        name = (p.get("name") or "").upper()
        detailed = ((p.get("personal_finance_category") or {}).get("detailed") or "")
        if "MEMBERSHIP" in name or "DASHPASS" in name or detailed.startswith("GENERAL_SERVICES"):
            return "subscription"
        if any(k in name for k in self.ALCOHOL) or "BEER_WINE_AND_LIQUOR" in detailed:
            return "alcohol"
        if any(k in name for k in self.CAFFEINE) or detailed == "FOOD_AND_DRINK_COFFEE":
            return "caffeine"
        if any(k in name for k in self.SWEET):
            return "sweet"
        if detailed == "FOOD_AND_DRINK_GROCERIES":
            return "grocery"
        if detailed.startswith("FOOD_AND_DRINK"):
            return "food_delivery" if p.get("payment_channel") == "online" else "other"
        return "other"

    def fetch(self, start, end):
        out = []
        # Plaid rows sit on the purchase date (authorized_date), which can lag the record date.
        for day, _ in self.src.days(start - timedelta(days=3), end + timedelta(days=3)):
            for p in (self.src.source(day, "plaid_transactions") or {}).get("added", []):
                bought = _d(p.get("authorized_date") or p["date"])
                if not start <= bought <= end:
                    continue
                t = p.get("authorized_datetime")
                out.append(Purchase(bought, p.get("merchant_name") or p.get("name"), float(p["amount"]),
                                    self.classify(p), datetime.fromisoformat(t.replace("Z", "+00:00")) if t else None))
        return sorted(out, key=lambda x: x.day)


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

    @classmethod
    def from_fixture(cls, persona_id, path=None):
        path = Path(path) if path else Path(__file__).parent / "mock_data" / "gmail_receipts.json"
        if not path.exists():
            return cls()
        with open(path, encoding="utf-8") as f:
            return cls(json.load(f).get(persona_id, []))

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
                # order here: Plaid already counts food_delivery, and alcohol items are never kept.
                items = tuple(i for i in r["items"] if "alcohol" not in self.classify([i]))
                out.append(Purchase(t.date(), r["merchant"], float(r.get("total_usd", 0)), "takeout", t, "gmail",
                                    items))
                continue
            for cat in self.classify(r["items"]):
                out.append(Purchase(t.date(), r["merchant"], float(r.get("total_usd", 0)), cat, t, "gmail"))
        return sorted(out, key=lambda p: p.time)


class WeatherKit(StreamAdapter):
    name = "weather"

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            w = (self.src.source(day, "apple_weatherkit") or {}).get("forecastDaily_day")
            if not w:
                continue
            dt = w.get("daytimeForecast") or {}
            out.append(Weather(day, w.get("conditionCode", ""), dt.get("cloudCover"), w.get("precipitationChance"),
                               w.get("temperatureMax"),
                               datetime.fromisoformat(w["sunset"]) if w.get("sunset") else None))
        return out


class CycleTuneCheckins(StreamAdapter):
    """The app's own one-tap 1 to 5 mood and stress check-in."""

    name = "checkins"

    def __init__(self, src: PersonaSource):
        self.src = src

    def fetch(self, start, end):
        out = []
        for day, _ in self.src.days(start, end):
            c = self.src.source(day, "cycletune_checkin")
            if c:
                out.append(CheckIn(day, c.get("mood_1to5"), c.get("stress_1to5"), c.get("energy_1to5"),
                                   tuple(c.get("cravings") or ())))
        return out


def profile_from_persona(src: PersonaSource) -> UserProfile:
    """Onboarding profile. A real app fills this from the onboarding questionnaire."""
    p = src.persona
    demo = p.get("demographics", {})
    health = p.get("health_background", {})
    repro = p.get("reproductive_profile", {})
    life = p.get("lifestyle_preferences", {})
    recep = p.get("nudge_receptivity", {})
    contraception = repro.get("contraception", {})
    hormonal = contraception.get("hormonal")
    if hormonal is None:
        m = (contraception.get("method") or "").lower()
        hormonal = any(k in m for k in ("pill", "hormonal", "patch", "ring", "implant", "shot")) and "non-hormonal" not in m
    allergies = [a.split(" (")[0].lower() for a in health.get("allergies", [])]
    diet = (life.get("diet") or "").split(";")[0].split(",")[0].strip().lower() or None
    welcomed = " ".join(recep.get("welcomed_topics", [])).lower()
    return UserProfile(
        user_id=src.persona_id,
        display_name=demo.get("display_name", src.persona_id),
        age=demo.get("age"),
        timezone=demo.get("location", {}).get("timezone", "UTC"),
        diet=None if diet in (None, "omnivore") else diet,
        allergies=[a for a in allergies if a in FOOD_ALLERGENS],
        perimenopause="perimenopause" in (repro.get("life_stage") or "").lower(),
        hormonal_contraception=bool(hormonal),
        food_nudges_opt_in="craving" in welcomed or "protein" in welcomed,
        self_reported_diagnoses=[c["name"] for c in health.get("conditions", [])],
        preferred_windows=recep.get("preferred_delivery_windows", []),
        quiet_hours=recep.get("quiet_hours"),
        tone=recep.get("preferred_tone"),
        prior_cycle_lengths=(repro.get("cycle_history_last_6") or {}).get("lengths_days", []),
    )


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


def persona_streams(persona: str) -> tuple:
    """(UserStreams, PersonaSource) for a synthetic persona: 'maya' or 'denise'."""
    src = PersonaSource(persona)
    streams = UserStreams(
        profile=profile_from_persona(src),
        sleep=HealthKitSleep(src),
        activity=HealthKitActivity(src),
        symptoms=HealthKitSymptoms(src),
        period_flow=HealthKitPeriods(src),
        purchases=[PlaidPurchases(src), GmailReceipts.from_fixture(src.persona_id)],
        weather=WeatherKit(src),
        checkins=CycleTuneCheckins(src),
    )
    return streams, src
