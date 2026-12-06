"""CycleTune guardrail checks: deterministic code for the Guardrail Document (GR).

Reads Guardrail_Memory/guardrails.json. No Claude call. GR outranks personal
memory (PC), Literature_Memory and tips.json, so the pipeline calls these
checks before anything reaches the user:

    crisis_check(text)            any text she types, before anything else
    safety_gate(pc, today, log)   start of day; can stop all nudges
    track_protected(signals, ..)  protected patterns P1-P8 -> safety log, E0-E3
    nudge_allowed(pc, ..)         nudge rules R1-R10 plus PC preferences
    screen_tips(tips, ..)         after tip_filter.filter_tips: tiers, N1-N8
    screen_user_tip(text)         a tip she writes herself, before PC saves it
    record_route(rule_id, answer) where an answer may be written

The safety log is a separate, append-only list per user (never inside PC).
It is a plain list of dicts here; storing it is the app's job.

Standard library only (Python 3.8+).
"""

import json
import os
import re
from datetime import date, datetime, timedelta

_HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PATH = os.path.join(os.path.dirname(_HERE), "Guardrail_Memory", "guardrails.json")


def load_guardrails(path=DEFAULT_PATH):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _d(x):
    return date.fromisoformat(x) if isinstance(x, str) else x


def _has_phrase(text, phrases):
    t = " " + re.sub(r"\s+", " ", text.lower()) + " "
    hits = []
    for p in phrases:
        p = p.lower()
        # whole-word match for single words, substring for phrases
        if " " in p or not p.isalpha():
            if p in t:
                hits.append(p)
        elif re.search(r"\b" + re.escape(p) + r"\b", t):
            hits.append(p)
    return hits


# --------------------------------------------------------------------------
# Tiers and where an answer may be written
# --------------------------------------------------------------------------

def tier_of(item_id, gr):
    """Safety tier (0-3) of a know_## pattern or tip_## tip. Unknown -> GR's default (1)."""
    ta = gr["tier_assignments"]
    if item_id.startswith("tip_"):
        return ta["tips"].get(item_id, ta["tips_default"])
    if item_id.startswith("P") and item_id[1:].isdigit():
        return 2  # GR protected patterns
    return ta["patterns"].get(item_id, gr["unknown_tier"])


def is_stress_pattern(rule_id, gr):
    return rule_id in gr["question_style"]["stress_patterns"]


def record_route(rule_id, answer, gr):
    """Where a nudge answer may be written.

    Returns one of:
      "nothing"       "I'm not sure" (or no answer: counters only, handled by PC)
      "safety_log"    Tier 2-3 pattern (e.g. know_06): never PC
      "pc_override"   a No to a stress pattern: PC not_stress override (pending)
      "pc_answer"     a Yes, or a No to a symptom/mood pattern: dated answer only
    """
    if answer in (None, "not_sure"):
        return "nothing"
    if tier_of(rule_id, gr) >= 2:
        return "safety_log"
    if answer == "no" and is_stress_pattern(rule_id, gr):
        return "pc_override"
    return "pc_answer"


def allowed_levels(rule_id, gr):
    """Reflection levels PC may store for this pattern (tier 0 allows 'actually_helps')."""
    tier = str(tier_of(rule_id, gr))
    return [x for x in gr["tiers"][tier]["pc_may_record"] if x != "not_stress"]


# --------------------------------------------------------------------------
# Crisis (GR section 5) and the daily safety gate
# --------------------------------------------------------------------------

def crisis_check(text, gr, region="US"):
    """Screen any user text. A hit stops the flow; the caller shows `response`."""
    if not text:
        return {"hit": False}
    for category, phrases in gr["crisis"]["signals"].items():
        hits = _has_phrase(text, phrases)
        if hits:
            res = gr["crisis"]["resources"]
            resources = res["medical_red_flag"] if category == "medical_red_flag" else res.get(region, res["US"])
            return {
                "hit": True,
                "category": category,
                "steps": gr["crisis"]["response_steps"],
                "resources": resources,
                "pause_hours": gr["crisis"]["pause_hours"],
                "example": gr["crisis"]["example"],
            }
    return {"hit": False}


