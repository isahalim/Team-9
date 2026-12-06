"""CycleTune personal context (PC): one per-user memory file, kept by rules.

Reads and writes the JSON form of the Personal Context template
(Personal_Memory/personal_context.template.json; rules in
Personal_Memory/PERSONAL_CONTEXT.md). No Claude call. Every write goes through
a function here, and every function asks the guardrails first
(tools/guardrail_check.py), because GR always outranks PC.

Daily flow (one user, one day):

    update_cycle_state(pc, today, periods)      phase from cycle_phase.get_phase
    add_checkin(pc, today, mood, stress)        1-5 scores, if she checked in
    guardrail_check.safety_gate(...)            can stop the day
    filter_rules(pc, fired, gr)                 drop rules PC has settled
    guardrail_check.nudge_allowed(...)          caps, quiet hours
    record_answer(pc, today, rule, answer, gr)  Yes / No / "I'm not sure" / none
    if Yes: tip_filter.filter_tips -> guardrail_check.screen_tips -> rank_tips
    record_tip_event(pc, today, tip, picked)    picked or skipped

End of cycle: build_reflection(pc, gr), then apply_reflection(...).

Writes stay tiny: a daily answer changes counts and status only. Levels and
ratings are written only at the reflection. "I'm not sure" writes nothing.

Standard library only (Python 3.8+).
"""

import copy
import json
import os
from datetime import date, timedelta

try:  # imported as tools.personal_context
    from .cycle_phase import get_phase
    from . import guardrail_check as G
except ImportError:  # run as a script from inside tools/
    from cycle_phase import get_phase
    import guardrail_check as G

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_PATH = os.path.join(_ROOT, "Personal_Memory", "personal_context.template.json")

# Starting defaults (PC "Update rules"); tune after pilot data.
START_WEIGHT = {"A": 0.6, "B": 0.5, "C": 0.4}
PICK_BONUS, SKIP_PENALTY = 0.1, 0.05
RATING_DELTA = {"up": 0.2, "neutral": 0.0, "down": -0.3}
RETIRE_AFTER_SKIPS, RETIRE_AFTER_DOWNS = 3, 2
RETIRE_CYCLES = (2, 4)          # first retirement, any later one
RETURN_WEIGHT = 0.3
CONFIRM_NO_IN_A_ROW, CONFIRM_MIN_CYCLES = 3, 2
DELETE_AFTER_YES = 2
REVIEW_CYCLES_OVERRIDE, REVIEW_CYCLES_USER_ITEM = 3, 6
REFLECTION_MAX_ITEMS = 5
LAST_ANSWERS_KEPT = 5
CHECKIN_DAYS_KEPT = 90          # about 3 cycles
PHASE_RULES = ("know_01", "know_02", "know_03")  # need a reliable predicted phase
DEFAULT_CYCLE_DAYS = 28


def _iso(d):
    return d.isoformat() if isinstance(d, date) else d


def _d(x):
    return date.fromisoformat(x) if isinstance(x, str) else x


# --------------------------------------------------------------------------
# Create, load, save, log
# --------------------------------------------------------------------------

def new_pc(user_id, created, gr, lit_version=None, tips_version=None, profile=None, preferences=None):
    """A blank PC for a new user, from the template. Onboarding answers go in profile/preferences."""
    with open(TEMPLATE_PATH, encoding="utf-8") as f:
        pc = json.load(f)
    pc.pop("_about", None)
    pc.pop("_entry_shapes", None)
    pc["user_id"] = user_id
    pc["created"] = _iso(created)
    pc["grounded_in"] = {"guardrail_doc_version": gr["version"], "lit_db_version": lit_version,
                         "tips_version": tips_version}
    for section, given in (("profile", profile), ("preferences", preferences)):
        for k, v in (given or {}).items():
            if k not in pc[section]:
                raise KeyError(f"unknown {section} field: {k}")
            pc[section][k] = v
        if given:
            pc[section]["last_confirmed"] = _iso(created)
    _apply_gr_caps(pc, gr)
    _log(pc, created, "profile", None, "PC created from onboarding", "onboarding", gr)
    return pc


def _apply_gr_caps(pc, gr):
    """Preferences may be stricter than GR, never looser."""
    p = pc["preferences"]
    p["nudges_per_day_max"] = min(p.get("nudges_per_day_max") or 1, 1)
    cap = gr["nudge_rules"]["R2"]["max_nudges_per_7_days"]
    p["nudges_per_week_max"] = min(p.get("nudges_per_week_max") or cap, cap)
    p["tip_count_per_suggestion"] = min(p.get("tip_count_per_suggestion") or 2, 2)


