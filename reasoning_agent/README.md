# reasoning_agent

Placeholder. The reasoning agent's code will live here once it's merged with the teammates' work.

## What goes here

- **Stream adapters.** One small adapter per data stream: HealthKit (sleep, steps, symptoms, period flow), Plaid purchases, Gmail receipts, weather, the in-app check-in, and the onboarding profile. A real API replaces one adapter, and nothing else changes.
- **Signals.** Today's data compared with her own baseline, plus her cycle phase from `tools/cycle_phase.py`.
- **Rule matching (code, before the model).** Safety checks first, then gates (opt-outs, phase reliability, enough baseline data), then personal memory, then each rule's trigger from `Literature_Memory/reasoning_knowledge.json`. Tips are pre-filtered with `tools/tip_filter.py`.
- **One Claude call per user per day.** The model sees only the rules that matched and the tips that passed the filter. It picks one rule and 2 tips, or decides on no nudge, and returns structured JSON. An offline mock with the same contract runs the demo without an API key.
- **Guardrail checks (code, after the model).** The rule must have matched, the question is always the fixed one, the tips must have passed the filter, and the reasoning is scanned for diagnoses, causal claims, calorie talk, and food or alcohol read as mood. If a check fails, the deterministic choice is used.
- **Answer handling.** Yes shows 2 tips, no shows nothing, and the escalation (know_06) shows the clinician line. Every answer and tip choice is logged to personal memory.

## Agreed behavior

- **One prompt a day**, in this order: safety message, period question, nudge, check-in.
- **Period question:** skipped when HealthKit or a wearable is already logging her periods; otherwise asked at most every 3 days.
- **Nudge cap:** at most 3 nudges in any 7 days, and never 2 days in a row. The know_06 escalation is exempt.
- **Severe-pain safety message:** shown once per pattern. After that, severe period pain gets cramp tips (tips tagged `severe_pain_checkin` stay filtered out).
- **Medium-confidence rules need a second signal**, such as a check-in or her own history. That includes know_13.
- **know_11 and know_16 use Gmail receipts,** which have times and items. Plaid has neither. The nudge goes out shortly after the receipt.
