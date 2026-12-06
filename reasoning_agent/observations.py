"""Nudge wording: a short observation of her own data, then the fixed yes/no ask.

All wording lives in reasoning_knowledge.json: the templates in each rule's
nudge.observation_variants and nudge.ask, and the filler words in
global_policy.observation_phrases. Code only picks numbers from today's signals; the model
never writes user-facing text. A slot only exists when its signal is real
today, so a variant whose slots can't all be filled is skipped. Variants rotate
per user and rule (least recently used first), so a repeated nudge is worded
differently. If nothing can be filled, the plain `question` is used.

Wording rules (enforced by the templates and by what slots exist): rounded
numbers, no phase jargon, no causal links.
"""

from __future__ import annotations

import string


def _duration(minutes, w):
    """15-min steps under an hour, then half hours: '45 min', 'about 1 hour', 'about 1.5 hours'."""
    m = abs(minutes)
    if m < 52.5:
        return w["minutes"].format(n=int(round(m / 15) * 15))
    h = round(m / 30) / 2
    return w["one_hour"] if h == 1 else w["hours"].format(n=f"{h:g}")


def _steps(n):
    return f"{int(round(n, -2)):,}"


def slots(s, phrases, memory=None, user_id=None) -> dict:
    """Slots that are true today. Missing key = that variant can't be used.

    phrases: global_policy.observation_phrases from reasoning_knowledge.json.
    """
    w = phrases
    out = {}
    if s.sleep_delta_min is not None and s.sleep_delta_min <= -15:
        out["sleep_less"] = _duration(s.sleep_delta_min, w)
    if s.sleep_last_night_min and s.sleep_last_night_min >= 60:
        h = round(s.sleep_last_night_min / 30) / 2  # nearest half hour
        out["sleep_hours"] = w["sleep_hours"].format(n=f"{h:g}")
    if s.below_typical_nights_7d >= 2:
        out["short_nights"] = str(s.below_typical_nights_7d)
    p = s.phase
    if p.reliable and p.days_to_next is not None and p.days_to_next > 0:
        out["period_in"] = w["period_in_one_day"] if p.days_to_next == 1 else w["period_in_days"].format(n=p.days_to_next)
    if s.bleeding_today and p.cycle_day is not None:
        out["period_day"] = str(p.cycle_day + 1)
    if s.steps_below_baseline and s.steps_yesterday is not None and s.steps_median:
        out["steps_yesterday"] = _steps(s.steps_yesterday)
        out["steps_typical"] = _steps(s.steps_median)
        out["quiet_yesterday"] = w["quiet_yesterday"]
    if s.steps_7d_mean is not None:
        out["steps_week"] = f"{int(s.steps_7d_mean // 100 * 100):,}"  # round down: never reads as more
    ck = s.last_checkin
    if s.high_stress_recent and ck is not None and ck.stress:
        out["stress"] = str(ck.stress)
    if s.recent_low_mood:
        lows = [c.mood for c in s.checkins_by_day.values() if c.mood is not None and c.mood <= 2]
        if lows:
            out["low_mood"] = str(min(lows))
    if memory is not None and memory.stress_week(user_id, s.day):
        out["stress_week"] = w["stress_week"]
    if s.weather is not None and s.weather.overcast:
        c = s.weather.condition
        out["weather"] = (w["weather_rain"] if "Rain" in c or "Drizzle" in c
                          else w["weather_fog"] if "Fog" in c else w["weather_overcast"])
    return out


def _fields(template):
    return {f for _, f, _, _ in string.Formatter().parse(template) if f}


def render(rule, slot_values: dict, used_before=()):
    """(text, variant_index) for a nudge rule. variant_index is None for the plain question.

    used_before: variant indexes shown to her for this rule, oldest first.
    """
    n = rule["nudge"]
    variants = n.get("observation_variants") or []
    ok = [i for i, v in enumerate(variants) if _fields(v) <= slot_values.keys()]
    if not ok or not n.get("ask"):
        return n["question"], None
    last_seen = {i: k for k, i in enumerate(used_before)}  # later = more recent
    pick = min(ok, key=lambda i: (last_seen.get(i, -1), i))  # never used first, then least recent
    return f"{variants[pick].format(**slot_values)} {n['ask']}", pick
