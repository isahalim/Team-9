"""know_29: frequent alcohol purchases -> one stress question; a Yes shows NIAAA cut-back tips and a support line."""

import unittest
from datetime import timedelta

from tools.tip_filter import filter_tips

from reasoning_agent import guardrails as GR
from reasoning_agent.agent import DayPlan, ReasoningAgent
from reasoning_agent.config import AgentConfig
from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.memory import PersonalMemory
from reasoning_agent.rules import match_rules, t_know_29

from .helpers import DAY, ctx, profile, signals

K = default_knowledge()


def ids(r):
    return [c.rule_id for c in r.candidates]


class TestDrinkingNudge(unittest.TestCase):
    def test_fires_on_three_days_in_a_week(self):
        self.assertIsNone(t_know_29(ctx(signals(alcohol_days_7d=2))))
        self.assertTrue(t_know_29(ctx(signals(alcohol_days_7d=3))))
        self.assertIn("know_29", ids(match_rules(ctx(signals(alcohol_days_7d=3)))))

    def test_not_when_usual_for_her(self):
        s = signals(alcohol_days_7d=3, alcohol_days_weekly_median_4w=2)
        self.assertIsNone(t_know_29(ctx(s)))
        s = signals(alcohol_days_7d=4, alcohol_days_weekly_median_4w=2)
        self.assertTrue(t_know_29(ctx(s)))

    def test_asked_at_most_every_14_days(self):
        mem = PersonalMemory.in_memory()
        mem.record_delivery("u1", DAY - timedelta(days=10), "know_29")
        self.assertIsNone(t_know_29(ctx(signals(alcohol_days_7d=5), memory=mem)))

    def test_wording_never_counts_or_names(self):
        n = K.rules["know_29"]["nudge"]
        for text in [n["question"]] + [f"{v} {n['ask']}" for v in n["observation_variants"]]:
            self.assertLess(len(text.split()), 25)
            self.assertNotRegex(text.lower(), r"\d|binge|a lot|liquor|wine|beer|\$")

    def test_tips_pass_the_guardrail_screen(self):
        tips = filter_tips(K.tips, "know_29", {}, {}, demo=True, today=DAY)
        self.assertEqual(sorted(t["tip_id"] for t in tips), [f"tip_{i}" for i in range(73, 79)])
        kept, dropped = GR.screen_tips(tips, GR.gr())
        self.assertEqual(dropped, [])  # N1 no longer blocks the word "drink"
        pregnant = filter_tips(K.tips, "know_29", {"flags": ["pregnancy"]}, {}, demo=True, today=DAY)
        self.assertEqual(sorted(t["tip_id"] for t in pregnant), ["tip_77", "tip_78"])

    def test_n1_still_blocks_drinking_to_cope(self):
        # N1 screens tips she writes herself (library tips are reviewed and screened by N4-N6)
        self.assertIn("N1", GR.G.screen_user_tip("Have a drink to relax after work.", GR.gr())["failed"])
        self.assertTrue(GR.G.screen_user_tip("Alternate each drink with water.", GR.gr())["ok"])

    def test_yes_shows_two_tips_and_support_line(self):
        mem = PersonalMemory.in_memory()
        mem.pc("u1", DAY, profile())
        a = ReasoningAgent(memory=mem, config=AgentConfig(reasoner="rules", allow_unverified_tips=True))
        tips = [K.tips_by_id["tip_73"], K.tips_by_id["tip_75"]]
        plan = DayPlan(DAY, "u1", "nudge", rule_id="know_29", question=K.question("know_29"),
                       tip_ids=["tip_73", "tip_75"], tips=tips)
        res = a.answer(plan, "yes", "tip_73")
        self.assertEqual(res.shown[:2], [tips[0]["text"], tips[1]["text"]])
        self.assertIn("1-800-662-4357", res.shown[2])
        self.assertEqual(res.logged["route"], "pc_answer")  # no tier of its own: her answers go to PC

    def test_no_is_a_stress_pattern_answer(self):
        self.assertEqual(GR.G.record_route("know_29", "no", GR.gr()), "pc_override")

    def test_mood_rules_still_cannot_reason_from_alcohol(self):
        self.assertTrue(GR.scan_text("Alcohol purchases suggest she is low.", "know_12"))
        self.assertEqual(GR.scan_text("Alcohol purchases on 4 of 7 days.", "know_29"), [])


if __name__ == "__main__":
    unittest.main()