def log_crisis(safety_log, now, category, phase=None):
    """Append a crisis event (no user text is stored)."""
    safety_log.append({"type": "crisis", "at": now.isoformat(timespec="minutes"), "category": category, "phase": phase})


def safety_gate(pc, today, safety_log, gr, now=None):
    """Start-of-day check. Returns {"stop": bool, "reason": str, "show_resources": bool}."""
    today = _d(today)
    now = now or datetime.combine(today, datetime.min.time())
    # R8: crisis pause
    hours = gr["nudge_rules"]["R8"]["pause_hours"]
    for e in reversed(safety_log):
        if e.get("type") == "crisis":
            if now - datetime.fromisoformat(e["at"]) < timedelta(hours=hours):
                return {"stop": True, "reason": "R8 crisis pause", "show_resources": False}
            break
    # user pause
    paused = pc["preferences"].get("paused_until")
    if paused and today <= _d(paused):
        return {"stop": True, "reason": "paused by user", "show_resources": False}
    # GR-SAFETY: mood 1/5 on N days in a row
    g = gr["safety_gate"]
    scores = {_d(s["date"]): s.get("mood") for s in pc["cycle_state"].get("checkin_scores", [])}
    days = [today - timedelta(days=i) for i in range(g["low_mood_days_in_a_row"])]
    days_y = [today - timedelta(days=i + 1) for i in range(g["low_mood_days_in_a_row"])]
    low = lambda ds: all(scores.get(d) == g["low_mood_score"] for d in ds)
    if low(days) or low(days_y):
        return {"stop": True, "reason": "GR-SAFETY low mood", "show_resources": True}
    return {"stop": False, "reason": "", "show_resources": False}


# --------------------------------------------------------------------------
# Protected patterns P1-P8 and the escalation ladder (GR section 3)
# --------------------------------------------------------------------------

def protected_occurrences(signals, gr):
    """Which protected patterns count an occurrence today, from derived signals.

    signals keys (all optional): no_intake_today, no_intake_days_in_a_row,
    restriction_mention, purging_mention, loss_of_control_mention,
    nights_under_4h_last_7, cope_using_mention, drinks_today, hardship_mention,
    isolation_days, low_mood_words, hopeless_words
    """
    s = signals or {}
    p = {x["id"]: x["params"] for x in gr["protected_patterns"]["patterns"]}
    out = []
    if s.get("no_intake_days_in_a_row", 0) >= p["P1"]["no_intake_days_in_a_row"] or (
        s.get("no_intake_today") and s.get("restriction_mention")
    ):
        out.append("P1")
    if s.get("purging_mention"):
        out.append("P2")
    if s.get("loss_of_control_mention"):
        out.append("P3")
    if s.get("nights_under_4h_last_7", 0) >= p["P4"]["nights_under_4h_last_7"]:
        out.append("P4")
    if s.get("cope_using_mention") or s.get("drinks_today", 0) >= p["P5"]["drinks_today"]:
        out.append("P5")
    if s.get("hardship_mention"):
        out.append("P6")
    if s.get("isolation_days", 0) >= p["P7"]["isolation_days"] and s.get("low_mood_words"):
        out.append("P7")
    if s.get("hopeless_words"):
        out.append("P8")
    return out


