"""A fake HTTP transport that answers like the real APIs, from tests/fixtures/user_maya.json.

The fixture is one synthetic user's data in each API's own format (CycleTune
backend, Plaid /transactions/sync, WeatherKit, Gmail + receipt parser output).
"""

import base64
import json
from datetime import date, datetime
from pathlib import Path

from reasoning_agent.clients import (CheckinsClient, GmailReceiptsClient, HealthApiClient, HealthKitActivity,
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
        if url.endswith("/messages"):  # Gmail list: one message per fixture receipt in the window
            after = datetime.strptime(p["q"].split("after:")[1].split()[0], "%Y/%m/%d").date()
            before = datetime.strptime(p["q"].split("before:")[1].split()[0], "%Y/%m/%d").date()
            ids = [f"m{i}" for i, r in enumerate(self.fx["parsed_receipts"]) if after <= _d(r["received_at"]) < before]
            return {"messages": [{"id": i} for i in ids]}
        if "/messages/" in url:
            i = int(url.rsplit("/m", 1)[1])
            r = self.fx["parsed_receipts"][i]
            t = int(datetime.fromisoformat(r["received_at"]).timestamp() * 1000)
            body = base64.urlsafe_b64encode(f"receipt #{i}".encode()).decode()
            return {"id": f"m{i}", "internalDate": str(t),
                    "payload": {"mimeType": "text/plain", "headers": [{"name": "From", "value": r["from"]},
                                                                      {"name": "Subject", "value": "Your order"}],
                                "body": {"data": body}}}
        raise AssertionError(f"unexpected GET {url}")

    def post_json(self, url, body, headers=None):
        self.calls.append(("POST", url, body))
        if url.endswith("/transactions/sync"):
            return self.fx["plaid_transactions_sync"]
        raise AssertionError(f"unexpected POST {url}")


class FakeParser:
    """Stands in for the Claude receipt parser: returns the fixture's parsed receipt for that email."""

    def __init__(self, fixture=FIXTURE):
        self.fx, self.calls = fixture, 0

    def parse(self, sender, subject, body, received_at):
        self.calls += 1
        r = dict(self.fx["parsed_receipts"][int(body.split("#")[1])])
        return r


def fixture_streams(http=None, parser=None):
    http = http or FakeHttp()
    api = HealthApiClient(API, "token", http)
    profile, _ = fetch_profile(api, USER)
    return UserStreams(
        profile=profile,
        sleep=HealthKitSleep(api, USER), activity=HealthKitActivity(api, USER),
        symptoms=HealthKitSymptoms(api, USER), period_flow=HealthKitPeriods(api, USER),
        purchases=[PlaidPurchases("id", "secret", "access-token", "sandbox", http),
                   GmailReceiptsClient("gmail-token", parser or FakeParser(), profile.timezone, http)],
        weather=WeatherKitClient(30.27, -97.74, profile.timezone, lambda: "jwt", http),
        checkins=CheckinsClient(api, USER),
    )