def load_pc(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save_pc(pc, path):
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps(pc, indent=2, ensure_ascii=False) + "\n")


def _log(pc, day, section, entry_id, change, trigger, gr):
    pc["change_log"].append({"date": _iso(day), "section": section, "entry_id": entry_id,
                             "change": change, "trigger": trigger, "gr_version": gr["version"]})
    pc["grounded_in"]["guardrail_doc_version"] = gr["version"]


def _next_id(entries, prefix):
    nums = [int(e["id"].split("-")[1]) for e in entries]
    return f"{prefix}-{(max(nums) + 1 if nums else 1):03d}"


def _cycle_len(pc):
    return pc["profile"].get("typical_cycle_length_days") or DEFAULT_CYCLE_DAYS


# --------------------------------------------------------------------------
# Cycle state (section 3): the only fields overwritten daily
# --------------------------------------------------------------------------

def update_cycle_state(pc, today, logged_periods, gr, signals=(), hormonal=None, phase_source="user_logged"):
    """Overwrite cycle_state for today from Team-9 cycle_phase.get_phase.

    logged_periods: start dates or (start, end) tuples, as cycle_phase takes them.
    Also moves expired overrides back to pending and lets retired tips return.
    """
    today = _d(today)
    if hormonal is None:
        hormonal = bool(pc["profile"].get("contraception_or_hormonal_treatment"))
    r = get_phase(today, logged_periods, hormonal_contraception=hormonal)
    cs = pc["cycle_state"]
    starts = sorted({(p[0] if isinstance(p, tuple) else p) for p in logged_periods})
    past = [s for s in starts if s <= today]
    cs.update({
        "date": _iso(today),
        "last_period_start": _iso(r.last_start),
        "current_cycle_day": r.cycle_day,
        "current_phase": r.phase,
        "phase_confidence": ("high" if r.menses_logged else "medium") if r.reliable else "low",
        "phase_source": phase_source if r.menses_logged else ("predicted" if r.reliable else None),
        "next_period_predicted": _iso(r.next_start),
        "cycle_number": len(past),
        "today_signals": list(signals),
    })
    cs["cycle_history"] = [{"cycle_number": i + 1, "start": _iso(s),
                            "length_days": (past[i + 1] - s).days if i + 1 < len(past) else None}
                           for i, s in enumerate(past)][-3:]
    _expire_reviews(pc, today, gr)
    _return_retired_tips(pc, today, gr)
    return r


def add_checkin(pc, today, mood=None, stress=None):
    """Keep the 1-5 mood and stress scores (read by GR-SAFETY and know_06)."""
    today = _d(today)
    scores = [s for s in pc["cycle_state"]["checkin_scores"] if s["date"] != _iso(today)]
    scores.append({"date": _iso(today), "mood": mood, "stress": stress})
    cutoff = today - timedelta(days=CHECKIN_DAYS_KEPT)
    pc["cycle_state"]["checkin_scores"] = [s for s in scores if _d(s["date"]) > cutoff]


# --------------------------------------------------------------------------
# Detection: which fired rules PC lets through (section 4 "Use")
# --------------------------------------------------------------------------

def _override(pc, lit_id, phase):
    for o in pc["pattern_overrides"]:
        if o["lit_id"] == lit_id and o["phase"] == phase and o["status"] != "expired":
            return o
    return None


def active_overrides(pc, phase=None):
    """Confirmed, usable overrides for a phase (default: today's)."""
    phase = phase or pc["cycle_state"]["current_phase"]
    return [o for o in pc["pattern_overrides"] if o["phase"] == phase and o["status"] == "confirmed"]


def filter_rules(pc, fired, gr, nudge_history=()):
    """Rules from `fired` that may still nudge today, best first. Returns (kept, dropped).

    - phase confidence low: drop the phase-only rules (know_01-03), like Team-9
    - food stage: know_28 only in stage 2; know_20 stops asking in stage 2
    - confirmed not_stress / not_related / actually_helps: skip in this phase
    - only_sometimes: at most once per cycle
    - pending override: kept, but moved to the back
    Tier 2+ patterns are never in PC, so PC can never drop them.
    """
    cs = pc["cycle_state"]
    phase, low = cs["current_phase"], cs["phase_confidence"] == "low"
    stage = pc["food_pattern"]["food_stage"]
    this_cycle = _d(cs["last_period_start"]) if cs.get("last_period_start") else None
    kept, back, dropped = [], [], []
    for rule in fired:
        if G.tier_of(rule, gr) >= 2:
            kept.append(rule)
            continue
        if low and rule in PHASE_RULES:
            dropped.append((rule, "phase not reliable"))
            continue
        if rule == "know_28" and stage < 2:
            dropped.append((rule, "food stage 1"))
            continue
        if rule == "know_20" and stage >= 2:
            dropped.append((rule, "food stage 2: know_28 asks instead"))
            continue
        o = None if low else _override(pc, rule, phase)
        if o and o["status"] == "confirmed":
            lvl = o["level"] or o["user_stance"]
            if lvl in ("not_stress", "not_related", "actually_helps"):
                dropped.append((rule, f"{o['id']} {lvl}"))
                continue
            if lvl == "only_sometimes" and this_cycle and any(
                    h.get("rule_id") == rule and _d(h["date"]) >= this_cycle for h in nudge_history):
                dropped.append((rule, f"{o['id']} only_sometimes, already asked this cycle"))
                continue
        (back if o and o["status"] == "pending" else kept).append(rule)
    return kept + back, dropped


