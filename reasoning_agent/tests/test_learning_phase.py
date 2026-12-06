"""Learning phase 1 (first cycle: knowledge leads) vs phase 2 (after it: personal memory leads)."""

import unittest
from datetime import timedelta

from reasoning_agent.reasoner import SYSTEM_PROMPT
from reasoning_agent.rules import RuleMatch, learning_phase

from .helpers import DAY, ctx, signals


def with_days(n):
    s = signals()
    s.data_days = n
    return s


class TestLearningPhase(unittest.TestCase):
    def test_phase_from_cycles_logged_in_the_app(self):
        one_start = [DAY - timedelta(days=10)]
        two_starts = [DAY - timedelta(days=38), DAY - timedelta(days=10)]
        self.assertEqual(learning_phase(ctx(with_days(40), periods=one_start)), 1)
        self.assertEqual(learning_phase(ctx(with_days(40), periods=two_starts)), 2)

    def test_imported_history_does_not_count(self):
        imported = [DAY - timedelta(days=90), DAY - timedelta(days=60), DAY - timedelta(days=5)]
        self.assertEqual(learning_phase(ctx(with_days(20), periods=imported)), 1)

    def test_no_period_log_uses_days(self):
        self.assertEqual(learning_phase(ctx(with_days(30), periods=[])), 1)
        self.assertEqual(learning_phase(ctx(with_days(35), periods=[])), 2)

    def test_phase_2_ranks_her_history_over_literature(self):
        lit = RuleMatch("know_a", "High", ["x"], yes_rate=0.1)  # literature strong, she keeps saying no
        mine = RuleMatch("know_b", "Medium", ["x"], yes_rate=0.9)  # weaker evidence, she says yes
        self.assertEqual(sorted([mine, lit], key=RuleMatch.rank_key)[0].rule_id, "know_a")
        lit.personal_first = mine.personal_first = True
        self.assertEqual(sorted([lit, mine], key=RuleMatch.rank_key)[0].rule_id, "know_b")

    def test_prompt_explains_both_phases(self):
        self.assertIn("Phase 1", SYSTEM_PROMPT)
        self.assertIn("personal memory wins", SYSTEM_PROMPT)


if __name__ == "__main__":
    unittest.main()