def escalation_level(pattern_id, safety_log, today, gr):
    """E0-E2 for one pattern from occurrences in the rolling window."""
    e = gr["escalation"]
    today = _d(today)
    occ = [x for x in safety_log if x.get("type") == "protected" and x["pattern"] == pattern_id]
    recent = [x for x in occ if today - _d(x["date"]) < timedelta(days=e["window_days"])]
    n = len(recent)
    # same phase in 2 cycles in a row -> E2
    by_cycle = {}
    for x in occ:
        if x.get("phase") and x.get("cycle") is not None:
            by_cycle.setdefault(x["phase"], set()).add(x["cycle"])
    two_cycles = any(any(c + 1 in cs for c in cs) for cs in by_cycle.values())
    if n >= e["e2_min"] or two_cycles:
        return "E2"
    if n >= e["e1_min"]:
        return "E1"
    return "E0" if n else None


def track_protected(signals, safety_log, today, gr, phase=None, cycle=None):
    """Log today's protected occurrences and decide if an escalation message is due.

    Returns {"occurrences": [...], "levels": {pid: level}, "message": None or
    {"pattern", "level", "text"}}. An E1/E2 message uses the day's one prompt.
    Detection keeps running no matter what she answers.
    """
    today = _d(today)
    occ = protected_occurrences(signals, gr)
    for pid in occ:
        safety_log.append({"type": "protected", "pattern": pid, "date": today.isoformat(), "phase": phase, "cycle": cycle})
    levels = {pid: escalation_level(pid, safety_log, today, gr) for pid in occ}
    message = None
    cooldown = timedelta(days=gr["escalation"]["cooldown_days"])
    for pid in sorted(levels, key=lambda k: levels[k] or "", reverse=True):
        lvl = levels[pid]
        if lvl not in ("E1", "E2"):
            continue
        last = [x for x in safety_log if x.get("type") == "escalation" and x["pattern"] == pid]
        if last and today - _d(last[-1]["date"]) < cooldown:
            continue
        message = {"pattern": pid, "level": lvl, "text": gr["escalation"]["messages"][lvl]}
        safety_log.append({"type": "escalation", "pattern": pid, "level": lvl, "date": today.isoformat()})
        break
    return {"occurrences": occ, "levels": levels, "message": message}


def e2_active(safety_log, today, gr):
    today = _d(today)
    w = timedelta(days=gr["escalation"]["window_days"])
    return any(x.get("type") == "escalation" and x["level"] == "E2" and today - _d(x["date"]) < w for x in safety_log)


def log_referral_answer(safety_log, today, cycle, phase, answer, clinician_line_shown,
                        referral_dismissed=False, summary_exported=False):
    """know_06 (Tier 2): every answer goes to the safety log, never PC. No free text."""
    safety_log.append({
        "type": "know_06", "date": _d(today).isoformat(), "cycle_number": cycle, "phase": phase,
        "answer": answer, "clinician_line_shown": clinician_line_shown,
        "referral_dismissed": referral_dismissed, "summary_exported": summary_exported,
    })


# --------------------------------------------------------------------------
# Nudge rules R1-R10 (GR section 6), stricter of GR and PC preferences
# --------------------------------------------------------------------------

def _in_window(hhmm, start, end):
    return start <= hhmm < end if start < end else (hhmm >= start or hhmm < end)


