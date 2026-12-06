"""Two-stage food pattern (know_20 -> know_28). The stage lives in her PC file
(Personal_Memory, tools/personal_context.py): one full cycle, then two yes answers to
know_20 at least a week apart."""

import unittest

from tools import personal_context as PC
from datetime import timedelta

from reasoning_agent.agent import ReasoningAgent
from reasoning_agent.config import AgentConfig
from reasoning_agent import guardrails as GR
from reasoning_agent.guardrails import scan_text
from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.memory import PersonalMemory
from reasoning_agent.rules import food_stress_unlocked, match_rules

from .helpers import DAY, ctx, profile, signals

TWO_CYCLES = [DAY - timedelta(days=60), DAY - timedelta(days=32), DAY - timedelta(days=4)]


def ids(r):
    return [c.rule_id for c in r.candidates]


def busy_week(**kw):
    s = signals(food_orders_7d=6, food_orders_weekly_median_4w=2, **kw)
    s.data_days = kw.pop("data_days", 70)
    return s


def confirmed(times=2, gap=14, periods=TWO_CYCLES):
    """Her PC after `times` yes answers to know_20, `gap` days apart, with her logged periods."""
    m = PersonalMemory.in_memory()
    pc = m.pc("u1", DAY, profile())
    for i in reversed(range(times)):
        d = DAY - timedelta(days=4 + i * gap)
        PC.update_cycle_state(pc, d, [p for p in periods if p <= d], GR.gr())
        m.record_answer("u1", d, "know_20", "yes")
    PC.update_cycle_state(pc, DAY, periods, GR.gr())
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
        one_start = [DAY - timedelta(days=20)]
        self.assertFalse(food_stress_unlocked(ctx(busy_week(), memory=confirmed(gap=7, periods=one_start))))
        two_starts = [DAY - timedelta(days=50), DAY - timedelta(days=20)]
        self.assertTrue(food_stress_unlocked(ctx(busy_week(), memory=confirmed(gap=7, periods=two_starts))))

    def test_eating_disorder_flag_still_blocks(self):
        c = ctx(busy_week(), profile(flags=["eating_disorder_flag"]), confirmed(), TWO_CYCLES)
        self.assertNotIn("know_28", ids(match_rules(c)))

    def test_know_28_reasoning_may_mention_orders_but_text_never_names_them(self):
        # know_28 is the one rule whose own reasoning is about orders; mood rules may not use them.
        self.assertEqual(scan_text("She spent $80 on takeout this busy week.", "know_28"), [])
        self.assertTrue(scan_text("Takeout orders suggest she is stressed.", "know_10"))
        never = default_knowledge().rules["know_20"]["stages"]["never_softened"]
        self.assertIn("Amounts, merchants or what she ordered in any user-facing text", never)
        self.assertIn("P5", {p["id"] for p in GR.gr()["protected_patterns"]["patterns"]})  # alcohol: GR only

    def test_second_yes_moves_her_pc_to_stage_2(self):
        mem = PersonalMemory.in_memory()
        pc = mem.pc("u1", DAY, profile())
        PC.update_cycle_state(pc, DAY, TWO_CYCLES, GR.gr())
        a = ReasoningAgent(memory=mem, config=AgentConfig(reasoner="rules", allow_unverified_tips=True))
        from reasoning_agent.agent import DayPlan
        for d in (DAY - timedelta(days=12), DAY - timedelta(days=2)):
            res = a.answer(DayPlan(d, "u1", "nudge", rule_id="know_20", question="q"), "yes")
            self.assertEqual(res.shown, [])  # know_20 shows no tips
        self.assertEqual(mem.food_stage("u1"), 2)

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
