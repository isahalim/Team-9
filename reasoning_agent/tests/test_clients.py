"""API clients: each source's own format in, plain records out."""

import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from types import SimpleNamespace

from reasoning_agent.clients import GmailReceiptsClient, HealthApiClient, PlaidPurchases, fetch_profile
from reasoning_agent.config import AgentConfig, ServiceConfig
from reasoning_agent.receipt_parser import ReceiptParser
from reasoning_agent.reasoner import ClaudeReasoner, make_reasoner
from reasoning_agent.service import ReasoningService

from .fake_api import API, END, ONBOARDING, START, USER, FakeHttp, FakeParser, fixture_streams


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
        self.assertTrue({"food_delivery", "grocery", "takeout", "caffeine"} <= cats)


class TestGmail(unittest.TestCase):
    def test_each_email_parsed_once(self):
        parser, cache = FakeParser(), {}
        g = GmailReceiptsClient("tok", parser, "America/Chicago", FakeHttp(), cache)
        first = g.fetch(date(2026, 10, 6), date(2026, 10, 20))
        n = parser.calls
        self.assertTrue(first and n)
        g.fetch(date(2026, 10, 6), date(2026, 10, 20))
        self.assertEqual(parser.calls, n)  # cached by message id
        self.assertTrue(all(p.time.tzinfo for p in first))

    def test_parser_request(self):
        sent = {}

        def create(**kw):
            sent.update(kw)
            body = {"is_receipt": True, "merchant": "Patty Shack", "kind": "takeout",
                    "items": ["double cheeseburger", "large fries"], "total_usd": 14.5}
            return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=json.dumps(body))])

        p = ReceiptParser(client=SimpleNamespace(messages=SimpleNamespace(create=create)))
        r = p.parse("orders@doordash.com", "Your order", "...", "2026-11-02T19:05:00-06:00")
        self.assertEqual(sent["model"], "claude-haiku-5-5")
        self.assertEqual(sent["output_config"]["format"]["type"], "json_schema")
        self.assertEqual((r["merchant"], r["kind"], r["items"][1]), ("Patty Shack", "takeout", "large fries"))


class TestService(unittest.TestCase):
    def service(self, d, tokens):
        cfg = ServiceConfig(health_api_url=API, health_api_token="t", data_dir=Path(d))
        tok = SimpleNamespace(get=lambda uid: tokens)
        return ReasoningService(cfg, AgentConfig(reasoner="rules", allow_unverified_tips=True),
                                http=FakeHttp(), parser=FakeParser(), tokens=tok)

    def test_run_then_answer(self):
        with tempfile.TemporaryDirectory() as d:
            svc = self.service(d, {"plaid_access_token": "p", "gmail_access_token": "g"})
            plan = svc.run_daily(USER, date(2026, 10, 29))
            self.assertEqual((plan["slot"], plan["rule_id"]), ("nudge", "know_04"))
            self.assertTrue((Path(d) / "plans" / USER / "2026-10-29.json").exists())
            res = svc.handle_answer(USER, date(2026, 10, 29), "yes", plan["tip_ids"][0])
            self.assertEqual(len(res["shown"]), 2)
            self.assertTrue((Path(d) / "personal_memory.json").exists())

    def test_unconnected_sources_give_no_records(self):
        with tempfile.TemporaryDirectory() as d:
            plan = self.service(d, {}).run_daily(USER, date(2026, 11, 2))
            self.assertNotEqual(plan["rule_id"], "know_11")  # the cookie receipt needs Gmail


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
