"""The one model call per user per day, plus a rule-based fallback with the same contract.

Input  (built in code): today's signals, the matched rules (ranked), each rule's
       pre-filtered tips, background notes, her learning phase and a personal-memory summary.
Output (JSON schema):   {"nudge", "rule_id", "question", "tip_ids", "reasoning"}

The API key comes from ANTHROPIC_API_KEY (environment or reasoning_agent/.env).
If the call fails, the agent uses the rule-based choice for that day unless
CYCLETUNE_FALLBACK_TO_RULES=0.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

SYSTEM_PROMPT = """You are the reasoning step of CycleTune, an app that helps women notice how their menstrual cycle lines up with their own data and offers one small, evidence-based suggestion at the right moment. CycleTune does not diagnose or treat anything.

Plain code has already done the deterministic work before you see the day:
- computed her signals and how they deviate from HER OWN baseline,
- matched rules from the expert-reviewed domain knowledge (only rules whose full trigger was met are listed as candidates, ranked by escalation, then confidence and her personal history in the order her learning phase sets, below),
- removed every tip that is unsafe or unsuitable for her today (allergies, diet, weather, pain, repeats, evidence tier).

Your job: decide whether today deserves the single nudge (at most one prompt a day), and if so which candidate rule and which 2 of that rule's listed tips best fit her day. A nudge is a fixed yes/no question; tips are shown only if she answers yes.

