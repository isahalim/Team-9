"""Simulated users for the demo: adapters that read the synthetic persona files.

This is the only code that opens Persona-data-to-ingest/ or the mock receipts.
The agent itself (agent, signals, rules, reasoner, guardrails) never imports
this package. It only sees a UserStreams, exactly as it would with live
HealthKit, Plaid, Gmail and WeatherKit adapters. The demo runner builds the
streams here and hands them to the agent.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path

from ..config import REPO_ROOT
from ..streams import (CheckIn, DailyActivity, FlowDay, GmailReceipts, Purchase, SleepNight, StreamAdapter,
                       Symptom, UserProfile, UserStreams, Weather)

PERSONA_DIR = REPO_ROOT / "Persona-data-to-ingest"
RECEIPTS_FIXTURE = Path(__file__).parent / "mock_data" / "gmail_receipts.json"


FOOD_ALLERGENS = {"dairy", "milk", "gluten", "wheat", "nuts", "tree nuts", "peanut", "peanuts", "soy",
                  "egg", "eggs", "fish", "shellfish", "sesame"}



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


def receipts_from_fixture(persona_id, path=RECEIPTS_FIXTURE) -> GmailReceipts:
    """Mock parsed Gmail receipts for one persona (stands in for the receipt-parsing job)."""
    path = Path(path)
    if not path.exists():
        return GmailReceipts()
    with open(path, encoding="utf-8") as f:
        return GmailReceipts(json.load(f).get(persona_id, []))


def persona_streams(persona: str) -> tuple:
    """(UserStreams, PersonaSource) for a synthetic persona: 'maya' or 'denise'."""
    src = PersonaSource(persona)
    streams = UserStreams(
        profile=profile_from_persona(src),
        sleep=HealthKitSleep(src),
        activity=HealthKitActivity(src),
        symptoms=HealthKitSymptoms(src),
        period_flow=HealthKitPeriods(src),
        purchases=[PlaidPurchases(src), receipts_from_fixture(src.persona_id)],
        weather=WeatherKit(src),
        checkins=CycleTuneCheckins(src),
    )
    return streams, src
