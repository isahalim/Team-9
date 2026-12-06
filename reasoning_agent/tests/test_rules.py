import unittest
from datetime import timedelta

from reasoning_agent.memory import Answer, InMemoryPersonalMemory, Pattern
from reasoning_agent.streams import CheckIn
from reasoning_agent.rules import check_safety, match_rules, t_know_01, t_know_20

from .helpers import DAY, ctx, phase, profile, signals


def ids(result):
    return [c.rule_id for c in result.candidates]


class TestRules(unittest.TestCase):
    def test_low_activity_needs_second_signal(self):
        s = signals(steps_7d_mean=5000, steps_7d_days=7)
        self.assertNotIn("know_13", ids(match_rules(ctx(s))))
        s = signals(steps_7d_mean=5000, steps_7d_days=7, low_mood_this_week=True)
        self.assertIn("know_13", ids(match_rules(ctx(s))))

    def test_period_pain_day_one(self):
        s = signals(phase=phase("menses", cycle_day=0, days_to_next=28), bleeding_today=True)
        self.assertIn("know_04", ids(match_rules(ctx(s))))

    def test_severe_pain_goes_to_safety(self):
        s = signals(phase=phase("menses", cycle_day=0), bleeding_today=True, severe_pain_today=True)
        r = match_rules(ctx(s))
        self.assertEqual(r.safety.kind, "clinician")
        self.assertEqual(r.candidates, [])

    def test_crisis_stops_everything(self):
        s = signals(mood_one_streak=3, sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        r = match_rules(ctx(s))
        self.assertEqual(r.safety.kind, "crisis_support")
        self.assertEqual(r.candidates, [])

    def test_cravings_late_luteal(self):
        s = signals(phase=phase("late_luteal", days_to_next=4), recent_cravings=("salty",))
        self.assertTrue(t_know_01(ctx(s)))

    def test_cravings_need_reliable_phase(self):
        s = signals(phase=phase("late_luteal", reliable=False, days_to_next=4), recent_cravings=("salty",))
        r = match_rules(ctx(s))
        self.assertNotIn("know_01", ids(r))
        self.assertEqual(r.blocked["know_01"], "phase prediction not reliable")

    def test_food_opt_out_blocks_food_rules(self):
        s = signals(phase=phase("late_luteal", days_to_next=4), recent_cravings=("sweet",),
                    sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        r = match_rules(ctx(s, profile(opt_outs=["food"])))
        self.assertNotIn("know_01", ids(r))
        self.assertNotIn("know_09", ids(r))

    def test_purchase_only_craving_needs_history(self):
        s = signals(phase=phase("late_luteal", days_to_next=4), food_orders_3d=3, food_orders_follicular_per3d=0.5)
        self.assertIsNone(t_know_01(ctx(s)))
        mem = InMemoryPersonalMemory()
        mem.record_answer("u1", Answer(DAY - timedelta(days=30), "know_01", "yes"))
        self.assertTrue(t_know_01(ctx(s, memory=mem)))

    def test_memory_mute_overrides_domain_rule(self):
        s = signals(sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        self.assertIn("know_09", ids(match_rules(ctx(s))))
        mem = InMemoryPersonalMemory()
        mem.add_pattern("u1", Pattern("know_09", "mute", DAY - timedelta(days=1)))
        r = match_rules(ctx(s, memory=mem))
        self.assertNotIn("know_09", ids(r))
        self.assertEqual(r.blocked["know_09"], "muted in personal memory")

    def test_memory_cannot_override_safety(self):
        mem = InMemoryPersonalMemory()
        mem.add_pattern("u1", Pattern("know_04", "boost", DAY - timedelta(days=1)))
        s = signals(phase=phase("menses", cycle_day=0), bleeding_today=True, severe_pain_today=True)
        self.assertIsNotNone(match_rules(ctx(s, memory=mem)).safety)

    def test_two_nos_mute_a_rule(self):
        mem = InMemoryPersonalMemory()
        for d in (3, 9):
            mem.record_answer("u1", Answer(DAY - timedelta(days=d), "know_09", "no"))
        s = signals(sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        self.assertNotIn("know_09", ids(match_rules(ctx(s, memory=mem))))

    def test_takeout_question_needs_baseline(self):
        s = signals(food_orders_7d=5, food_orders_weekly_median_4w=None)
        self.assertIsNone(t_know_20(ctx(s)))
        s = signals(food_orders_7d=5, food_orders_weekly_median_4w=2)
        self.assertTrue(t_know_20(ctx(s)))

    def test_confirmed_stress_week_unlocks_know_10(self):
        s = signals(sleep_below_typical=True, sleep_delta_min=-45)
        self.assertNotIn("know_10", ids(match_rules(ctx(s))))
        mem = InMemoryPersonalMemory()
        mem.add_pattern("u1", Pattern("know_10", "confirmed_stress_week", DAY - timedelta(days=2),
                                      DAY + timedelta(days=4)))
        self.assertIn("know_10", ids(match_rules(ctx(s, memory=mem))))

    def test_no_step_nudge_after_bleeding_day(self):
        s = signals(steps_very_low=True, steps_day_before_below=True, steps_yesterday_ratio=0.3,
                    yesterday_was_bleeding=True)
        self.assertNotIn("know_12", ids(match_rules(ctx(s))))

    def test_premenstrual_mood_escalation(self):
        st1, st2 = DAY - timedelta(days=33), DAY - timedelta(days=5)
        cks = {}
        for st in (st1, st2):
            for d, mood in ((-3, 2), (-2, 3), (2, 4), (3, 4)):  # dip before, clears after
                day = st + timedelta(days=d)
                cks[day] = CheckIn(day, mood, 3)
        s = signals(phase=phase("menses", reliable=False, cycle_day=5), checkins_by_day=cks)
        r = match_rules(ctx(s, periods=[st1, st2]))
        self.assertEqual(r.candidates[0].rule_id, "know_06")  # escalation ranks first
        self.assertTrue(r.candidates[0].escalate)

    def test_ranking_high_before_medium(self):
        s = signals(sleep_short=True, sleep_below_typical=True, sleep_last_night_min=300, sleep_delta_min=-120,
                    recent_low_mood=True)
        r = ids(match_rules(ctx(s)))
        self.assertLess(r.index("know_09"), r.index("know_14"))

    def test_learning_baseline(self):
        s = signals(sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        s.data_days = 3
        r = match_rules(ctx(s))
        self.assertEqual(r.candidates, [])
        self.assertIn("*", r.blocked)


if __name__ == "__main__":
    unittest.main()
