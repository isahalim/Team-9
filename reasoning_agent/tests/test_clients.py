"""API clients: each source's own format in, plain records out."""

import json
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace

from reasoning_agent.clients import GoogleCalendarBusy, HealthApiClient, PlaidPurchases, fetch_profile
from reasoning_agent.config import AgentConfig, ServiceConfig
from reasoning_agent.memory import PersonalMemory
from reasoning_agent.reasoner import ClaudeReasoner, make_reasoner
from reasoning_agent.service import ReasoningService

from .fake_api import API, END, ONBOARDING, START, USER, FakeHttp, fixture_streams


class TestHealthApi(unittest.TestCase):
    def test_profile_and_account(self):
        profile, account = fetch_profile(HealthApiClient(API, "t", FakeHttp()), USER)
        self.assertEqual(profile.user_id, USER)
        self.assertFalse(profile.hormonal_contraception)
        self.assertEqual((account["joined_on"], account["last_period_start"]), (START, ONBOARDING))

    def test_sleep_belongs_to_the_wake_day(self):
        s = fixture_streams().sleep.fetch(date(2026, 10, 9), date(2026, 10, 9))
        self.assertEqual([n.day for n in s], [date(2026, 10, 9)])
        self.assertTrue(180 < s[0].asleep_min < 720 and s[0].source == "watch_stages")

    def test_period_starts(self):
        flows = fixture_streams().period_flow.fetch(START, END)
        self.assertEqual(sorted(f.day for f in flows if f.cycle_start), [date(2026, 10, 28), date(2026, 11, 25)])


class TestPlaid(unittest.TestCase):
    def test_sync_pages_and_removals(self):
        pages = [
            {"added": [{"transaction_id": "a", "amount": 5, "date": "2026-11-02", "name": "BLUE BOTTLE COFFEE"},
                       {"transaction_id": "b", "amount": 9, "date": "2026-11-02", "name": "X"}],
                "removed": [], "has_more": True, "next_cursor": "c1"},
            {"added": [], "removed": [{"transaction_id": "b"}], "has_more": False, "next_cursor": "c2"},
        ]
        sent = []
        http = SimpleNamespace(post_json=lambda url, body, headers=None: (sent.append(body), pages[len(sent) - 1])[1])
        p = PlaidPurchases("id", "secret", "tok", "sandbox", http)
        rows = p.fetch(date(2026, 11, 1), date(2026, 11, 3))
        self.assertEqual([(r.merchant, r.category) for r in rows], [("BLUE BOTTLE COFFEE", "caffeine")])
        self.assertEqual(sent[1]["cursor"], "c1")
        self.assertEqual(sent[0]["access_token"], "tok")

    def test_categories_from_fixture(self):
        cats = {b.category for b in fixture_streams().fetch_purchases(START, END)}
        self.assertTrue({"food_delivery", "grocery", "caffeine", "sweet"} <= cats)

    def test_time_is_converted_to_her_time_zone(self):
        buys = fixture_streams().fetch_purchases(date(2026, 11, 2), date(2026, 11, 2))
        cookie = next(b for b in buys if b.category == "sweet")
        self.assertEqual(cookie.time, datetime(2026, 11, 2, 15, 41))  # 21:41Z is 15:41 in Chicago

    def test_most_orders_have_no_time(self):
        food = [b for b in fixture_streams().fetch_purchases(START, END) if b.category == "food_delivery"]
        self.assertTrue(sum(b.time is None for b in food) > len(food) / 2)


class TestGoogleCalendar(unittest.TestCase):
    def test_busy_times_only(self):
        busy = fixture_streams().calendar.fetch(date(2026, 11, 18), date(2026, 11, 18))
        # the "free" event, the declined one and all-day events don't block a time
        self.assertEqual([(b.start.time().isoformat(), b.end.time().isoformat()) for b in busy],
                         [("11:30:00", "12:45:00")])
        self.assertFalse(hasattr(busy[0], "summary"))  # titles are never kept

    def test_request(self):
        http = FakeHttp()
        GoogleCalendarBusy("tok", "America/Chicago", http).fetch(date(2026, 11, 18), date(2026, 11, 18))
        _, url, params = http.calls[-1]
        self.assertTrue(url.endswith("/calendars/primary/events"))
        self.assertEqual((params["singleEvents"], params["timeMin"]), ("true", "2026-11-18T00:00:00-06:00"))


class TestService(unittest.TestCase):
    def service(self, d, tokens):
        cfg = ServiceConfig(health_api_url=API, health_api_token="t", data_dir=Path(d))
        tok = SimpleNamespace(get=lambda uid: tokens)
        return ReasoningService(cfg, AgentConfig(reasoner="rules", allow_unverified_tips=True),
                                http=FakeHttp(), memory=PersonalMemory(Path(d) / "pm"), tokens=tok)

    def test_run_then_answer(self):
        with tempfile.TemporaryDirectory() as d:
            svc = self.service(d, {"plaid_access_token": "p", "google_calendar_access_token": "g"})
            plan = svc.run_daily(USER, date(2026, 10, 29))
            self.assertEqual((plan["slot"], plan["rule_id"]), ("nudge", "know_04"))
            self.assertTrue((Path(d) / "plans" / USER / "2026-10-29.json").exists())
            res = svc.handle_answer(USER, date(2026, 10, 29), "yes", plan["tip_ids"][0])
            self.assertEqual(len(res["shown"]), 2)
            pc = json.loads((Path(d) / "pm" / f"{USER}.json").read_text())  # her PC file
            self.assertEqual(pc["pattern_answers"]["know_04"][-1]["answer"], "yes")
            self.assertTrue(pc["tip_history"])
            self.assertTrue((Path(d) / "pm" / f"{USER}.deliveries.json").exists())

    def test_unconnected_sources_give_no_records(self):
        with tempfile.TemporaryDirectory() as d:
            plan = self.service(d, {}).run_daily(USER, date(2026, 11, 2))
            self.assertNotEqual(plan["rule_id"], "know_11")  # the cookie purchase needs Plaid


class TestConfig(unittest.TestCase):
    def test_api_key_reaches_the_client(self):
        r = make_reasoner(AgentConfig(reasoner="claude", anthropic_api_key="sk-test"))
        self.assertIsInstance(r, ClaudeReasoner)
        self.assertEqual(r.api_key, "sk-test")

    def test_env_example_has_key_placeholder(self):
        text = (Path(__file__).resolve().parent.parent / ".env.example").read_text()
        self.assertIn("ANTHROPIC_API_KEY=your-anthropic-api-key-here", text)


if __name__ == "__main__":
    unittest.main()
