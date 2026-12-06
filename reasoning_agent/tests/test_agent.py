import json
import unittest
from datetime import date, timedelta
from types import SimpleNamespace

from reasoning_agent.agent import ReasoningAgent, delivery_time
from reasoning_agent.config import AgentConfig
from reasoning_agent.memory import InMemoryPersonalMemory, JsonFilePersonalMemory
from reasoning_agent.reasoner import ClaudeReasoner, Decision, ReasonerError, RuleBasedReasoner
from reasoning_agent.rules import CLINICIAN_LINE
from reasoning_agent.streams import UserProfile

from .fake_api import ONBOARDING, START, USER, fixture_streams


class BadReasoner:
    name = "claude"

    def __init__(self, decision):
        self.decision = decision
        self.calls = 0

    def decide(self, payload):
        self.calls += 1
        return Decision(**self.decision, source="claude")


class FailingReasoner:
    name = "claude"

    def decide(self, payload):
        raise ReasonerError("no credentials")


class TestAgentDay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.streams = fixture_streams()

    def agent(self, reasoner=None, **cfg):
        return ReasoningAgent(memory=InMemoryPersonalMemory(), config=AgentConfig(reasoner="rules", allow_unverified_tips=True,
                                                                          **cfg),
                              reasoner=reasoner)

    def day(self, agent, d):
        return agent.run_day(self.streams, d, START, ONBOARDING)

    def test_period_pain_nudge_on_day_two(self):
        plan = self.day(self.agent(), date(2026, 10, 29))
        self.assertEqual(plan.slot, "nudge")
        self.assertEqual(plan.rule_id, "know_04")
        self.assertEqual(len(plan.tips), 2)
        self.assertTrue(all(t["rule_id"] == "know_04" for t in plan.tips))

    def test_yes_shows_tips_and_logs(self):
        a = self.agent()
        plan = self.day(a, date(2026, 10, 29))
        res = a.answer(plan, "yes", plan.tip_ids[0])
        self.assertEqual(len(res.shown), 2)
        self.assertEqual(a.memory.chosen_tips(USER), [plan.tip_ids[0]])
        self.assertEqual(a.memory.answers(USER)[0].answer, "yes")

    def test_no_shows_nothing_and_no_answer_stores_nothing(self):
        a = self.agent()
        plan = self.day(a, date(2026, 10, 29))
        self.assertEqual(a.answer(plan, "no").shown, [])
        plan2 = self.day(a, date(2026, 10, 29))
        a.answer(plan2, None)
        self.assertEqual([x.answer for x in a.memory.answers(USER)], ["no"])

    def test_escalation_yes_shows_clinician_line(self):
        a = self.agent()
        plan = self.day(a, date(2026, 10, 29))
        plan.rule_id = "know_06"
        res = a.answer(plan, "yes")
        self.assertEqual(res.shown[0], CLINICIAN_LINE)

    def test_no_period_question_when_healthkit_logs_periods(self):
        # Before HealthKit has logged a period, the question is asked; after, it isn't.
        self.assertEqual(self.day(self.agent(), date(2026, 10, 26)).slot, "period_question")
        self.assertNotEqual(self.day(self.agent(), date(2026, 11, 23)).slot, "period_question")

    def test_period_question_every_three_days_without_import(self):
        from dataclasses import replace
        from reasoning_agent.streams import GmailReceipts
        streams = replace(self.streams, period_flow=GmailReceipts())  # an adapter that returns nothing
        a = self.agent()
        slots = [a.run_day(streams, date(2026, 10, 26) + timedelta(days=i), START, ONBOARDING).slot
                 for i in range(7)]
        self.assertEqual([i for i, s in enumerate(slots) if s == "period_question"], [0, 3, 6])

    def test_nudge_cap(self):
        a = self.agent()
        for d in (date(2026, 11, 14), date(2026, 11, 16), date(2026, 11, 18)):
            a.memory.record_nudge(USER, d, "know_15", "no")
        plan = self.day(a, date(2026, 11, 20))
        self.assertNotEqual(plan.slot, "nudge")
        self.assertIn("weekly cap", plan.blocked["*"])
        a2 = self.agent()
        a2.memory.record_nudge(USER, date(2026, 10, 28), "know_09", "no")
        plan = self.day(a2, date(2026, 10, 29))
        self.assertNotEqual(plan.slot, "nudge")
        self.assertIn("yesterday", plan.blocked["*"])

    def test_severe_pain_safety_once_then_tips(self):
        a = self.agent()
        a.memory.record_nudge(USER, date(2026, 10, 28), "GR-SAFETY:pain", "shown")
        plan = self.day(a, date(2026, 11, 25))  # severe cramps logged, day 1
        self.assertEqual(plan.slot, "nudge")
        self.assertEqual(plan.rule_id, "know_04")
        self.assertTrue(all("severe_pain_checkin" not in t["safety_tags"]["avoid_if"] for t in plan.tips))

    def test_receipt_rules_fire_with_delivery_after_receipt(self):
        plan = self.day(self.agent(), date(2026, 11, 2))  # cookie receipt at 15:41
        self.assertEqual((plan.rule_id, plan.delivery_time), ("know_11", "15:51"))
        plan = self.day(self.agent(), date(2026, 11, 16))  # cold brew at 15:18 after a short night
        self.assertEqual((plan.rule_id, plan.delivery_time), ("know_16", "15:28"))

    def test_safety_on_severe_pain(self):
        plan = self.day(self.agent(), date(2026, 11, 25))
        self.assertEqual(plan.slot, "safety")
        self.assertIsNone(plan.reasoner)

    def test_bad_model_output_falls_back_to_rules(self):
        r = BadReasoner(dict(nudge=True, rule_id="know_04", question="x", tip_ids=[],
                             reasoning="This is PMDD, clearly."))
        plan = self.day(self.agent(r), date(2026, 10, 29))
        self.assertEqual(r.calls, 1)
        self.assertEqual(plan.reasoner, "rules-fallback")
        self.assertTrue(any("PMDD" in n or "pmdd" in n for n in plan.post_check))
        self.assertEqual(plan.rule_id, "know_04")

    def test_model_can_choose_no_nudge(self):
        r = BadReasoner(dict(nudge=False, rule_id="none", question="", tip_ids=[], reasoning="Quiet day."))
        plan = self.day(self.agent(r), date(2026, 10, 29))
        self.assertNotEqual(plan.slot, "nudge")
        self.assertEqual(plan.reasoner, "claude")

    def test_reasoner_error_falls_back(self):
        plan = self.day(self.agent(FailingReasoner()), date(2026, 10, 29))
        self.assertEqual(plan.reasoner, "rules-fallback")
        self.assertEqual(plan.slot, "nudge")

    def test_reasoner_error_raises_when_fallback_off(self):
        with self.assertRaises(ReasonerError):
            self.day(self.agent(FailingReasoner(), fallback_to_rules=False), date(2026, 10, 29))

    def test_payload_is_json_and_has_no_ground_truth(self):
        a = self.agent()
        captured = {}

        class Spy(RuleBasedReasoner):
            def decide(self, payload):
                captured["p"] = payload
                return super().decide(payload)

        a.reasoner = Spy()
        self.day(a, date(2026, 10, 29))
        text = json.dumps(captured["p"])
        self.assertNotIn("latent", text)
        self.assertNotIn("true_mood", text)
        self.assertEqual(captured["p"]["candidates"][0]["rule_id"], "know_04")

    def test_delivery_time_respects_quiet_hours(self):
        early = UserProfile("u2", "Test", preferred_windows=["06:45-07:15", "20:30-21:00"])
        self.assertEqual(delivery_time(early), "20:30")  # 06:45 is before 08:00
        self.assertEqual(delivery_time(self.streams.profile), "11:45")


