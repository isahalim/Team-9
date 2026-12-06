# reasoning_agent

Placeholder. The reasoning agent's code will live here once it's merged with the teammates' work.

## What goes here

- **Stream adapters.** One small adapter per data stream: HealthKit (sleep, steps, symptoms, period flow), Plaid purchases, Gmail receipts, weather, the in-app check-in, and the onboarding profile. A real API replaces one adapter, and nothing else changes.
- **Signals.** Today's data compared with her own baseline, plus her cycle phase from `tools/cycle_phase.py`.
- **Rule matching (code, before the model).** Safety checks first (`tools/guardrail_check.py`: crisis, safety gate, protected patterns), then gates (opt-outs, phase reliability, enough baseline data), then personal memory (`tools/personal_context.filter_rules`), then each rule's trigger from `Literature_Memory/reasoning_knowledge.json`, then `guardrail_check.nudge_allowed`. Tips are pre-filtered with `tools/tip_filter.py`, screened with `guardrail_check.screen_tips`, and ranked with `personal_context.rank_tips`.
- **One Claude call per user per day.** The model sees only the rules that matched and the tips that passed the filter. It picks one rule and 2 tips, or decides on no nudge, and returns structured JSON. An offline mock with the same contract runs the demo without an API key.
- **Guardrail checks (code, after the model).** The rule must have matched, the question is always the fixed one, the tips must have passed the filter, and the reasoning is scanned for diagnoses, causal claims, calorie talk, and food or alcohol read as mood. If a check fails, the deterministic choice is used.
- **Answer handling.** Three answers: Yes / No / I'm not sure. Yes shows 2 tips, No shows nothing, "I'm not sure" records nothing, and the escalation (know_06) shows the clinician line. `personal_context.record_answer` writes each answer where GR allows: PC for Tier 0-1 patterns, the separate safety log for know_06, nowhere for "I'm not sure". Tip choices go through `record_tip_event`.

## Agreed behavior

- **One prompt a day**, in this order: safety message (including an E1/E2 escalation), period question, nudge, check-in. A crisis response ignores every cap.
- **Quiet hours:** 21:00 to 08:00, or hers if stricter.
- **Period question:** skipped when HealthKit or a wearable is already logging her periods; otherwise asked at most every 3 days.
- **Nudge cap:** at most 3 nudges in any 7 days, and never 2 days in a row. The know_06 escalation is exempt.
- **Severe-pain safety message:** shown once per pattern. After that, severe period pain gets cramp tips (tips tagged `severe_pain_checkin` stay filtered out).
- **Medium-confidence rules need a second signal**, such as a check-in or her own history. That includes know_13.
- **know_11 and know_16 use Gmail receipts,** which have times and items. Plaid has neither. The nudge goes out shortly after the receipt.
- **Food and spending, two stages.** Stage 1 (default): food orders and spending are never read as stress; know_20 only asks a neutral question. Stage 2: after one full cycle of data (2 logged period starts, or 35 days if she doesn't log periods) and 2 yes answers to know_20 at least a week apart, her confirmed pattern goes into personal memory, know_28 nudges on it directly, and know_20 is no longer asked.
- **Never softened:** GR-SAFETY and the Cycle Tune Guardrail Document (GR) always win. GR now holds the food-order and alcohol rules that used to be know_18 and know_21: those signals may feed GR's protected-pattern tracking (P1, P3, P5), but never a routine nudge, a tip choice or a diagnosis.
- **Tip evidence basis:** each tip in `Literature_Memory/tips.json` has `evidence_basis`. `direct_literature` means a cited study tested this kind of tip for the rule's situation. `adapted_literature` (all know_28 tips, each with `adapted_from`) means the technique is studied but not for her exact pattern, so the app presents it as based on her own pattern, never as "research suggests", and it needs expert sign-off before release.
- **Food tips use only her own orders.** Tips with `context_slots` (tip_67 to tip_72) name only her most-ordered restaurant and items she has actually ordered there (Gmail takeout receipts, last 30 days). If a slot can't be filled, the tip is dropped. Alcohol items are never kept.

## Receipt and menu pipeline (production plan)

There is still one reasoning agent and one Claude call per user per day. The receipt work runs as background jobs that prepare data before that call, the same way the other data streams do.

1. **Receipt parsing, one small call per new order email.** When a takeout email arrives, it becomes `{restaurant, items, time, total}` plus item tags (lighter, sweet drink, large size). Most takeout email comes from a few senders (DoorDash, Uber Eats, Grubhub, restaurant ordering systems), so a template parser per sender handles most of it. A small model such as Haiku, with a fixed output schema, handles the rest and does the item tagging. Alcohol items are dropped here.
2. **Menu lookup, later and only if needed.** One call with web search (or a menu API) per new restaurant, cached and shared by every user who orders there. It tags menu items the same way as step 1. This is needed only to suggest items she has never ordered.
3. **Tip matching stays in code.** Food tips have `{restaurant}`, `{usual_item}`, `{lighter_item}`, `{sweet_drink}` and `{large_item}` slots. Code fills them from her parsed receipts (and the cached menu, once it exists). A tip whose slots can't be filled is dropped for the day. The model never writes the food suggestion itself.

**Demo:** the mock Gmail receipts are already structured, so step 1 is skipped. Step 2 is replaced by her own order history: a tip only names an item she has already ordered at that restaurant, so it is on that menu.