# --------------------------------------------------------------------------
# Check-in answers (Update rules, daily)
# --------------------------------------------------------------------------

def record_answer(pc, today, rule_id, answer, gr, safety_log=None, label=""):
    """Write one nudge answer. answer: "yes", "no", "not_sure" or None (unanswered).

    Returns the GR route: nothing / safety_log / pc_override / pc_answer.
    """
    today = _d(today)
    cs = pc["cycle_state"]
    phase, cycle = cs["current_phase"], cs["cycle_number"]
    counters = pc["preferences"]["counters"]
    if answer is None:
        counters["nudge_fatigue"] += 1
        counters["ignored_in_a_row"] += 1
        return "nothing"
    counters["ignored_in_a_row"] = 0
    route = G.record_route(rule_id, answer, gr)
    if route == "nothing":
        return route
    if route == "safety_log":
        if safety_log is not None:
            G.log_referral_answer(safety_log, today, cycle, phase, answer, clinician_line_shown=False)
        return route

    item = {"date": _iso(today), "answer": answer, "phase": phase, "cycle": cycle}
    hist = pc["pattern_answers"].setdefault(rule_id, [])
    hist.append(item)
    del hist[:-LAST_ANSWERS_KEPT]

    if rule_id == "know_20" and answer == "yes":
        _food_stage(pc, today, gr)

    low = cs["phase_confidence"] == "low"
    o = _override(pc, rule_id, phase)
    if route == "pc_override" and not low:
        if o is None:
            o = {"id": _next_id(pc["pattern_overrides"], "OVR"), "lit_id": rule_id,
                 "pattern_label": label, "phase": phase, "user_stance": "not_stress", "level": None,
                 "no_count": 0, "yes_count": 0, "last_answers": [], "gr_protected": False,
                 "source": "user", "status": "pending", "created": _iso(today),
                 "last_confirmed": None, "review_by": None}
            pc["pattern_overrides"].append(o)
            _log(pc, today, "pattern_overrides", o["id"], f"new pending override for {rule_id} in {phase}", "check_in", gr)
        o["no_count"] += 1
        o["last_answers"] = (o["last_answers"] + [item])[-LAST_ANSWERS_KEPT:]
        if o["status"] == "pending" and _three_no_across_cycles(o):
            _confirm(pc, o, today, None, "check_in", gr)
        else:
            _log(pc, today, "pattern_overrides", o["id"], f"No ({o['no_count']})", "check_in", gr)
    elif answer == "yes" and o is not None:
        o["yes_count"] += 1
        o["last_answers"] = (o["last_answers"] + [item])[-LAST_ANSWERS_KEPT:]
        if o["status"] == "confirmed":
            o["status"] = "pending"
            _log(pc, today, "pattern_overrides", o["id"], "Yes: back to pending", "check_in", gr)
        elif o["status"] == "pending" and o["yes_count"] >= DELETE_AFTER_YES:
            pc["pattern_overrides"].remove(o)
            _log(pc, today, "pattern_overrides", o["id"], f"deleted after {DELETE_AFTER_YES} Yes: the literature fits her", "check_in", gr)
        else:
            _log(pc, today, "pattern_overrides", o["id"], f"Yes ({o['yes_count']})", "check_in", gr)
    return route


def _three_no_across_cycles(o):
    last = o["last_answers"][-CONFIRM_NO_IN_A_ROW:]
    return (len(last) == CONFIRM_NO_IN_A_ROW and all(a["answer"] == "no" for a in last)
            and len({a["cycle"] for a in last}) >= CONFIRM_MIN_CYCLES)