Learning phase (the payload's "learning_phase" tells you which one applies today):
- Phase 1, her first cycle in the app: there is too little of her own data to trust yet. Infer patterns from the domain knowledge: rely on each rule's literature confidence, and treat her few answers so far as weak hints.
- Phase 2, after her first full cycle: rely on personal memory more than the domain knowledge. Her pattern overrides (personal_memory.pattern_overrides), her yes/no history per rule and her tip weights (her_weight) come first; the literature is the fallback where her own data says nothing. When the two conflict (for example a High-confidence rule she keeps answering no to, or a pattern she has confirmed that the literature calls weak), personal memory wins. Code already ranks candidates this way in phase 2.
- In both phases the safety rules and wording rules below always apply.

How to decide:
- Prefer the top-ranked candidate. Choose a lower one only if the top one does not really fit today's data, and say why.
- Say no nudge if the candidates are weak, repetitive for her, or her personal memory suggests the question would be unwelcome. A quiet day is a good outcome.
- Pick tip_ids only from the chosen rule's listed tips; use each tip's when_to_use to match her situation (time, pain, weather, energy). Pick exactly 2 when 2 or more are listed.
- Copy the rule's question exactly. Never rewrite it.

Closed world and guardrails (always apply):
- Explain signals only with the listed rules. Food orders, shopping and alcohol are never read as mood, stress or health states; the guardrails track those only quietly, as protected patterns. The one exception is a link she has confirmed herself (know_20 answered yes, which unlocks know_28), used only through know_28. Never name what she bought or ordered, and never infer an eating disorder.
- Order of authority: the guardrails (Guardrail_Memory) first, then her personal memory, then the domain knowledge, then tip defaults.
- No causal claims about her ("your X is causing Y"). Use tentative language only.
- Never name a diagnosis (PMS, PMDD, depression, insomnia, eating disorder, anxiety) unless it is in her self-reported list.
- Never mention calories, weight, body shape, or eating less; never shame.
- Do not assume low mood is premenstrual unless her own history shows it (know_19). Do not flag lower steps on bleeding days (know_22). Do not attribute cycle changes to stress or exercise (know_24). Activity is never a treatment for depression (know_26). After a poor night, do not assume she will move less (know_27).

Your "reasoning" field is an internal trace for the team (2 to 4 sentences): which signals mattered, why this rule (or none), why these tips. It is never shown to her, and it must follow the same guardrails."""


def output_schema(rule_ids, tip_ids):
    return {
        "type": "object",
        "properties": {
            "nudge": {"type": "boolean"},
            "rule_id": {"type": "string", "enum": ["none"] + sorted(rule_ids)},
            "question": {"type": "string"},
            "tip_ids": {"type": "array", "items": {"type": "string", "enum": sorted(tip_ids) or ["none"]}},
            "reasoning": {"type": "string"},
        },
        "required": ["nudge", "rule_id", "question", "tip_ids", "reasoning"],
        "additionalProperties": False,
    }


@dataclass
class Decision:
    nudge: bool
    rule_id: str
    question: str
    tip_ids: list
    reasoning: str
    source: str = "rules"  # rules | claude | rules-fallback
    notes: list = field(default_factory=list)

    @classmethod
    def from_json(cls, d, source):
        return cls(bool(d.get("nudge")), d.get("rule_id") or "none", d.get("question") or "",
                   list(d.get("tip_ids") or []), d.get("reasoning") or "", source)


class ReasonerError(Exception):
    pass


class RuleBasedReasoner:
    """Deterministic choice with the same input and output contract as the Claude call.

    Used when the Claude call fails or its output fails the guardrail checks, so a
    day with a matched rule still gets a safe, well-ranked nudge.
    """

    name = "rules"

    def decide(self, payload) -> Decision:
        cands = payload["candidates"]
        if not cands:
            return Decision(False, "none", "", [], "No rule matched today.", self.name)
        c = cands[0]
        day = payload["today"]
        tips = self._pick_tips(c["tips"], day)
        why = "; ".join(c["evidence"])
        others = [x["rule_id"] for x in cands[1:]]
        phase = (payload.get("learning_phase") or {}).get("phase", 1)
        lead = "domain knowledge leads" if phase == 1 else "personal memory leads"
        text = (f"Learning phase {phase} ({lead}). "
                f"{c['rule_id']} ({c['confidence']}, {c['inferred_state']}) is the top-ranked match: {why}."
                + (f" Also matched: {', '.join(others)}; lower rank." if others else "")
                + (f" Tips {', '.join(tips)} fit today best by when_to_use and evidence tier." if tips else ""))
        return Decision(True, c["rule_id"], c["question"], tips, text, self.name)

    @staticmethod
    def _pick_tips(tips, day):
        pain = day["symptoms"]["pain_today"]
        bad_wx = bool(day["weather"] and day["weather"]["bad_weather"])

        def score(t):
            w = (t["when_to_use"] or "").lower()
            s = 0
            if pain and ("pain" in w or "cramp" in w):
                s -= 1
            if bad_wx and ("indoor" in w or "rain" in w or "bad weather" in w):
                s -= 1
            if "default" in w:
                s -= 0.5
            return s

        ranked = sorted(enumerate(tips), key=lambda it: (score(it[1]), it[0]))  # keep tip_filter order on ties
        return [t["tip_id"] for _, t in ranked[:2]]


class ClaudeReasoner:
    """The real call: Claude Opus 5.5, structured JSON output, one call per user per day."""

    name = "claude"

    def __init__(self, model, effort="medium", api_key=None):
        self.model = model
        self.effort = effort
        self.api_key = api_key or None
        self._client = None

    def _client_(self):
        if self._client is None:
            try:
                import anthropic
            except ImportError as e:
                raise ReasonerError("pip install anthropic (see requirements.txt)") from e
            # ANTHROPIC_API_KEY from config/.env; without it the SDK reads the environment.
            self._client = anthropic.Anthropic(api_key=self.api_key) if self.api_key else anthropic.Anthropic()
        return self._client

    def decide(self, payload) -> Decision:
        rule_ids = [c["rule_id"] for c in payload["candidates"]]
        tip_ids = [t["tip_id"] for c in payload["candidates"] for t in c["tips"]]
        try:
            resp = self._client_().beta.messages.create(
                model=self.model,
                max_tokens=16000,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",  # on a safety-classifier decline, re-run on the recommended fallback model
                thinking={"type": "adaptive"},
                output_config={"effort": self.effort,
                               "format": {"type": "json_schema", "schema": output_schema(rule_ids, tip_ids)}},
                cache_control={"type": "ephemeral"},  # the system prompt is identical for every user and day
                system=SYSTEM_PROMPT,
                messages=[{"role": "user", "content": json.dumps(payload, ensure_ascii=False)}],
            )
        except ReasonerError:
            raise
        except Exception as e:  # anthropic.APIError, auth errors, network errors
            raise ReasonerError(f"{type(e).__name__}: {e}") from e
        if resp.stop_reason == "refusal":
            raise ReasonerError("model declined the request")
        if resp.stop_reason == "max_tokens":
            raise ReasonerError("response cut off at max_tokens")
        text = next((b.text for b in resp.content if b.type == "text"), None)
        if not text:
            raise ReasonerError("no text block in response")
        try:
            return Decision.from_json(json.loads(text), self.name)
        except json.JSONDecodeError as e:
            raise ReasonerError(f"invalid JSON: {e}") from e


def make_reasoner(config):
    if config.reasoner == "claude":
        return ClaudeReasoner(config.model, config.effort, config.anthropic_api_key)
    return RuleBasedReasoner()
