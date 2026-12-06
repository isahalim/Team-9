import unittest
from datetime import timedelta

from tools import personal_context as PC

from reasoning_agent import guardrails as GR
from reasoning_agent.agent import DayPlan, ReasoningAgent
from reasoning_agent.config import AgentConfig
from reasoning_agent.memory import PersonalMemory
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

    def test_low_mood_streak_is_gr_safety_gate(self):
        # Mood 1/5 three days in a row is GR's safety_gate (Guardrail_Memory), read from her PC.
        mem = PersonalMemory.in_memory()
        pc = mem.pc("u1", DAY, profile())
        for d in (2, 1, 0):
            PC.add_checkin(pc, DAY - timedelta(days=d), mood=1, stress=4)
        g = GR.safety_gate(pc, DAY, mem.safety_log("u1"), GR.gr())
        self.assertTrue(g["stop"] and g["show_resources"])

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
        mem = PersonalMemory.in_memory()
        mem.pc("u1", DAY, profile())
        mem.record_answer("u1", DAY - timedelta(days=30), "know_01", "yes")
        self.assertTrue(t_know_01(ctx(s, memory=mem)))

    def test_confirmed_override_drops_rule_after_matching(self):
        # The literature rule still matches; her confirmed PC override drops it before Claude sees it.
        s = signals(sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        mem = PersonalMemory.in_memory()
        pc = mem.pc("u1", DAY, profile())
        PC.update_cycle_state(pc, DAY, [DAY - timedelta(days=d) for d in (92, 64, 36, 8)], GR.gr())
        pc["pattern_overrides"].append({"id": "OVR-1", "lit_id": "know_09", "phase": pc["cycle_state"]["current_phase"],
                                        "status": "confirmed", "level": "not_related", "user_stance": "not_stress"})
        c = ctx(s, memory=mem)
        r = match_rules(c)
        self.assertIn("know_09", ids(r))
        agent = ReasoningAgent(memory=mem, config=AgentConfig(reasoner="rules", allow_unverified_tips=True))
        plan = DayPlan(DAY, "u1", None, delivery_time="12:00")
        kept = agent._personal_and_gr_filter(plan, pc, c, r.candidates, mem.safety_log("u1"))
        self.assertNotIn("know_09", [k.rule_id for k in kept])
        self.assertIn("personal memory", plan.blocked["know_09"])

    def test_memory_cannot_override_safety(self):
        mem = PersonalMemory.in_memory()
        mem.pc("u1", DAY, profile())
        for d in (3, 9, 15):
            mem.record_answer("u1", DAY - timedelta(days=d), "know_04", "no")
        s = signals(phase=phase("menses", cycle_day=0), bleeding_today=True, severe_pain_today=True)
        self.assertIsNotNone(match_rules(ctx(s, memory=mem)).safety)

    def test_a_no_to_a_symptom_rule_is_not_a_mute(self):
        # GR: a No to a non-stress pattern means "not today", kept only as a dated answer.
        mem = PersonalMemory.in_memory()
        mem.pc("u1", DAY, profile())
        for d in (6, 12):
            self.assertEqual(mem.record_answer("u1", DAY - timedelta(days=d), "know_09", "no"), "pc_answer")
        s = signals(sleep_short=True, sleep_last_night_min=300, sleep_delta_min=-120)
        self.assertIn("know_09", ids(match_rules(ctx(s, memory=mem))))

    def test_takeout_question_needs_baseline(self):
        s = signals(food_orders_7d=5, food_orders_weekly_median_4w=None)
        self.assertIsNone(t_know_20(ctx(s)))
        s = signals(food_orders_7d=5, food_orders_weekly_median_4w=2)
        self.assertTrue(t_know_20(ctx(s)))

    def test_confirmed_stress_week_unlocks_know_10(self):
        s = signals(sleep_below_typical=True, sleep_delta_min=-45)
        self.assertNotIn("know_10", ids(match_rules(ctx(s))))
        mem = PersonalMemory.in_memory()
        mem.pc("u1", DAY, profile())
        mem.record_answer("u1", DAY - timedelta(days=2), "know_20", "yes")  # PC food_pattern.know_20_yes_dates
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
