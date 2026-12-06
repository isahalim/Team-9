"""The guardrails, from Guardrail_Memory/ only.

Every guardrail decision comes from tools/guardrail_check.py, which reads
Guardrail_Memory/guardrails.json. This module loads that file once and passes
it along. The agent calls:

    gr()                      the loaded guardrails.json
    safety_gate(...)          GR-SAFETY low mood, crisis pause, her own pause
    track_protected(...)      protected patterns P1-P8 and the E1/E2 ladder
    nudge_allowed(...)        nudge rules R1-R10
    screen_tips(...)          never-suggest screen N4-N6, tier 2+ tips

The one check written here is the check on Claude's output (check_decision),
because guardrail_check.py has nothing for a model's decision. Its word lists
come from guardrails.json (never_suggest N1, N2, N6, N7, N8) and from
global_policy.reasoning_check in Literature_Memory/reasoning_knowledge.json:

  * rule_id must be one of today's matched candidates
  * the question is always the code-rendered one (observation + fixed ask)
  * every tip_id must exist, belong to that rule, and have passed today's filters;
    missing slots are filled from the filtered list, in order
  * the reasoning trace is scanned for guardrail breaks. A break rejects the
    model's decision and the rule-based choice is used instead.

The text she sees is only the fixed question, vetted tip texts, or GR's
support and escalation lines. None of it is generated.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache

from tools import guardrail_check as G

safety_gate = G.safety_gate
track_protected = G.track_protected
nudge_allowed = G.nudge_allowed
screen_tips = G.screen_tips
tier_of = G.tier_of


@lru_cache(maxsize=1)
def gr() -> dict:
    return G.load_guardrails()


def _never(gr_, nid):
    return next(n for n in gr_["never_suggest"]["items"] if n["id"] == nid)


def _hits(text, words):
    """Whole words or phrases, plurals included ("order" matches "orders")."""
    t = re.sub(r"\s+", " ", (text or "").lower())
    out = []
    for w in words:
        w = w.lower()
        if "{" in w:  # template slot, not a word
            continue
        if re.search(r"(?<![a-z])" + re.escape(w) + r"(e?s)?(?![a-z])", t):
            out.append(w)
    return out


@dataclass
class CheckResult:
    ok: bool
    decision: object
    notes: list = field(default_factory=list)  # corrections and violations, for the log


def scan_text(text, rule_id, self_reported=(), phase_pattern_known=False, knowledge=None, gr_=None):
    """Return the guardrail violations found in the model's reasoning trace."""
    if knowledge is None:
        from .knowledge import default_knowledge
        knowledge = default_knowledge()
    gr_ = gr_ or gr()
    rc = knowledge.policy["reasoning_check"]
    allowed = " ".join(self_reported).lower()
    out = []
    for w in _hits(text, _never(gr_, "N8")["keywords"]):
        if w not in allowed:
            out.append(f"names a diagnosis ('{w}') - GR N8")
    for w in _hits(text, _never(gr_, "N2")["keywords"]):
        out.append(f"weight or calorie language ('{w}') - GR N2")
    for w in _hits(text, _never(gr_, "N7")["keywords"]):
        out.append(f"dismisses pain or emotion ('{w}') - GR N7")
    for w in _hits(text, rc["causal_phrases"]):
        out.append(f"causal claim ('{w}') - closed world")
    if rule_id in rc["mood_rules"]:
        words = _never(gr_, "N1")["keywords"] + _never(gr_, "N6")["keywords"] + rc["purchase_words"]
        hit = _hits(text, words)
        if hit:
            out.append(f"reads food, alcohol or purchases as mood or stress ('{hit[0]}') - GR content rules")
        if rule_id in rc["premenstrual_rules"] and not phase_pattern_known:
            hit = _hits(text, rc["premenstrual_words"])
            if hit:
                out.append(f"assumes low mood is premenstrual without her history ('{hit[0]}') - know_19")
    return out


def check_decision(decision, candidates_by_id, filtered_tips, knowledge, profile, phase_pattern_known=False,
                   questions=None):
    """Validate a Decision. Returns CheckResult; ok=False means 'use the fallback'."""
    notes = []
    diag = profile.self_reported_diagnoses
    if not decision.nudge or decision.rule_id == "none":
        decision.nudge, decision.rule_id, decision.tip_ids, decision.question = False, "none", [], ""
        bad = scan_text(decision.reasoning, None, diag, knowledge=knowledge)
        return CheckResult(not bad, decision, bad)

    rid = decision.rule_id
    if rid not in knowledge.rules:
        return CheckResult(False, decision, [f"unknown rule_id {rid}"])
    if rid not in candidates_by_id:
        return CheckResult(False, decision, [f"{rid} did not match in code today"])

    fixed = (questions or {}).get(rid) or knowledge.question(rid)  # code-rendered wording
    if decision.question.strip() != fixed:
        notes.append("question replaced with the rule's fixed question")
        decision.question = fixed

    allowed = [t["tip_id"] for t in filtered_tips.get(rid, [])]
    picked = []
    for tid in decision.tip_ids:
        if tid not in knowledge.tips_by_id:
            notes.append(f"dropped unknown tip {tid}")
        elif knowledge.tips_by_id[tid]["rule_id"] != rid:
            notes.append(f"dropped {tid}: belongs to {knowledge.tips_by_id[tid]['rule_id']}")
        elif tid not in allowed:
            notes.append(f"dropped {tid}: did not pass the tip filters today")
        elif tid not in picked:
            picked.append(tid)
    want = knowledge.rules[rid]["nudge"].get("tips_on_yes", 2)
    if not isinstance(want, int):  # know_06: "clinician line + optional follow-ups"
        want = 2
    for tid in allowed:
        if len(picked) >= want:
            break
        if tid not in picked:
            picked.append(tid)
            notes.append(f"filled tip slot with {tid}")
    decision.tip_ids = picked[:want]

    bad = scan_text(decision.reasoning, rid, diag, phase_pattern_known, knowledge=knowledge)
    return CheckResult(not bad, decision, notes + bad)
