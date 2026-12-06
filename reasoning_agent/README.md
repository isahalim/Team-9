# reasoning_agent

One pass per user per day. Plain code does everything it can, and one Claude call
(Claude Opus 5.5) makes the judgment call. Every model output is checked in code
before she sees anything.

## Setup

```bash
pip install -r reasoning_agent/requirements.txt
cp reasoning_agent/.env.example reasoning_agent/.env   # then fill in the keys
```

`.env.example` lists every setting. The Anthropic key goes in `ANTHROPIC_API_KEY`
(placeholder: `your-anthropic-api-key-here`). The others are the CycleTune
backend URL and token, Plaid client ID and secret, and the WeatherKit key. Per-user
tokens (her Plaid access token and Gmail OAuth access token) are read from
`{CYCLETUNE_DATA_DIR}/tokens/{user_id}.json` until the real secret store exists.
Never commit `.env` or the data folder.

## Run

```bash
python -m reasoning_agent run --user-id user_123 --date 2026-12-06    # today's prompt, as JSON
python -m reasoning_agent answer --user-id user_123 --answer yes --tip tip_12
python -m unittest discover -s reasoning_agent/tests -t .             # tests (no network, no key)
```

From code: `ReasoningService().run_daily(user_id, day)` and `.handle_answer(user_id, day, answer, chosen_tip)`.
A scheduler calls `run_daily` once per user each morning; a Gmail receipt webhook can call it again
for the receipt-timed rules (know_11, know_16).

If the Claude call fails (network, refusal, output that fails the guardrails), the agent uses the
rule-based choice for that day and notes it in the plan. Set `CYCLETUNE_FALLBACK_TO_RULES=0` to make
failures raise instead. `CYCLETUNE_REASONER=rules` skips the Claude call entirely.

## Files

| File | What it does |
|---|---|
| `service.py`, `__main__.py` | The entry point. Builds one user's data streams from the API clients, runs the agent, stores the plan, and handles her answer. |
| `config.py`, `.env.example` | All settings from environment variables or `.env`: the Anthropic key and models, the API credentials, and the agreed behavior settings (nudge cap, cooldowns). |
| `clients/health_api.py` | The CycleTune backend: HealthKit samples the iOS app syncs (sleep, steps, symptoms, period flow), the in-app check-ins, and the onboarding profile. HealthKit has no server API, so the app uploads the raw samples. |
| `clients/plaid.py` | Card transactions from Plaid `/transactions/sync` (pages with the cursor, applies removals), sorted into caffeine, sweets, alcohol, groceries, food delivery. |
| `clients/gmail.py`, `receipt_parser.py` | Order receipts from the Gmail API. Each new email is parsed once by a small Claude call (`claude-haiku-5-5`, JSON-schema output) into restaurant, items and total. |
| `clients/weatherkit.py` | Daily weather from the Apple WeatherKit REST API (signed ES256 token). |
| `http_client.py` | JSON over HTTPS with retries (standard library only). |
| `streams.py` | The record types, the adapter interface `fetch(start, end)`, and `UserStreams` (everything the agent reads for one user). |
| `signals.py` | Today's signals and how they compare with her own baseline: last night's sleep vs her 14-night median, yesterday's steps vs her 28-day median, the 7-day step mean without bleeding days, recent check-ins, symptoms, food-order counts, and weather. It also rebuilds her period log with `tools/cycle_log.py` and her phase with `tools/cycle_phase.py`. |
| `rules.py` | Code before the model. It runs GR-SAFETY first, then the hard gates (opt-outs, eating-disorder flag, phase reliability, baseline data), then personal memory (mute, two recent "no" answers, cooldown), then each rule's two-signal trigger. Matches are ranked: escalation first. In learning phase 1 (her first cycle in the app), literature confidence comes next, then personal memory; in phase 2, personal memory comes before confidence. |
| `reasoner.py` | The single model call (`claude-opus-5-5`, adaptive thinking, JSON-schema output, server-side refusal fallback), plus `RuleBasedReasoner`, which has the same contract and is used when the call fails. |
| `observations.py` | Nudge wording. Each nudge opens with a short observation of her own data ("You slept about 1 hour less than usual last night."), then the fixed yes/no ask. Variants rotate per user, so a repeated nudge is worded differently. |
| `takeout.py` | Her takeout context from parsed receipts (restaurant, usual item, a lighter item, a sweet drink, a large size she has ordered) and the slot filling for food tips. A tip that needs a slot she has no data for is dropped. |
| `guardrails.py` | Code after the model. The rule must be one of today's matches, the question is always the fixed one, and the tips must belong to the rule and have passed the filter. The reasoning trace is scanned for diagnoses, causal claims, weight or calorie talk, and food or alcohol read as mood or stress. If any check fails, the rule-based decision is used. |
| `memory.py` | Personal memory interface plus an in-memory store and a JSON-file store. A teammate owns the real version. |
| `agent.py` | `ReasoningAgent.run_day()` and `.answer()`, which tie it all together. |
| `tests/` | Unit and integration tests. `tests/fake_api.py` answers like the real APIs from `tests/fixtures/user_maya.json` (one synthetic user's data in each API's own format), so the tests need no network or key. |

## How a day flows