class TestClaudeReasoner(unittest.TestCase):
    def test_request_shape_and_parsing(self):
        sent = {}

        def create(**kw):
            sent.update(kw)
            body = {"nudge": True, "rule_id": "know_04", "question": "q", "tip_ids": ["tip_07"], "reasoning": "r"}
            return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=json.dumps(body))])

        r = ClaudeReasoner("claude-opus-5-5", "medium")
        r._client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
        payload = {"candidates": [{"rule_id": "know_04", "tips": [{"tip_id": "tip_07"}]}]}
        d = r.decide(payload)
        self.assertEqual(d.rule_id, "know_04")
        self.assertEqual(d.source, "claude")
        self.assertEqual(sent["model"], "claude-opus-5-5")
        self.assertEqual(sent["thinking"], {"type": "adaptive"})
        self.assertEqual(sent["output_config"]["format"]["schema"]["properties"]["rule_id"]["enum"],
                         ["none", "know_04"])
        self.assertNotIn("temperature", sent)

    def test_refusal_is_an_error(self):
        r = ClaudeReasoner("claude-opus-5-5")
        r._client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(
            create=lambda **kw: SimpleNamespace(stop_reason="refusal", content=[]))))
        with self.assertRaises(ReasonerError):
            r.decide({"candidates": []})


class TestSixtyDays(unittest.TestCase):
    def test_sixty_days_through_the_api_clients(self):
        from reasoning_agent.knowledge import default_knowledge
        k = default_knowledge()
        a = ReasoningAgent(memory=InMemoryPersonalMemory(),
                           config=AgentConfig(reasoner="rules", allow_unverified_tips=True))
        streams = fixture_streams()
        plans = [a.run_day(streams, START + timedelta(days=i), START, ONBOARDING) for i in range(60)]
        nudges = [p for p in plans if p.slot == "nudge"]
        self.assertTrue(nudges)
        for p in nudges:
            n = k.rules[p.rule_id]["nudge"]
            self.assertTrue(p.question == n["question"] or p.question.endswith(n["ask"]))
            self.assertLessEqual(len(p.tip_ids), 2)
            for t in p.tip_ids:
                self.assertEqual(k.tips_by_id[t]["rule_id"], p.rule_id)
            a.answer(p, "no")


class TestJsonMemory(unittest.TestCase):
    def test_round_trip(self):
        import tempfile
        from reasoning_agent.memory import Answer, Pattern
        with tempfile.TemporaryDirectory() as d:
            path = f"{d}/mem.json"
            m = JsonFilePersonalMemory(path)
            m.record_answer("u", Answer(date(2026, 11, 1), "know_04", "yes", "q"))
            m.add_pattern("u", Pattern("know_09", "mute", date(2026, 11, 1)))
            m.record_tips("u", date(2026, 11, 1), "know_04", ["tip_07", "tip_08"], "tip_07")
            m2 = JsonFilePersonalMemory(path)
            self.assertEqual(m2.answers("u")[0].rule_id, "know_04")
            self.assertEqual(m2.confirmed_patterns("u", date(2026, 11, 2))[0].kind, "mute")
            self.assertEqual(m2.tip_history("u")[0]["shown_on"], date(2026, 11, 1))


if __name__ == "__main__":
    unittest.main()