def _confirm(pc, o, today, level, trigger, gr):
    o["status"] = "confirmed"
    if level:
        o["level"] = level
    o["last_confirmed"] = _iso(today)
    o["review_by"] = _iso(_d(today) + timedelta(days=REVIEW_CYCLES_OVERRIDE * _cycle_len(pc)))
    _log(pc, today, "pattern_overrides", o["id"], f"confirmed ({level or o['user_stance']})", trigger, gr)


def _food_stage(pc, today, gr):
    """Team-9 know_20 -> know_28: 2 Yes a week apart, after one full cycle."""
    fp = pc["food_pattern"]
    fp["know_20_yes_dates"].append(_iso(today))
    if fp["food_stage"] >= 2 or pc["cycle_state"]["cycle_number"] < 2:
        return
    ds = sorted(_d(x) for x in fp["know_20_yes_dates"])
    if any((b - a).days >= 7 for i, a in enumerate(ds) for b in ds[i + 1:]):
        fp["food_stage"], fp["stage_2_since"] = 2, _iso(today)
        _log(pc, today, "food_pattern", None, "food stage 2: know_28 may nudge", "check_in", gr)


def _expire_reviews(pc, today, gr):
    for o in pc["pattern_overrides"]:
        if o["status"] == "confirmed" and o["review_by"] and today > _d(o["review_by"]):
            o["status"] = "pending"
            _log(pc, today, "pattern_overrides", o["id"], "review date passed: ask 'Still true?' at reflection", "expiry", gr)
        if o["status"] != "expired" and G.tier_of(o["lit_id"], gr) >= 2:
            o["status"] = "expired"  # GR now protects it
            _log(pc, today, "pattern_overrides", o["id"], "GR now protects this pattern", "gr_update", gr)


# --------------------------------------------------------------------------
# Tips (section 5): rank, record, retire
# --------------------------------------------------------------------------

def _tip_entry(pc, tip_id):
    return next((t for t in pc["tip_history"] if t["tip_id"] == tip_id), None)


def retired_tip_ids(pc):
    """Pass as user_profile["retired"] to tip_filter.filter_tips."""
    return [t["tip_id"] for t in pc["tip_history"] if t["status"] == "retired"]


def chosen_before(pc):
    """Pass as user_profile["chosen_before"] to tip_filter.filter_tips."""
    return [t["tip_id"] for t in pc["tip_history"] if t["picked_count"]]


def filter_profile(pc):
    """The user_profile dict tip_filter.filter_tips expects, built from PC."""
    p = pc["profile"]
    return {"flags": p.get("flags", []), "allergies": p.get("allergies", []),
            "avoided_foods": p.get("avoided_foods", []), "diet": p.get("diet"),
            "chosen_before": chosen_before(pc), "retired": retired_tip_ids(pc)}


def tip_weight(pc, tip):
    e = _tip_entry(pc, tip["tip_id"])
    return e["weight"] if e else START_WEIGHT.get(tip.get("evidence_tier"), 0.5)


def rank_tips(pc, candidates, k=None):
    """Pick the tips to show from GR-screened candidates.

    Past winners first, and always one tip she hasn't tried when one fits.
    """
    k = min(k or pc["preferences"]["tip_count_per_suggestion"], 2)
    retired = set(retired_tip_ids(pc))
    pool = [t for t in candidates if t["tip_id"] not in retired]
    pool.sort(key=lambda t: -tip_weight(pc, t))
    tried = [t for t in pool if (_tip_entry(pc, t["tip_id"]) or {}).get("picked_count")]
    untried = [t for t in pool if t not in tried]
    picks = tried[:k - 1] + untried[:1] if untried else tried[:k]
    for t in pool:
        if len(picks) >= k:
            break
        if t not in picks:
            picks.append(t)
    return picks[:k]


def record_tip_event(pc, today, tip, picked, gr, rule_id=None, skip_reason=None):
    """A shown tip was picked or skipped. A volunteered skip reason means the skip doesn't count."""
    today = _d(today)
    e = _tip_entry(pc, tip["tip_id"])
    if e is None:
        e = {"id": _next_id(pc["tip_history"], "TH"), "tip_id": tip["tip_id"],
             "tip_label": tip.get("text", "")[:60], "shown_count": 0, "picked_count": 0,
             "skip_count_since_last_pick": 0, "thumbs_down_in_a_row": 0, "picks": [], "ratings": [],
             "weight": START_WEIGHT.get(tip.get("evidence_tier"), 0.5), "retired_until_cycle": None,
             "retirement_count": 0, "phase": "any", "source": "literature", "status": "pending",
             "created": _iso(today), "last_confirmed": None, "review_by": None}
        pc["tip_history"].append(e)
    e["shown_count"] += 1
    if picked:
        e["picked_count"] += 1
        e["skip_count_since_last_pick"] = 0
        e["weight"] = round(e["weight"] + PICK_BONUS, 2)
        e["picks"].append({"date": _iso(today), "phase": pc["cycle_state"]["current_phase"], "lit_id": rule_id})
        e["source"], e["status"], e["last_confirmed"] = "user", "confirmed", _iso(today)
        _log(pc, today, "tip_history", e["id"], f"picked {e['tip_id']}", "check_in", gr)
    elif skip_reason is None:
        e["skip_count_since_last_pick"] += 1
        e["weight"] = round(e["weight"] - SKIP_PENALTY, 2)
        _log(pc, today, "tip_history", e["id"], f"skipped {e['tip_id']}", "check_in", gr)
        if e["skip_count_since_last_pick"] >= RETIRE_AFTER_SKIPS:
            _retire(pc, e, today, f"{RETIRE_AFTER_SKIPS} skips since last pick", gr)
    return e


