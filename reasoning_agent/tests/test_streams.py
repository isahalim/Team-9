import unittest
from datetime import date

from reasoning_agent.simulator import persona_streams


class TestPersonaStreams(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.maya, cls.maya_src = persona_streams("maya")
        cls.denise, cls.denise_src = persona_streams("denise")

    def test_profiles(self):
        m, d = self.maya.profile, self.denise.profile
        self.assertFalse(m.hormonal_contraception)  # copper IUD
        self.assertFalse(m.perimenopause)
        self.assertTrue(d.perimenopause)
        self.assertEqual(d.allergies, [])  # penicillin is not a food allergen
        self.assertEqual(m.prior_cycle_lengths, [28, 29, 28, 30, 29, 28])

    def test_sleep_sources(self):
        s = self.maya.sleep.fetch(date(2026, 10, 6), date(2026, 10, 12))
        self.assertTrue(s and all(n.source == "watch_stages" and 180 < n.asleep_min < 720 for n in s))
        s = self.denise.sleep.fetch(date(2026, 10, 6), date(2026, 10, 12))
        self.assertTrue(s and all(n.source == "phone_in_bed" for n in s))

    def test_purchases_categorised(self):
        buys = self.maya.fetch_purchases(self.maya_src.start, self.maya_src.end)
        cats = {b.category for b in buys}
        self.assertIn("food_delivery", cats)
        self.assertIn("grocery", cats)
        self.assertTrue(all(self.maya_src.start <= b.day <= self.maya_src.end for b in buys))

    def test_period_flow(self):
        flows = self.maya.period_flow.fetch(self.maya_src.start, self.maya_src.end)
        self.assertEqual(sorted(f.day for f in flows if f.cycle_start), [date(2026, 10, 28), date(2026, 11, 25)])

    def test_no_future_leak(self):
        acts = self.maya.activity.fetch(date(2026, 10, 6), date(2026, 10, 10))
        self.assertTrue(all(a.day <= date(2026, 10, 10) for a in acts))


if __name__ == "__main__":
    unittest.main()
