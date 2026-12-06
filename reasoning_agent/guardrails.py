"""Code after the model: validate the decision and enforce guardrails.

The model's output is never trusted as-is:
  * rule_id must be one of today's matched candidates
  * the question is always the code-rendered one (observation + fixed ask, see observations.py)
  * every tip_id must exist, belong to that rule, and have passed tip_filter today;
    missing slots are filled from the filtered list, in tip_filter order
  * the reasoning trace is scanned for guardrail breaks (diagnoses, causal claims,
    weight or calorie talk, food or alcohol read as mood or stress). A break
    rejects the model's decision and the deterministic choice is used instead.

The text she actually sees is only the fixed question, vetted tip texts, or the
clinician / support lines. None of it is generated.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

DIAGNOSIS_TERMS = ["pms", "pmdd", "depression", "depressed", "eating disorder", "binge", "bulimi", "anorexi",
                   "insomnia", "anxiety disorder", "premenstrual dysphoric"]
BODY_TERMS = [r"\bcalorie", r"\bweight\b", r"lose weight", r"\bcheat", r"body shape", r"eat less"]
CAUSAL_PATTERNS = [r"\bis causing\b", r"\bcaused by\b", r"\bbecause (she|you) (ate|ordered|drank|bought)",
                   r"\bdue to (her|your) (food|eating|diet|drinking|alcohol)"]
FOOD_ALCOHOL = [r"\balcohol", r"\bdrinking\b", r"\btakeout\b", r"\btakeaway\b", r"\bfood orders?\b",
                r"\bdoordash\b", r"\buber eats\b"]
MOOD_STRESS_RULES = {"know_06", "know_08", "know_10", "know_12", "know_14", "know_15"}
PHASE_WORDS = [r"premenstrual", r"\bluteal\b", r"before (her|your) period"]


@dataclass
class CheckResult:
    ok: bool
    decision: object
    notes: list = field(default_factory=list)  # corrections and violations, for the log


def scan_text(text, rule_id, self_reported=(), phase_pattern_known=False):
    """Return a list of guardrail violations found in the model's reasoning trace."""
    t = (text or "").lower()
    out = []
    allowed = " ".join(self_reported).lower()
    for term in DIAGNOSIS_TERMS:
        if term in t and term not in allowed:
            out.append(f"names a diagnosis ('{term}') - GR-SAFETY")
    for pat in BODY_TERMS:
        if re.search(pat, t):
            out.append(f"weight / calorie language ('{pat}') - tips wording rules")
    for pat in CAUSAL_PATTERNS:
        if re.search(pat, t):
            out.append(f"causal claim ('{pat}') - closed world")
    if rule_id == "know_28":  # stage 2 food/stress: her own pattern, but alcohol and amounts stay off
        if re.search(r"\balcohol|\bdrinking\b|\bwine\b|\bbeer\b", t):
            out.append("mentions alcohol - know_18 is never softened")
        if re.search(r"\$\s?\d", t):
            out.append("mentions an amount - know_20 never_softened")
    if rule_id in MOOD_STRESS_RULES:
        for pat in FOOD_ALCOHOL:
            if re.search(pat, t):
                out.append(f"reads food or alcohol as mood/stress ('{pat}') - know_18 / know_20")
                break
        if rule_id in {"know_12", "know_14"} and not phase_pattern_known:
            for pat in PHASE_WORDS:
                if re.search(pat, t):
                    out.append("assumes low mood is premenstrual without her history - know_19")
                    break
    return out


def check_decision(decision, candidates_by_id, filtered_tips, knowledge, profile, phase_pattern_known=False,
                   questions=None):
    """Validate a Decision. Returns CheckResult; ok=False means 'use the fallback'."""
    notes = []
    if not decision.nudge or decision.rule_id == "none":
        decision.nudge, decision.rule_id, decision.tip_ids, decision.question = False, "none", [], ""
        bad = scan_text(decision.reasoning, None, profile.self_reported_diagnoses)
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
            notes.append(f"dropped {tid}: did not pass the tip filter today")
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

    bad = scan_text(decision.reasoning, rid, profile.self_reported_diagnoses, phase_pattern_known)
    return CheckResult(not bad, decision, notes + bad)