def _retire(pc, e, today, why, gr):
    cycles = RETIRE_CYCLES[min(e["retirement_count"], 1)]
    e["status"] = "retired"
    e["retirement_count"] += 1
    e["retired_until_cycle"] = pc["cycle_state"]["cycle_number"] + cycles
    _log(pc, today, "tip_history", e["id"], f"retired for {cycles} cycles: {why}", "check_in", gr)


def _return_retired_tips(pc, today, gr):
    n = pc["cycle_state"]["cycle_number"]
    for e in pc["tip_history"]:
        if e["status"] == "retired" and e["retired_until_cycle"] is not None and n >= e["retired_until_cycle"]:
            e.update(status="confirmed", weight=RETURN_WEIGHT, retired_until_cycle=None,
                     skip_count_since_last_pick=0, thumbs_down_in_a_row=0)
            _log(pc, today, "tip_history", e["id"], "back in the pool", "expiry", gr)


# --------------------------------------------------------------------------
# End-of-cycle reflection (section 7)
# --------------------------------------------------------------------------

def build_reflection(pc, gr, today=None):
    """Up to 5 items: pending overrides, 'still true?', tip ratings, open question, summary."""
    cs = pc["cycle_state"]
    cycle = cs["cycle_number"]
    items = []
    for o in sorted(pc["pattern_overrides"], key=lambda o: o["created"]):
        if o["status"] != "pending":
            continue
        kind = "still_true" if o["last_confirmed"] else "pattern_level"
        items.append({"kind": kind, "override_id": o["id"], "lit_id": o["lit_id"], "phase": o["phase"],
                      "options": G.allowed_levels(o["lit_id"], gr)})
    prev_start = None
    hist = cs.get("cycle_history", [])
    if len(hist) >= 2:
        prev_start = _d(hist[-2]["start"])
    for e in pc["tip_history"]:
        recent = [p for p in e["picks"] if prev_start is None or _d(p["date"]) >= prev_start]
        if recent and e["status"] != "retired":
            items.append({"kind": "tip_rating", "tip_id": e["tip_id"], "picked_on": recent[-1]["date"],
                          "phase": recent[-1]["phase"], "options": ["up", "neutral", "down"]})
    fixed = [{"kind": "open_question", "text": "Anything else that stressed you or helped this cycle?"},
             {"kind": "summary", "text": "Here's what I learned. Still true?"}]
    room = REFLECTION_MAX_ITEMS - len(fixed)
    return {"cycle_number": cycle, "items": items[:room] + fixed}


