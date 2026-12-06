import re
import unittest

from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.observations import _fields, render, slots

from .helpers import checkin, phase, signals

K = default_knowledge()


class TestObservations(unittest.TestCase):
    def test_every_nudge_rule_has_ask_and_variants(self):
        for rid, r in K.nudge_rules().items():
            self.assertTrue(r["nudge"]["ask"].endswith("(Yes / No)"), rid)
            self.assertTrue(r["nudge"]["observation_variants"], rid)

    def test_templates_use_known_slots_and_no_forbidden_words(self):
        known = {"sleep_less", "sleep_hours", "short_nights", "period_in", "period_day", "steps_yesterday",
                 "steps_typical", "quiet_yesterday", "steps_week", "stress", "low_mood", "stress_week", "weather"}
        banned = re.compile(r"luteal|follicular|ovulat|bought|purchase|order(ed)?\b|coffee|cookie|because|calorie",
                            re.I)
        for rid, r in K.nudge_rules().items():
            for v in r["nudge"]["observation_variants"]:
                self.assertTrue(_fields(v) <= known, (rid, v))
                if rid != "know_20":  # know_20's question is about takeout by design
                    self.assertIsNone(banned.search(v), (rid, v))

    def test_render_fills_rounded_numbers(self):
        s = signals(sleep_last_night_min=355, sleep_delta_min=-62)
        text, i = render(K.rules["know_09"], slots(s, K.policy["observation_phrases"]))
        self.assertEqual(text, "You slept about 1 hour less than usual last night. Feeling hungrier than usual today? "
                               "(Yes / No)")
        self.assertEqual(i, 0)

    def test_repeat_is_worded_differently(self):
        s = signals(sleep_last_night_min=355, sleep_delta_min=-62, below_typical_nights_7d=3)
        sv = slots(s, K.policy["observation_phrases"])
        seen, texts = [], set()
        for _ in range(3):
            text, i = render(K.rules["know_14"], sv, seen)
            seen.append(i)
            texts.add(text)
        self.assertEqual(len(texts), 3)
        self.assertEqual(render(K.rules["know_14"], sv, seen)[1], seen[0])  # then cycles back to the oldest

    def test_variant_skipped_when_slot_missing(self):
        s = signals(sleep_last_night_min=400, sleep_delta_min=-40)  # only 1 short night: no {short_nights}
        _, i = render(K.rules["know_14"], slots(s, K.policy["observation_phrases"]), [0, 1])
        self.assertIn(i, (0, 1))

    def test_falls_back_to_plain_question(self):
        text, i = render(K.rules["know_01"], {})
        self.assertEqual(text, K.question("know_01"))
        self.assertIsNone(i)

    def test_period_wording_only_when_reliable(self):
        self.assertIn("period_in", slots(signals(phase=phase("late_luteal", days_to_next=3)), K.policy["observation_phrases"]))
        self.assertNotIn("period_in", slots(signals(phase=phase("late_luteal", reliable=False, days_to_next=3)), K.policy["observation_phrases"]))

    def test_low_mood_slot(self):
        s = signals(recent_low_mood=True, checkins_by_day={c.day: c for c in [checkin(1, mood=2)]})
        self.assertEqual(slots(s, K.policy["observation_phrases"])["low_mood"], "2")


if __name__ == "__main__":
    unittest.main()
