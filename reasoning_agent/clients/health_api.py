"""The CycleTune backend API: what the iOS app syncs from HealthKit, the in-app
check-ins, and the onboarding profile.

HealthKit has no server API: the app reads it on the phone (with her permission)
and uploads the raw samples to our backend. These adapters read them back:

    GET {base}/v1/users/{user_id}/healthkit/category-samples?start=&end=
    GET {base}/v1/users/{user_id}/healthkit/quantity-statistics?start=&end=
    GET {base}/v1/users/{user_id}/checkins?start=&end=
    GET {base}/v1/users/{user_id}/profile

Samples keep Apple's field names (sampleType, startDate, endDate, value, metadata).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from ..http_client import HttpClient
from ..streams import CheckIn, DailyActivity, FlowDay, SleepNight, StreamAdapter, Symptom, UserProfile


def _d(s: str) -> date:
    return date.fromisoformat(s[:10])


class HealthApiClient:
    def __init__(self, base_url, token, http=None):
        self.base = base_url.rstrip("/")
        self.headers = {"Authorization": f"Bearer {token}"}
        self.http = http or HttpClient()

    def get(self, user_id, path, start=None, end=None):
        params = {"start": start.isoformat(), "end": end.isoformat()} if start else None
        return self.http.get_json(f"{self.base}/v1/users/{user_id}/{path}", self.headers, params)


class _HealthAdapter(StreamAdapter):
    def __init__(self, api: HealthApiClient, user_id: str):
        self.api, self.user_id = api, user_id

    def _category(self, start, end):
        # A sleep night ends on the morning of `start`, so ask from the evening before.
        return self.api.get(self.user_id, "healthkit/category-samples", start - timedelta(days=1), end) or []


class HealthKitSleep(_HealthAdapter):
    """SleepAnalysis. Watch stages if present, else the phone's in-bed window. A night belongs to the day she wakes."""

    name = "sleep"
    ASLEEP = ("AsleepCore", "AsleepDeep", "AsleepREM", "AsleepUnspecified", "Asleep")

    def fetch(self, start, end):
        asleep, in_bed = {}, {}
        for s in self._category(start, end):
            if s["sampleType"] != "HKCategoryTypeIdentifierSleepAnalysis":
                continue
            day = _d(s["endDate"])
            mins = (datetime.fromisoformat(s["endDate"]) - datetime.fromisoformat(s["startDate"])).total_seconds() / 60
            if s["value"].endswith(self.ASLEEP):
                asleep[day] = asleep.get(day, 0) + mins
            elif s["value"].endswith("InBed"):
                in_bed[day] = in_bed.get(day, 0) + mins
        out = []
        for day in sorted(set(asleep) | set(in_bed)):
            if not start <= day <= end:
                continue
            if asleep.get(day):
                out.append(SleepNight(day, round(asleep[day]), "watch_stages"))
            else:
                out.append(SleepNight(day, round(in_bed[day]), "phone_in_bed"))
        return out


class HealthKitActivity(_HealthAdapter):
    name = "activity"

    def fetch(self, start, end):
        steps, ex = {}, {}
        for q in self.api.get(self.user_id, "healthkit/quantity-statistics", start, end) or []:
            day = _d(q["startDate"])
            if q["quantityType"].endswith("StepCount"):
                steps[day] = int(q["sumQuantity"]["value"])
            elif q["quantityType"].endswith("AppleExerciseTime"):
                ex[day] = int(q["sumQuantity"]["value"])
        return [DailyActivity(d, steps[d], ex.get(d)) for d in sorted(steps) if start <= d <= end]


class HealthKitSymptoms(_HealthAdapter):
    name = "symptoms"
    KINDS = {
        "AbdominalCramps": "cramps", "PelvicPain": "pelvic_pain", "Bloating": "bloating",
        "MoodChanges": "mood_changes", "BreastPain": "breast_pain", "Fatigue": "fatigue",
        "HotFlashes": "hot_flashes", "NightSweats": "night_sweats", "SleepChanges": "sleep_changes",
        "Headache": "headache", "GeneralizedBodyAche": "body_ache", "MemoryLapse": "memory_lapse",
        "IntermenstrualBleeding": "intermenstrual_bleeding",
    }

    def fetch(self, start, end):
        out = []
        for s in self._category(start, end):
            key = s["sampleType"].replace("HKCategoryTypeIdentifier", "")
            day = _d(s["startDate"])
            if key in self.KINDS and start <= day <= end:
                sev = s["value"] if s["value"] in ("mild", "moderate", "severe") else "present"
                out.append(Symptom(day, self.KINDS[key], sev))
        return out


class HealthKitPeriods(_HealthAdapter):
    """menstrualFlow samples (written by Apple Cycle Tracking, Clue, Flo...)."""

    name = "period_flow"

    def fetch(self, start, end):
        out = []
        for s in self._category(start, end):
            day = _d(s["startDate"])
            if s["sampleType"] == "HKCategoryTypeIdentifierMenstrualFlow" and start <= day <= end:
                md = s.get("metadata") or {}
                out.append(FlowDay(day, s["value"], bool(md.get("HKMenstrualCycleStart"))))
        return out


class CheckinsClient(_HealthAdapter):
    """The app's own one-tap 1 to 5 mood and stress check-in."""

    name = "checkins"

    def fetch(self, start, end):
        out = []
        for c in self.api.get(self.user_id, "checkins", start, end) or []:
            day = _d(c["date"])
            if start <= day <= end:
                out.append(CheckIn(day, c.get("mood_1to5"), c.get("stress_1to5"), c.get("energy_1to5"),
                                   tuple(c.get("cravings") or ())))
        return out


PROFILE_FIELDS = set(UserProfile.__dataclass_fields__)


def fetch_profile(api: HealthApiClient, user_id: str) -> tuple:
    """(UserProfile, account) from her onboarding answers.

    account holds what the agent needs besides the profile: joined_on (first day
    of data), last_period_start (typed at onboarding) and location (for weather).
    """
    raw = api.get(user_id, "profile") or {}
    profile = UserProfile(**{k: v for k, v in raw.items() if k in PROFILE_FIELDS})
    account = {
        "joined_on": _d(raw["joined_on"]) if raw.get("joined_on") else None,
        "last_period_start": _d(raw["last_period_start"]) if raw.get("last_period_start") else None,
        "location": raw.get("location"),
    }
    return profile, account