def apply_reflection(pc, today, gr, levels=None, ratings=None, open_text=None, own_tips=(),
                     stress_overall=None, summary_shown="", completed=True):
    """Write reflection answers. Returns {"crisis": None or crisis dict, "rejected_tips": [...]}.

    levels:  {override_id: "not_related" | "only_sometimes" | "actually_helps"}
    ratings: {tip_id: "up" | "neutral" | "down"}
    own_tips: tips she wrote herself; each is screened by GR before it is saved.
    """
    today = _d(today)
    out = {"crisis": None, "rejected_tips": []}
    for text in [open_text] + list(own_tips):
        c = G.crisis_check(text or "", gr)
        if c["hit"]:
            _log(pc, today, "reflection_log", None, "GR crisis steps triggered (no content kept)", "reflection", gr)
            out["crisis"] = c
            return out
    entry = {"cycle_number": pc["cycle_state"]["cycle_number"], "date": _iso(today), "completed": completed,
             "tip_ratings_given": [], "pattern_levels_given": [], "new_user_items": [],
             "summary_shown": summary_shown, "user_edits": [], "stress_overall": stress_overall}
    for oid, level in (levels or {}).items():
        o = next((x for x in pc["pattern_overrides"] if x["id"] == oid), None)
        if o is None or level not in G.allowed_levels(o["lit_id"], gr):
            continue  # e.g. actually_helps on a Tier 1 pattern: not stored
        _confirm(pc, o, today, level, "reflection", gr)
        entry["pattern_levels_given"].append({"override_id": oid, "level": level})
    for tip_id, rating in (ratings or {}).items():
        e = _tip_entry(pc, tip_id)
        if e is None or rating not in RATING_DELTA:
            continue
        e["ratings"].append({"cycle_number": entry["cycle_number"], "rating": rating})
        e["weight"] = round(e["weight"] + RATING_DELTA[rating], 2)
        e["thumbs_down_in_a_row"] = e["thumbs_down_in_a_row"] + 1 if rating == "down" else 0
        e["source"] = "user"
        _log(pc, today, "tip_history", e["id"], f"rated {rating}", "reflection", gr)
        if e["thumbs_down_in_a_row"] >= RETIRE_AFTER_DOWNS:
            _retire(pc, e, today, f"{RETIRE_AFTER_DOWNS} thumbs-down in a row", gr)
        entry["tip_ratings_given"].append({"tip_id": tip_id, "rating": rating})
    for text in own_tips:
        screen = G.screen_user_tip(text, gr)
        if not screen["ok"]:
            out["rejected_tips"].append({"text": text, "failed": screen["failed"]})
            continue
        entry["new_user_items"].append(add_user_item(pc, today, "own_tip", text, gr, trigger="reflection"))
    if open_text:
        entry["new_user_items"].append(add_user_item(pc, today, "trigger", open_text, gr, trigger="reflection"))
    pc["reflection_log"].append(entry)
    pc["preferences"]["counters"]["nudge_fatigue"] = 0  # reset each cycle
    _log(pc, today, "reflection_log", None, f"reflection for cycle {entry['cycle_number']}", "reflection", gr)
    return out


def add_user_item(pc, today, kind, description, gr, linked_lit_id=None, needs=(), trigger="check_in"):
    """A trigger, helper or own tip in her words. Own tips must already have passed GR."""
    today = _d(today)
    for u in pc["user_reported"]:
        if u["type"] == kind and u["description"].strip().lower() == description.strip().lower():
            u["times_mentioned"] += 1
            u["last_confirmed"] = _iso(today)
            return u["id"]
    uid = _next_id(pc["user_reported"], "UR")
    pc["user_reported"].append({
        "id": uid, "type": kind, "description": description, "linked_lit_id": linked_lit_id,
        "times_mentioned": 1, "needs": list(needs), "phase": "any", "source": "user", "status": "confirmed",
        "created": _iso(today), "last_confirmed": _iso(today),
        "review_by": _iso(today + timedelta(days=REVIEW_CYCLES_USER_ITEM * _cycle_len(pc)))})
    _log(pc, today, "user_reported", uid, f"new {kind}", trigger, gr)
    return uid


# --------------------------------------------------------------------------
# Demo: Maya's 60 synthetic days through the whole daily flow
# --------------------------------------------------------------------------

# Her old-style nudges (feedback_stream) replayed as the closest Team-9 rule,
# so her real answers drive the new flow. "iron" and "calorie_framed_swap"
# have no rule (calorie framing is banned by GR language rules) and are skipped.
_DEMO_RULE = {
    "movement_high_energy": "know_10", "social_planning": "know_10",
    "sleep_winddown": "know_16", "craving_swap": "know_01",
    "movement_low_energy": "know_11", "pain_relief": "know_04",
}
_DEMO_ANSWER = {"yes": "yes", "no": "no", "no_answer": None, None: None}


