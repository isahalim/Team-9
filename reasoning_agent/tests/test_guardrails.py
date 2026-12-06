import unittest

from reasoning_agent.guardrails import check_decision, scan_text
from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.reasoner import Decision
from reasoning_agent.rules import RuleMatch

from .helpers import profile

K = default_knowledge()


def tips_for(rule_id):
    return [t for t in K.tips if t["rule_id"] == rule_id]


class TestGuardrails(unittest.TestCase):
    def setUp(self):
        self.cands = {"know_04": RuleMatch("know_04", "High", ["bleeding day 1"])}
        self.filtered = {"know_04": tips_for("know_04")[:3]}
        self.ok_ids = [t["tip_id"] for t in self.filtered["know_04"]]

    def check(self, d, prof=None):
        return check_decision(d, self.cands, self.filtered, K, prof or profile())

    def test_valid_decision_passes(self):
        d = Decision(True, "know_04", K.question("know_04"), self.ok_ids[:2], "Bleeding day 1, cramps likely.")
        r = self.check(d)
        self.assertTrue(r.ok)
        self.assertEqual(r.decision.tip_ids, self.ok_ids[:2])

    def test_rule_not_matched_is_rejected(self):
        d = Decision(True, "know_09", K.question("know_09"), [], "x")
        self.assertFalse(self.check(d).ok)

    def test_unknown_rule_is_rejected(self):
        self.assertFalse(self.check(Decision(True, "know_99", "?", [], "x")).ok)

    def test_question_is_always_the_fixed_one(self):
        d = Decision(True, "know_04", "Are your cramps awful?", self.ok_ids[:2], "ok")
        r = self.check(d)
        self.assertTrue(r.ok)
        self.assertEqual(r.decision.question, K.question("know_04"))

    def test_foreign_and_unfiltered_tips_are_replaced(self):
        other = tips_for("know_09")[0]["tip_id"]
        unfiltered = [t["tip_id"] for t in tips_for("know_04") if t["tip_id"] not in self.ok_ids]
        d = Decision(True, "know_04", K.question("know_04"), [other] + unfiltered[:1], "ok")
        r = self.check(d)
        self.assertTrue(r.ok)
        self.assertEqual(len(r.decision.tip_ids), 2)
        self.assertTrue(set(r.decision.tip_ids) <= set(self.ok_ids))

    def test_diagnosis_in_trace_rejected(self):
        d = Decision(True, "know_04", K.question("know_04"), self.ok_ids[:2], "Looks like PMDD.")
        self.assertFalse(self.check(d).ok)

    def test_self_reported_diagnosis_allowed(self):
        self.assertEqual(scan_text("Her anxiety disorder is noted.", "know_04", ["anxiety disorder (self)"]), [])

    def test_calorie_talk_rejected(self):
        self.assertTrue(scan_text("Fewer calories would help.", "know_09"))

    def test_food_read_as_stress_rejected(self):
        self.assertTrue(scan_text("Three DoorDash food orders suggest stress.", "know_10"))
        self.assertTrue(scan_text("Alcohol purchases suggest she is low.", "know_12"))

    def test_causal_claim_rejected(self):
        self.assertTrue(scan_text("Her mood is caused by her cycle.", "know_04"))

    def test_premenstrual_assumption_rejected(self):
        self.assertTrue(scan_text("Low mood, likely premenstrual.", "know_14"))
        self.assertEqual(scan_text("Low mood, likely premenstrual.", "know_14", phase_pattern_known=True), [])

    def test_no_nudge_is_valid(self):
        r = self.check(Decision(False, "none", "", [], "Nothing strong today."))
        self.assertTrue(r.ok)
        self.assertFalse(r.decision.nudge)


if __name__ == "__main__":
    unittest.main()
