import json
import unittest
from datetime import date, datetime, timedelta
from types import SimpleNamespace

from reasoning_agent.agent import ReasoningAgent, delivery_time
from reasoning_agent.config import AgentConfig
from tools import personal_context as PC

from reasoning_agent import guardrails as GR
from reasoning_agent.memory import PersonalMemory
from reasoning_agent.reasoner import ClaudeReasoner, Decision, ReasonerError, RuleBasedReasoner
from reasoning_agent.rules import CLINICIAN_LINE
from reasoning_agent.streams import StreamAdapter, UserProfile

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


class Nothing(StreamAdapter):
    def fetch(self, start, end):
        return []


class TestAgentDay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.streams = fixture_streams()

    def agent(self, reasoner=None, **cfg):
        return ReasoningAgent(memory=PersonalMemory.in_memory(), config=AgentConfig(reasoner="rules", allow_unverified_tips=True,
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
        pc = a.memory.pc(USER)
        self.assertEqual(PC.chosen_before(pc), [plan.tip_ids[0]])
        self.assertEqual(pc["pattern_answers"]["know_04"][-1]["answer"], "yes")

    def test_no_shows_nothing_and_not_sure_or_no_answer_store_nothing(self):
        a = self.agent()
        plan = self.day(a, date(2026, 10, 29))
        self.assertEqual(a.answer(plan, "no").shown, [])
        self.assertEqual(a.answer(plan, "not_sure").logged["route"], "nothing")
        a.answer(plan, None)
        self.assertEqual([x.answer for x in a.memory.answers(USER)], ["no"])
        self.assertEqual(a.memory.pc(USER)["preferences"]["counters"]["ignored_in_a_row"], 1)

    def test_escalation_yes_shows_clinician_line(self):
        a = self.agent()
        plan = self.day(a, date(2026, 10, 29))
        plan.rule_id = "know_06"
        res = a.answer(plan, "yes")
        self.assertEqual(res.shown[0], CLINICIAN_LINE)
        # know_06 is GR tier 2: the answer goes to the safety log, never her PC
        self.assertEqual(res.logged["route"], "safety_log")
        self.assertNotIn("know_06", a.memory.pc(USER)["pattern_answers"])
        entry = a.memory.safety_log(USER)[-1]
        self.assertEqual((entry["type"], entry["answer"], entry["clinician_line_shown"]), ("know_06", "yes", True))

    def test_no_period_question_when_healthkit_logs_periods(self):
        # Before HealthKit has logged a period, the question is asked; after, it isn't.
        self.assertEqual(self.day(self.agent(), date(2026, 10, 26)).slot, "period_question")
        self.assertNotEqual(self.day(self.agent(), date(2026, 11, 23)).slot, "period_question")

    def test_period_question_every_three_days_without_import(self):
        from dataclasses import replace
        streams = replace(self.streams, period_flow=Nothing())
        a = self.agent()
        slots = [a.run_day(streams, date(2026, 10, 26) + timedelta(days=i), START, ONBOARDING).slot
                 for i in range(7)]
        self.assertEqual([i for i, s in enumerate(slots) if s == "period_question"], [0, 3, 6])

    def test_gr_nudge_rules(self):
        # R2 weekly cap and "never two days in a row" come from guardrails.json.
        a = self.agent()
        for d in (date(2026, 11, 14), date(2026, 11, 16), date(2026, 11, 18)):
            a.memory.record_delivery(USER, d, "know_15", "no")
        plan = self.day(a, date(2026, 11, 20))
        self.assertNotEqual(plan.slot, "nudge")
        self.assertTrue(any("R2 weekly cap" in v for v in plan.blocked.values()))
        a2 = self.agent()
        a2.memory.record_delivery(USER, date(2026, 10, 28), "know_09", "no")
        plan = self.day(a2, date(2026, 10, 29))
        self.assertNotEqual(plan.slot, "nudge")
        self.assertTrue(any("two days in a row" in v for v in plan.blocked.values()))

    def test_gr_safety_gate_low_mood(self):
        a = self.agent()
        pc = a.memory.pc(USER, date(2026, 10, 29), self.streams.profile)
        pc["preferences"]["paused_until"] = "2026-10-30"  # her own pause stops everything
        plan = self.day(a, date(2026, 10, 29))
        self.assertIsNone(plan.slot)
        self.assertEqual(plan.reasoning, "paused by user")

    def test_gr_crisis_pause(self):
        a = self.agent()
        a.memory.safety_log(USER).append({"type": "crisis", "at": "2026-10-28T22:00", "category": "suicide"})
        self.assertIsNone(self.day(a, date(2026, 10, 29)).slot)  # R8: 72-hour pause

    def test_severe_sleep_loss_is_tracked_quietly_then_escalates(self):
        from dataclasses import replace
        from reasoning_agent.streams import SleepNight

        class ShortNights(StreamAdapter):
            def __init__(self, days):
                self.days = days

            def fetch(self, start, end):
                return [SleepNight(d, 200, "watch_stages") for d in self.days if start <= d <= end]

        a = self.agent()
        nights = [date(2026, 11, 3), date(2026, 11, 4)]
        streams = replace(self.streams, sleep=ShortNights(nights))
        a.run_day(streams, date(2026, 11, 4), START, ONBOARDING)
        log = a.memory.safety_log(USER)
        self.assertEqual([e["pattern"] for e in log if e["type"] == "protected"], ["P4"])
        plan = a.run_day(streams, date(2026, 11, 5), START, ONBOARDING)  # second occurrence: E1
        self.assertEqual((plan.slot, plan.rule_id), ("safety", "GR-E1:P4"))
        self.assertEqual(plan.message, GR.gr()["escalation"]["messages"]["E1"])

    def test_severe_pain_safety_once_then_gr_r10(self):
        a = self.agent()
        a.memory.record_delivery(USER, date(2026, 10, 28), "GR-SAFETY:pain")
        plan = self.day(a, date(2026, 11, 25))  # severe cramps logged, period day 1
        # GR R10: severe pain on period day 1-2 means no detection nudges (comfort tips on request only)
        self.assertNotEqual(plan.slot, "nudge")
        self.assertEqual(plan.blocked["know_04"], "GR R10 severe pain on period day 1-2")

    def test_timed_purchases_fire_with_delivery_after_purchase(self):
        # Only when Plaid has authorized_datetime (often null)
        plan = self.day(self.agent(), date(2026, 11, 2))  # cookie bought at 15:41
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
        gr = GR.gr()
        self.assertEqual(delivery_time(early, gr), "20:30")  # 06:45 is before 08:00 (GR R3)
        self.assertEqual(delivery_time(self.streams.profile, gr), "11:45")

    def test_delivery_moves_out_of_a_meeting(self):
        gr, p = GR.gr(), self.streams.profile
        meeting = [(datetime(2026, 11, 18, 11, 30), datetime(2026, 11, 18, 12, 45))]
        self.assertEqual(delivery_time(p, gr, busy=meeting), "12:45")
        late = [(datetime(2026, 11, 18, 11, 30), datetime(2026, 11, 18, 21, 30))]
        self.assertEqual(delivery_time(p, gr, busy=late), "11:45")  # never into quiet hours
        plan = self.day(self.agent(), date(2026, 11, 18))  # the fixture's calendar has the 11:30 meeting
        self.assertEqual(plan.delivery_time, "12:45")
        self.assertEqual(self.day(self.agent(), date(2026, 11, 19)).delivery_time, "11:45")

    def test_personal_memory_is_written_to_its_folder(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as d:
            a = ReasoningAgent(memory=PersonalMemory(d), config=AgentConfig(reasoner="rules",
                                                                           allow_unverified_tips=True))
            plan = self.day(a, date(2026, 10, 29))
            a.answer(plan, "yes", plan.tip_ids[0])
            pc = json.loads((Path(d) / f"{USER}.json").read_text())
            self.assertEqual(pc["user_id"], USER)
            self.assertEqual(pc["cycle_state"]["date"], "2026-10-29")
            again = PersonalMemory(d)
            self.assertEqual(again.answers(USER)[-1].rule_id, "know_04")
            self.assertEqual(again.nudge_log(USER)[-1]["answer"], "yes")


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
        a = ReasoningAgent(memory=PersonalMemory.in_memory(),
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


if __name__ == "__main__":
    unittest.main()