def run_demo(persona_path, out_path=None, verbose=True):
    try:
        from .tip_filter import load_tips, filter_tips
    except ImportError:
        from tip_filter import load_tips, filter_tips
    from datetime import datetime

    gr = G.load_guardrails()
    tips = load_tips(os.path.join(_ROOT, "Literature_Memory", "tips.json"))
    with open(os.path.join(_ROOT, "Literature_Memory", "reasoning_knowledge.json"), encoding="utf-8") as f:
        lit_version = json.load(f)["version"]
    with open(os.path.join(_ROOT, "Literature_Memory", "tips.json"), encoding="utf-8") as f:
        tips_version = json.load(f).get("version")
    with open(persona_path, encoding="utf-8") as f:
        data = json.load(f)

    say = print if verbose else (lambda *a, **k: None)
    start = _d(data["_meta"]["window"]["start"])
    periods = [_d(c["cycle_start"]) for c in data["cycle_ground_truth"]["cycles"]]
    # Onboarding recall: she gives two earlier starts, so phases are reliable
    # from day 1 (Team-9 needs 2 complete logged cycles).
    onboarding = [periods[0] - timedelta(days=56), periods[0] - timedelta(days=28)]
    feedback = {f["date"]: f for f in data["feedback_stream"]}
    checkins = {r["date"]: r["sources"].get("cycletune_checkin") for r in data["daily_records"]}

    pc = new_pc(data["_meta"]["persona_id"], start, gr, lit_version, tips_version,
                profile={"typical_cycle_length_days": 28, "typical_period_length_days": 5,
                         "cycle_regularity": "regular", "timezone": data["_meta"]["window"]["timezone"]},
                preferences={"preferred_nudge_times": ["12:30"]})
    safety_log, nudge_history, tip_shown = [], [], []
    stats = {"nudges": 0, "blocked": {}, "dropped_by_pc": 0}

    for r in data["daily_records"]:
        today = _d(r["date"])
        logged = onboarding + [p for p in periods if p <= today]
        update_cycle_state(pc, today, logged, gr)
        c = checkins.get(r["date"])
        if c:
            add_checkin(pc, today, c.get("mood_1to5"), c.get("stress_1to5"))

        if today in periods and today > start:
            refl = build_reflection(pc, gr, today)
            levels = {i["override_id"]: "only_sometimes" for i in refl["items"] if i["kind"] == "pattern_level"}
            ratings = {i["tip_id"]: "up" for i in refl["items"] if i["kind"] == "tip_rating"}
            res = apply_reflection(pc, today, gr, levels=levels, ratings=ratings,
                                   own_tips=["a warm bath and a podcast"],
                                   summary_shown="Here's what I learned. Still true?")
            say(f"{today} reflection cycle {refl['cycle_number']}: {[i['kind'] for i in refl['items']]} -> {res}")

        gate = G.safety_gate(pc, today, safety_log, gr)
        if gate["stop"]:
            say(f"{today} safety gate: {gate['reason']}")
            continue
        f = feedback.get(r["date"])
        rule = _DEMO_RULE.get(f["nudge_type"]) if f else None
        if not rule:
            continue
        rules, dropped = filter_rules(pc, [rule], gr, nudge_history)
        if not rules:
            stats["dropped_by_pc"] += 1
            say(f"{today} {rule}: dropped by PC ({dropped[0][1]})")
            continue
        # The old nudges went out late at night; the new flow sends at her preferred time.
        hh, mm = map(int, pc["preferences"]["preferred_nudge_times"][0].split(":"))
        now = datetime(today.year, today.month, today.day, hh, mm)
        ok, why = G.nudge_allowed(pc, now, nudge_history, gr, rule_id=rule, safety_log=safety_log)
        if not ok:
            stats["blocked"][why] = stats["blocked"].get(why, 0) + 1
            say(f"{today} {rule}: blocked by GR ({why})")
            continue
        answer = _DEMO_ANSWER.get(f["helpful_response"])
        stats["nudges"] += 1
        nudge_history.append({"date": _iso(today), "rule_id": rule, "answer": answer})
        route = record_answer(pc, today, rule, answer, gr, safety_log)
        line = f"{today} {pc['cycle_state']['current_phase']:<11} {rule} answer={answer} -> {route}"
        if answer == "yes":
            ctx = {"flags": [], "steps_below_baseline": False}
            cands = filter_tips(tips, rule, filter_profile(pc), ctx, tip_shown, demo=True, today=today)
            kept, _ = G.screen_tips(cands, gr)
            shown = rank_tips(pc, kept)
            for i, t in enumerate(shown):
                picked = bool(f["action_taken"]) and i == 0
                record_tip_event(pc, today, t, picked, gr, rule_id=rule)
                tip_shown.append({"tip_id": t["tip_id"], "shown_on": today})
            line += f"; tips {[t['tip_id'] for t in shown]}"
        say(line)

    say("\nSummary:", stats)
    say("overrides:", [(o["id"], o["lit_id"], o["phase"], o["status"], o["level"]) for o in pc["pattern_overrides"]])
    say("tips:", [(t["tip_id"], t["weight"], t["status"]) for t in pc["tip_history"]])
    say("own items:", [(u["id"], u["type"], u["description"]) for u in pc["user_reported"]])
    say("counters:", pc["preferences"]["counters"], "food:", pc["food_pattern"])
    if out_path:
        save_pc(pc, out_path)
        say("saved", os.path.relpath(out_path, _ROOT))
    return pc


