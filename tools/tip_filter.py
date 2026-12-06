"""Filter the tip library before the reasoning agent sees it.

After a user answers "yes" to a nudge, code (not the agent) narrows that rule's
tips in Literature_Memory/tips.json down to the safe, suitable candidates. The
agent may only pick from what this module returns, and it uses each tip's
when_to_use text to choose the 2 to show.

Filter rules, in order:
  1. Only tips for the rule that fired (rule_id). For know_10 (stress), only one
     tip_set: 'movement' when today's steps are below her baseline, or when she
     has an eating-disorder flag or food opt-out; otherwise 'food'.
  2. Outdoor tips when it is dark, unsafe or bad weather: use the tip's
     alternative if it has one, otherwise drop the tip.
  3. Drop a tip if any of its avoid_if flags is true for the user today.
  4. Drop a tip if it contains one of her allergens or avoided foods, or if her
     diet is not in its dietary_fit (['all'] means no food is involved).
  5. Drop a tip that needs more minutes than she has, when that is known.
  6. Drop tips with expert_verified = 'n' in production; demo mode keeps them.
  7. Drop tips shown in the last 7 days.
  7b. Drop tips she has retired (Personal_Memory PC: skipped 3 times or 2
      thumbs-down; tools/personal_context.retired_tip_ids gives the list).
  8. Tier C tips are kept only when no A or B tip is left.
Candidates are sorted by tier (A, B, C), then tips she chose before, then
tip_id. If nothing is left, show no tip after the yes.

Standard library only (Python 3.8+).
"""

import json
from datetime import date, timedelta

# Every flag a tip may list in safety_tags.avoid_if. A flag is "true" for the
# user if it is in her profile flags (long-term, e.g. pregnancy) or in today's
# context flags (e.g. pain_checkin, bad_weather).
AVOID_IF_FLAGS = frozenset({
    "activity_opt_out",
    "bad_weather",
    "diabetes_neuropathy",
    "eating_disorder_flag",
    "fall_risk",
    "fluid_restriction",
    "food_opt_out",
    "heart_or_lung_condition",
    "illness_checkin",
    "injury",
    "low_mobility",
    "new_parent_night_feeds",
    "pain_checkin",
    "panic_or_breathing_condition",
    "pregnancy",
    "reduced_skin_sensation",
    "repeated_poor_sleep",
    "screen_time_limit_goal",
    "severe_pain_checkin",
    "shift_worker",
    "skin_damage_at_site",
    "sole_childcare_now",
    "tracking_opt_out",
    "unsafe_or_dark_outside",
})

# Flags that block outdoor tips; for these an alternative can stand in.
OUTDOOR_BLOCK_FLAGS = frozenset({"bad_weather", "unsafe_or_dark_outside"})
NO_FOOD_FLAGS = frozenset({"eating_disorder_flag", "food_opt_out"})
TIER_ORDER = {"A": 0, "B": 1, "C": 2}
REPEAT_WINDOW_DAYS = 7
STRESS_RULE = "know_10"


def load_tips(path):
    """Load tips.json, check every avoid_if flag, and return the list of tips."""
    with open(path, encoding="utf-8") as f:
        tips = json.load(f)["tips"]
    validate_tips(tips)
    return tips


def validate_tips(tips):
    """Raise ValueError if a tip lists an avoid_if flag that is not in AVOID_IF_FLAGS."""
    for t in tips:
        unknown = set(t["safety_tags"]["avoid_if"]) - AVOID_IF_FLAGS
        if unknown:
            raise ValueError(f"{t['tip_id']}: unknown avoid_if flags {sorted(unknown)}")


def _check_flags(flags, where):
    unknown = set(flags) - AVOID_IF_FLAGS
    if unknown:
        raise ValueError(f"unknown flags in {where}: {sorted(unknown)}")
    return set(flags)


def stress_tip_set(active_flags, steps_below_baseline):
    """Which know_10 tip_set to use today: 'movement' or 'food'."""
    if active_flags & NO_FOOD_FLAGS or steps_below_baseline:
        return "movement"
    return "food"


