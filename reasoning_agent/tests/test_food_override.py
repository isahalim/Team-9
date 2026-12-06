"""Two-stage food / spending guardrail (know_20 -> know_28). Alcohol is never softened."""

import unittest
from datetime import timedelta

from reasoning_agent.agent import ReasoningAgent
from reasoning_agent.config import AgentConfig
from reasoning_agent.guardrails import scan_text
from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.memory import Answer, InMemoryPersonalMemory
from reasoning_agent.rules import food_stress_unlocked, match_rules

from .helpers import DAY, ctx, profile, signals

TWO_CYCLES = [DAY - timedelta(days=60), DAY - timedelta(days=32), DAY - timedelta(days=4)]


def ids(r):
    return [c.rule_id for c in r.candidates]


def busy_week(**kw):
    s = signals(food_orders_7d=6, food_orders_weekly_median_4w=2, **kw)
    s.data_days = kw.pop("data_days", 70)
    return s


def confirmed(times=2, gap=14):
    m = InMemoryPersonalMemory()
    for i in range(times):
        m.record_answer("u1", Answer(DAY - timedelta(days=20 + i * gap), "know_20", "yes"))
    return m


class TestFoodOverride(unittest.TestCase):
    def test_stage_1_only_asks(self):
        r = match_rules(ctx(busy_week(), periods=TWO_CYCLES))
        self.assertIn("know_20", ids(r))
        self.assertNotIn("know_28", ids(r))

    def test_stage_2_needs_her_confirmation_twice(self):
        c = ctx(busy_week(), memory=confirmed(times=1), periods=TWO_CYCLES)
        self.assertFalse(food_stress_unlocked(c))
        c = ctx(busy_week(), memory=confirmed(times=2), periods=TWO_CYCLES)
        self.assertTrue(food_stress_unlocked(c))
        r = match_rules(c)
        self.assertIn("know_28", ids(r))
        self.assertNotIn("know_20", ids(r))  # the question is no longer asked

    def test_same_week_yes_counts_once(self):
        c = ctx(busy_week(), memory=confirmed(times=2, gap=2), periods=TWO_CYCLES)
        self.assertFalse(food_stress_unlocked(c))

    def test_stage_2_needs_one_full_cycle(self):
        one_cycle = [DAY - timedelta(days=30), DAY - timedelta(days=2)]
        s = busy_week()
        s.data_days = 32
        self.assertTrue(food_stress_unlocked(ctx(s, memory=confirmed(times=2, gap=7), periods=one_cycle)))
        self.assertFalse(food_stress_unlocked(ctx(s, memory=confirmed(), periods=one_cycle[:1])))

    def test_no_period_log_falls_back_to_days(self):
        s = busy_week()
        s.data_days = 30
        self.assertFalse(food_stress_unlocked(ctx(s, memory=confirmed(), periods=[])))
        s.data_days = 35
        self.assertTrue(food_stress_unlocked(ctx(s, memory=confirmed(), periods=[])))

    def test_eating_disorder_flag_still_blocks(self):
        c = ctx(busy_week(), profile(flags=["eating_disorder_flag"]), confirmed(), TWO_CYCLES)
        self.assertNotIn("know_28", ids(match_rules(c)))

    def test_shopping_guardrails_removed(self):
        self.assertEqual(scan_text("She spent $80 on takeout this busy week.", "know_28"), [])
        k = default_knowledge()
        never = k.rules["know_20"]["stages"]["never_softened"]
        self.assertFalse(any("Alcohol" in x or "Amounts" in x for x in never))
        self.assertIn("Eating-disorder or binge inference (know_21)", never)

    def test_second_yes_writes_pattern_to_memory(self):
        a = ReasoningAgent(memory=InMemoryPersonalMemory(), config=AgentConfig(reasoner="rules", allow_unverified_tips=True))
        from reasoning_agent.agent import DayPlan
        for d in (DAY - timedelta(days=30), DAY - timedelta(days=10)):
            plan = DayPlan(d, "u1", "nudge", rule_id="know_20", question="q")
            a.answer(plan, "yes")
        kinds = {p.kind for p in a.memory.confirmed_patterns("u1", DAY)}
        self.assertIn("confirmed_food_stress_pattern", kinds)

    def test_know_28_tips_respect_food_opt_out(self):
        from tools.tip_filter import filter_tips
        k = default_knowledge()
        all_ids = [t["tip_id"] for t in filter_tips(k.tips, "know_28", {}, {}, demo=True, today=DAY)]
        self.assertEqual(sorted(all_ids), [f"tip_{i}" for i in range(63, 73)])
        opt_out = [t["tip_id"] for t in filter_tips(k.tips, "know_28", {"flags": ["food_opt_out"]}, {}, demo=True,
                                                     today=DAY)]
        self.assertEqual(sorted(opt_out), ["tip_65", "tip_66"])


if __name__ == "__main__":
    unittest.main()
