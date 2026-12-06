"""Food tips name only her own restaurant and items she has ordered there."""

import unittest
from datetime import datetime, timedelta

from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.streams import GmailReceipts, Purchase
from reasoning_agent.takeout import fill_context, takeout_slots

from .helpers import DAY


def order(days_ago, merchant, *items):
    d = DAY - timedelta(days=days_ago)
    return Purchase(d, merchant, 15.0, "takeout", datetime(d.year, d.month, d.day, 19), "gmail", items)


BURGERS = [order(i, "Patty Shack", "double cheeseburger", "large fries", "large cola") for i in (2, 5, 9)] + [
    order(12, "Patty Shack", "double cheeseburger", "side salad", "cola"),
    order(20, "Noodle Corner", "pad thai"),
]


def know_28_tips():
    return [t for t in default_knowledge().tips if t["rule_id"] == "know_28"]


class TestTakeout(unittest.TestCase):
    def test_slots_come_from_her_orders(self):
        s = takeout_slots(BURGERS, DAY)
        self.assertEqual(s["restaurant"], "Patty Shack")
        self.assertEqual(s["usual_item"], "double cheeseburger")
        self.assertEqual(s["lighter_item"], "side salad")
        self.assertEqual(s["sweet_drink"], "cola")
        self.assertEqual(s["large_item"], "fries")

    def test_never_names_food_she_did_not_order(self):
        texts = [t["text"] for t in fill_context(know_28_tips(), takeout_slots(BURGERS, DAY))]
        joined = " ".join(texts).lower()
        self.assertIn("side salad", joined)
        for word in ("chicken", "broccoli", "pad thai", "{"):
            self.assertNotIn(word, joined)

    def test_tip_dropped_when_slot_missing(self):
        no_side = [order(i, "Patty Shack", "double cheeseburger", "large fries") for i in (2, 5)]
        ids = {t["tip_id"] for t in fill_context(know_28_tips(), takeout_slots(no_side, DAY))}
        self.assertNotIn("tip_67", ids)  # no lighter item she has ordered there
        self.assertNotIn("tip_69", ids)  # no sweet drink
        self.assertIn("tip_70", ids)
        ids = {t["tip_id"] for t in fill_context(know_28_tips(), {})}
        self.assertEqual(ids, {"tip_63", "tip_64", "tip_65", "tip_66"})

    def test_drinks_are_never_her_usual_item(self):
        g = GmailReceipts([{"received_at": (DAY - timedelta(days=1)).isoformat() + "T19:00:00-05:00",
                            "merchant": "Taco Town", "kind": "takeout",
                            "items": ["margarita", "2 tacos", "chips and salsa"], "total_usd": 30}])
        p = g.fetch(DAY - timedelta(days=3), DAY)
        self.assertEqual(p[0].category, "takeout")
        self.assertEqual(takeout_slots(p, DAY)["usual_item"], "2 tacos")

    def test_all_food_tips_are_adapted(self):
        for t in know_28_tips():
            self.assertEqual(t["evidence_basis"], "adapted_literature")
            self.assertTrue(t["adapted_from"])
        bases = {t["evidence_basis"] for t in default_knowledge().tips}
        self.assertEqual(bases, {"direct_literature", "adapted_literature"})


if __name__ == "__main__":
    unittest.main()