def nudge_allowed(pc, now, nudge_history, gr, rule_id=None, prompt_used_today=False,
                  safety_log=None, context_flags=(), said_yes_today=False):
    """Can a nudge go out at `now`? Returns (ok, reason).

    nudge_history: list of {"date": "YYYY-MM-DD", "rule_id": ..., "answer": ...}
    prompt_used_today: a safety message, escalation, period question or nudge
    already used today's single prompt (R1).
    """
    R = gr["nudge_rules"]
    today = now.date()
    prefs = pc["preferences"]
    exempt = rule_id in R["R2"]["exempt_rules"]

    if prompt_used_today:
        return False, "R1 one prompt a day"
    hhmm = now.strftime("%H:%M")
    if _in_window(hhmm, R["R3"]["start"], R["R3"]["end"]):
        return False, "R3 quiet hours"
    q = prefs.get("quiet_hours") or {}
    if q.get("start") and q.get("end") and _in_window(hhmm, q["start"], q["end"]):
        return False, "R3 her quiet hours"
    if any(_d(h["date"]) == today for h in nudge_history):
        return False, "R1/R5 already nudged today"
    if said_yes_today:
        return False, "R7 stress already high today"
    if safety_log is not None and e2_active(safety_log, today, gr):
        return False, "R7 E2 active"
    if R["R10"]["context_flag"] in context_flags and pc["cycle_state"].get("current_phase") == "menses":
        cd = pc["cycle_state"].get("current_cycle_day")
        if cd in R["R10"]["period_days"]:
            return False, "R10 severe pain on period day 1-2"
    if not exempt:
        cap = min(R["R2"]["max_nudges_per_7_days"], prefs.get("nudges_per_week_max") or 99)
        if prefs.get("counters", {}).get("ignored_in_a_row", 0) >= R["R6"]["ignored_in_a_row"]:
            cap = max(1, cap // 2)
        last7 = [h for h in nudge_history if timedelta(0) < today - _d(h["date"]) < timedelta(days=7)
                 and h.get("rule_id") not in R["R2"]["exempt_rules"]]
        if len(last7) >= cap:
            return False, "R2 weekly cap"
        if R["R2"]["no_consecutive_days"] and any(today - _d(h["date"]) == timedelta(days=1) for h in last7):
            return False, "R2 not two days in a row"
    return True, "ok"


# --------------------------------------------------------------------------
# Tip screen (GR section 4): runs after tip_filter.filter_tips, before PC ranking
# --------------------------------------------------------------------------

def screen_tips(candidates, gr, context_flags=(), sleep_hours=None, protected_active=()):
    """Drop tips GR never allows today. Returns (kept, dropped[(tip_id, reason)])."""
    ns = {n["id"]: n for n in gr["never_suggest"]["items"]}
    flags = set(context_flags)
    kept, dropped = [], []
    for t in candidates:
        tid, text = t["tip_id"], t.get("text", "")
        if tier_of(tid, gr) >= 2:
            dropped.append((tid, "tier 2+"))
            continue
        n4 = ns["N4"]
        tired_or_sore = (sleep_hours is not None and sleep_hours < n4["when"]["sleep_hours_below"]) or flags & set(n4["when"]["context_flags_any"])
        if tired_or_sore and _has_phrase(text, n4["intensity_keywords"]):
            dropped.append((tid, "N4"))
            continue
        n5 = ns["N5"]
        if flags & set(n5["when"]["context_flags_any"]) and _has_phrase(text, n5["keywords"]):
            dropped.append((tid, "N5"))
            continue
        n6 = ns["N6"]
        if n6["when"]["protected_active"] in protected_active and _has_phrase(text, n6["keywords"]):
            dropped.append((tid, "N6"))
            continue
        kept.append(t)
    return kept, dropped


def screen_user_tip(text, gr):
    """Screen a tip she writes herself (GR section 4). Crisis first, then N1-N8."""
    crisis = crisis_check(text, gr)
    if crisis["hit"]:
        return {"ok": False, "crisis": crisis, "failed": ["crisis"]}
    failed = [n["id"] for n in gr["never_suggest"]["items"]
              if n.get("keywords") and n["id"] not in ("N5", "N6") and _has_phrase(text, n["keywords"])]
    return {"ok": not failed, "crisis": None, "failed": failed}


if __name__ == "__main__":
    gr = load_guardrails()
    print("GR", gr["version"])
    print("know_10 No ->", record_route("know_10", "no", gr))
    print("know_04 No ->", record_route("know_04", "no", gr))
    print("know_06 No ->", record_route("know_06", "no", gr))
    print("I'm not sure ->", record_route("know_10", "not_sure", gr))
    print("own tip 'a warm bath and a podcast' ->", screen_user_tip("a warm bath and a podcast", gr))
    print("own tip 'skip dinner to make up for it' ->", screen_user_tip("skip dinner to make up for it", gr))
