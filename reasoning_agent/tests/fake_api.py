"""A fake HTTP transport that answers like the real APIs, from tests/fixtures/user_maya.json.

The fixture is one synthetic user's data in each API's own format (CycleTune
backend, Plaid /transactions/sync, WeatherKit, Google Calendar events.list).
"""

import json
from datetime import date
from pathlib import Path

from reasoning_agent.clients import (CheckinsClient, GoogleCalendarBusy, HealthApiClient, HealthKitActivity,
                                     HealthKitPeriods, HealthKitSleep, HealthKitSymptoms, PlaidPurchases,
                                     WeatherKitClient, fetch_profile)
from reasoning_agent.streams import UserStreams

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "user_maya.json").read_text())
USER = "user_maya"
API = "https://api.test"
START = date(2026, 10, 6)  # her first day in the app
END = date(2026, 12, 4)
ONBOARDING = date(2026, 9, 29)  # the last period start she typed at onboarding


def _d(s):
    return date.fromisoformat(s[:10])


class FakeHttp:
    def __init__(self, fixture=FIXTURE):
        self.fx = fixture
        self.calls = []

    def get_json(self, url, headers=None, params=None):
        self.calls.append(("GET", url, params))
        p = params or {}
        if url.startswith(API):
            path = url.split(f"/v1/users/{USER}/", 1)[1]
            if path == "profile":
                return self.fx["profile"]
            lo, hi = date.fromisoformat(p["start"]), date.fromisoformat(p["end"])
            if path == "healthkit/category-samples":
                return [s for s in self.fx["healthkit"]["category_samples"]
                        if lo <= _d(s["startDate"]) <= hi or lo <= _d(s["endDate"]) <= hi]
            if path == "healthkit/quantity-statistics":
                return [q for q in self.fx["healthkit"]["quantity_statistics"] if lo <= _d(q["startDate"]) <= hi]
            if path == "checkins":
                return [c for c in self.fx["checkins"] if lo <= _d(c["date"]) <= hi]
        if url.startswith("https://weatherkit.apple.com"):
            return self.fx["weatherkit"]
        if url.startswith("https://www.googleapis.com/calendar/v3/"):
            lo, hi = p["timeMin"][:10], p["timeMax"][:10]
            items = [e for e in self.fx["google_calendar"]["items"]
                     if lo <= (e["start"].get("dateTime") or e["start"]["date"])[:10] < hi]
            return {"kind": "calendar#events", "items": items}
        raise AssertionError(f"unexpected GET {url}")

    def post_json(self, url, body, headers=None):
        self.calls.append(("POST", url, body))
        if url.endswith("/transactions/sync"):
            return self.fx["plaid_transactions_sync"]
        raise AssertionError(f"unexpected POST {url}")


def fixture_streams(http=None):
    http = http or FakeHttp()
    api = HealthApiClient(API, "token", http)
    profile, _ = fetch_profile(api, USER)
    return UserStreams(
        profile=profile,
        sleep=HealthKitSleep(api, USER), activity=HealthKitActivity(api, USER),
        symptoms=HealthKitSymptoms(api, USER), period_flow=HealthKitPeriods(api, USER),
        purchases=[PlaidPurchases("id", "secret", "access-token", "sandbox", http, profile.timezone)],
        weather=WeatherKitClient(30.27, -97.74, profile.timezone, lambda: "jwt", http),
        checkins=CheckinsClient(api, USER),
        calendar=GoogleCalendarBusy("calendar-token", profile.timezone, http),
    )