def filter_tips(tips, rule_id, user_profile=None, context=None, history=None, demo=False, today=None):
    """Return the candidate tips for one rule, safest and best-evidenced first.

    tips          list of tips from tips.json (see load_tips)
    rule_id       the rule that fired, e.g. "know_03"
    user_profile  dict, all keys optional:
                    flags          long-term avoid_if flags, e.g. ["pregnancy"]
                    allergies      e.g. ["dairy"]
                    avoided_foods  e.g. ["coffee"]
                    diet           e.g. "vegan" (None = no special diet)
                    chosen_before  tip_ids she picked before
                    retired        tip_ids retired in her personal context
    context       dict for today, all keys optional:
                    flags                 today's avoid_if flags, e.g. ["pain_checkin", "bad_weather"]
                    available_minutes     None when unknown
                    steps_below_baseline  bool, used for know_10
    history       list of {"tip_id": ..., "shown_on": date or "YYYY-MM-DD"}
    demo          True keeps tips not yet expert-verified
    today         date, defaults to date.today()

    Each returned tip is a copy with "use_alternative": True when its outdoor
    action is blocked and safety_tags.alternative should be shown instead.
    """
    profile = user_profile or {}
    ctx = context or {}
    today = today or date.today()
    active = (_check_flags(profile.get("flags", []), "user_profile")
              | _check_flags(ctx.get("flags", []), "context"))
    no_eat = {x.lower() for x in profile.get("allergies", []) + profile.get("avoided_foods", [])}
    diet = profile.get("diet")
    minutes = ctx.get("available_minutes")
    chosen_before = set(profile.get("chosen_before", []))
    retired = set(profile.get("retired", []))

    recent = set()
    for h in history or []:
        shown = h["shown_on"]
        if isinstance(shown, str):
            shown = date.fromisoformat(shown)
        if today - shown < timedelta(days=REPEAT_WINDOW_DAYS):
            recent.add(h["tip_id"])

    rule_tips = [t for t in tips if t["rule_id"] == rule_id]
    if rule_id == STRESS_RULE:
        wanted = stress_tip_set(active, ctx.get("steps_below_baseline", False))
        rule_tips = [t for t in rule_tips if t["tip_set"] == wanted]

    out = []
    for t in rule_tips:
        s = t["safety_tags"]
        avoid = set(s["avoid_if"])
        use_alt = False
        if s["requires"]["outdoors"] and active & OUTDOOR_BLOCK_FLAGS:
            if not s.get("alternative"):
                continue
            use_alt = True
            avoid -= OUTDOOR_BLOCK_FLAGS
        if avoid & active:
            continue
        if {x.lower() for x in s["contains"]} & no_eat:
            continue
        if diet and s["dietary_fit"] != ["all"] and diet not in s["dietary_fit"]:
            continue
        if minutes is not None and s["requires"]["time_minutes"] > minutes:
            continue
        if t["expert_verified"] != "y" and not demo:
            continue
        if t["tip_id"] in recent or t["tip_id"] in retired:
            continue
        out.append(dict(t, use_alternative=use_alt))

    if any(t["evidence_tier"] in ("A", "B") for t in out):
        out = [t for t in out if t["evidence_tier"] != "C"]
    out.sort(key=lambda t: (TIER_ORDER.get(t["evidence_tier"], 9), t["tip_id"] not in chosen_before, t["tip_id"]))
    return out


if __name__ == "__main__":
    import os
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    path = os.path.join(repo_root, "Literature_Memory", "tips.json")
    lib = load_tips(path)
    demo_ctx = {"flags": ["bad_weather"], "steps_below_baseline": True, "available_minutes": 15}
    for t in filter_tips(lib, "know_10", {"diet": "vegetarian"}, demo_ctx, demo=True):
        line = t["safety_tags"]["alternative"] if t["use_alternative"] else t["text"]
        print(t["tip_id"], t["evidence_tier"], t["tip_set"], "-", line)