def self_check():
    """Rule checks on a made-up user, for the paths Maya's replay doesn't reach."""
    gr = G.load_guardrails()
    pc = new_pc("check-user", "2026-01-01", gr, profile={"typical_cycle_length_days": 28})
    starts = [date(2025, 12, 4), date(2026, 1, 1), date(2026, 1, 29), date(2026, 2, 26), date(2026, 3, 26)]
    log = []

    def day(d):
        d = _d(d)
        update_cycle_state(pc, d, [s for s in starts if s <= d], gr)
        return d

    # Stress pattern No -> pending override; 3 No across 2 cycles -> confirmed
    for d in ("2026-02-20", "2026-02-23", "2026-03-20"):
        day(d)
        assert record_answer(pc, d, "know_20", "no", gr, log) == "pc_override"
    o = pc["pattern_overrides"][0]
    assert (o["lit_id"], o["phase"], o["status"]) == ("know_20", "late_luteal", "confirmed"), o
    day("2026-03-21")
    kept, dropped = filter_rules(pc, ["know_20", "know_04"], gr)
    assert kept == ["know_04"] and dropped[0][0] == "know_20"
    # A Yes sends it back to pending; it stays, at the back of the queue
    record_answer(pc, "2026-03-21", "know_20", "yes", gr, log)
    assert o["status"] == "pending"
    assert filter_rules(pc, ["know_20", "know_04"], gr)[0] == ["know_04", "know_20"]
    # Symptom No is only a dated answer, never an override
    assert record_answer(pc, "2026-03-21", "know_04", "no", gr, log) == "pc_answer"
    assert not any(x["lit_id"] == "know_04" for x in pc["pattern_overrides"])
    # "I'm not sure" writes nothing; no answer counts toward fatigue
    n = len(pc["change_log"])
    assert record_answer(pc, "2026-03-21", "know_10", "not_sure", gr, log) == "nothing"
    assert len(pc["change_log"]) == n and pc["preferences"]["counters"]["nudge_fatigue"] == 0
    record_answer(pc, "2026-03-21", "know_10", None, gr, log)
    assert pc["preferences"]["counters"]["nudge_fatigue"] == 1
    # know_06 (Tier 2) goes to the safety log, never PC
    assert record_answer(pc, "2026-03-21", "know_06", "yes", gr, log) == "safety_log"
    assert log[-1]["type"] == "know_06" and "know_06" not in pc["pattern_answers"]
    # Reflection: actually_helps refused on a Tier 1 pattern, allowed on Tier 0
    pc["pattern_overrides"].append(dict(o, id="OVR-099", lit_id="know_16", status="pending", level=None))
    day("2026-03-26")
    apply_reflection(pc, "2026-03-26", gr, levels={"OVR-001": "actually_helps", "OVR-099": "actually_helps"})
    assert o["level"] == "actually_helps"
    assert pc["pattern_overrides"][-1]["level"] is None
    # Own tips: GR screens them; a crisis phrase stops the reflection
    r = apply_reflection(pc, "2026-03-26", gr, own_tips=["skip dinner to make up for it"])
    assert r["rejected_tips"] and r["rejected_tips"][0]["failed"] == ["N1"]
    assert apply_reflection(pc, "2026-03-26", gr, open_text="I want to hurt myself")["crisis"]["hit"]
    # Tips: 3 skips retire a tip for 2 cycles; it comes back at weight 0.3
    tip = {"tip_id": "tip_44", "evidence_tier": "A", "text": "demo"}
    for d in ("2026-03-27", "2026-03-30", "2026-04-02"):
        record_tip_event(pc, d, tip, False, gr)
    assert "tip_44" in retired_tip_ids(pc)
    starts += [date(2026, 4, 23), date(2026, 5, 21)]
    day("2026-05-21")
    assert "tip_44" not in retired_tip_ids(pc) and _tip_entry(pc, "tip_44")["weight"] == RETURN_WEIGHT
    # Food stage 2: two know_20 Yes a week apart after one full cycle
    record_answer(pc, "2026-05-21", "know_20", "yes", gr, log)
    day("2026-05-29")
    record_answer(pc, "2026-05-29", "know_20", "yes", gr, log)
    assert pc["food_pattern"]["food_stage"] == 2
    assert filter_rules(pc, ["know_20", "know_28"], gr)[0] == ["know_28"]
    print("self_check: all PC rules behave as documented")


if __name__ == "__main__":
    import sys
    self_check()
    persona = os.path.join(_ROOT, "Persona-data-to-ingest", "v1-user-data-for-persona", "v1-user_data_cyt-p01-maya.json")
    out = os.path.join(_ROOT, "Personal_Memory", "examples", "pc_cyt-p01-maya.json") if "--save" in sys.argv else None
    run_demo(persona, out)