1. Compute signals from data available by midday: last night's sleep, steps up to yesterday, purchases and check-ins up to yesterday, period flow up to today, and today's weather.
2. Match rules in code. If GR-SAFETY fires (3 check-ins in a row at mood 1, severe pain, bleeding for more than 8 days, or no period for 60+ days), that message is today's only prompt. The severe-pain message is shown once per pattern; after that, severe period pain gets know_04 tips (tips tagged `severe_pain_checkin` are still filtered out).
3. Pick the day's single prompt slot. The period question comes first, but only if no import (HealthKit or a wearable) is already logging her periods, and at most every 3 days (`cycle_log.should_ask_period_started`). Then a nudge, if a rule matched and the cap allows it: at most 3 nudges in 7 days, never two days in a row, with the know_06 escalation exempt. Then the check-in (`stress_mood_checkin.should_show_checkin`).
4. Pre-filter tips with `tools/tip_filter.py` for the top 3 matched rules. A rule with no tips left is dropped (know_06 and know_20 are exceptions).
5. Make one reasoner call with the signals, the ranked rules with their evidence, the filtered tips, background notes (know_02, know_05, know_17) and a personal-memory summary. The model can return "no nudge".
6. Post-check the decision. If it fails, use the deterministic choice. The question she sees is always rendered in code: an observation, then the fixed ask.
7. Handle her answer. Yes shows 2 tips, no shows nothing, and a yes to know_06 shows the clinician line. A yes to know_20 stores a confirmed stress week, which lets know_10 fire that week. Every answer and tip choice goes to personal memory. A missing answer is only kept in the nudge log.

Cost: the model is called only on days with a matched rule and a free slot, about 0.2 to 0.3 calls per user per day in testing.

## Still stubs

* **Personal memory and per-user tokens:** JSON files in `CYCLETUNE_DATA_DIR`. A teammate owns the real personal-memory store.
* **Menu lookup:** not built. Food tips only name items she has already ordered at that restaurant (see the pipeline below).
* **Gmail token refresh:** the client takes a current OAuth access token; refreshing it belongs to the auth service.

## Agreed behavior

- **One prompt a day**, in this order: safety message, period question, nudge, check-in.
- **Period question:** skipped when HealthKit or a wearable is already logging her periods; otherwise asked at most every 3 days.
- **Nudge cap:** at most 3 nudges in any 7 days, and never 2 days in a row. The know_06 escalation is exempt.
- **Severe-pain safety message:** shown once per pattern. After that, severe period pain gets cramp tips (tips tagged `severe_pain_checkin` stay filtered out).
- **Medium-confidence rules need a second signal**, such as a check-in or her own history. That includes know_13.
- **know_11 and know_16 use Gmail receipts,** which have times and items. Plaid has neither. The nudge goes out shortly after the receipt.
- **Food and spending, two stages.** Stage 1 (default): food orders are never read as stress; know_20 only asks a neutral question. Stage 2: after one full cycle of data (2 logged period starts, or 35 days if she doesn't log periods) and 2 yes answers to know_20 at least a week apart, her confirmed pattern goes into personal memory, know_28 nudges on it directly, and know_20 is no longer asked.
- **Learning phases.** Phase 1 is her first cycle in the app (fewer than 2 period starts logged in the app, or under 35 days if she doesn't log periods): patterns are inferred from the domain knowledge. Phase 2 is after that: personal memory leads, and when it conflicts with the domain knowledge, personal memory wins. GR-SAFETY, the eating-disorder block (know_21) and the wording rules apply in both phases. The model is told the phase in every call.
- **Tip evidence basis:** each tip in `tips.json` has `evidence_basis`. `direct_literature` means a cited study tested this kind of tip for the rule's situation. `adapted_literature` (all know_28 tips, each with `adapted_from`) means the technique is studied but not for her exact pattern, so the app presents it as based on her own pattern, never as "research suggests", and it needs expert sign-off before release.
- **Food tips use only her own orders.** Tips with `context_slots` (tip_67 to tip_72) fill in her most-ordered restaurant and items she has actually ordered there, from Gmail takeout receipts in the last 30 days. Naming only items she has bought there keeps the tip true to her and to that menu, with no menu lookup. If a slot can't be filled, the tip is dropped. Drinks are never used as her usual item.

## Receipt and menu pipeline (production plan)

There is still one reasoning agent and one Claude call per user per day. The receipt work runs as background jobs that prepare data before that call, the same way the other data streams do.

1. **Receipt parsing, one small call per new order email.** When a takeout email arrives, it becomes `{restaurant, items, time, total}` plus item tags (lighter, sweet drink, large size). Most takeout email comes from a few senders (DoorDash, Uber Eats, Grubhub, restaurant ordering systems), so a template parser per sender handles most of it. A small model such as Haiku, with a fixed output schema, handles the rest and does the item tagging.
2. **Menu lookup, later and only if needed.** One call with web search (or a menu API) per new restaurant, cached and shared by every user who orders there. It tags menu items the same way as step 1. This is needed only to suggest items she has never ordered.
3. **Tip matching stays in code.** Food tips have `{restaurant}`, `{usual_item}`, `{lighter_item}`, `{sweet_drink}` and `{large_item}` slots. Code fills them from her parsed receipts (and the cached menu, once it exists). A tip whose slots can't be filled is dropped for the day. The model never writes the food suggestion itself.

**Built so far:** step 1 (`clients/gmail.py` and `receipt_parser.py`) and step 3 (`takeout.py`). Step 2 is not built: a tip only names an item she has already ordered at that restaurant, so it is on that menu.
