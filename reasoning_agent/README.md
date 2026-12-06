# reasoning_agent

One pass per user per day. Plain code does everything it can, and one Claude call
(Claude Opus 5.5) makes the judgment call. Every model output is checked in code
before she sees anything.

```bash
python3 -m reasoning_agent.demo --persona maya                  # offline, no API key
python3 -m reasoning_agent.demo --persona denise --only-prompts # hide quiet days
python3 -m reasoning_agent.demo --persona maya --checkins all   # agent sees every simulated check-in
python3 -m reasoning_agent.demo --persona maya --live           # real Claude call (pip install anthropic)
python3 -m unittest discover -s reasoning_agent/tests -t .      # tests, standard library only
```

Live mode needs credentials: `ant auth login` or `ANTHROPIC_API_KEY`. You can also
set `CYCLETUNE_REASONER=claude` instead of passing `--live`. If the live call fails
(no key, network, refusal), the agent falls back to the mock and notes it in the
log. Set `CYCLETUNE_FALLBACK_TO_MOCK=0` to make failures raise instead.

## Files

| File | What it does |
|---|---|
| `streams.py` | The record types, the adapter interface `fetch(start, end)`, `UserStreams` (everything the agent can read for one user) and the parsed-receipt adapter. No persona code. To connect a real API, supply a live adapter. |
| `simulator/` | The simulated users, used only by `demo.py` and the tests. `personas.py` has the adapters that read `Persona-data-to-ingest/` and `simulator/mock_data/` into a `UserStreams`, as if they were HealthKit, Plaid, Gmail and WeatherKit. `user.py` plays the user: what she types at onboarding and how she taps on a nudge (from the persona's hidden ground truth). The agent never imports this package, and a test checks that. |
| `signals.py` | Today's signals and how they compare with her own baseline: last night's sleep vs her 14-night median, yesterday's steps vs her 28-day median, the 7-day step mean without bleeding days, recent check-ins, symptoms, food-order counts, and weather. It also rebuilds her period log with `tools/cycle_log.py` and her phase with `tools/cycle_phase.py`. |
| `rules.py` | Code before the model. It runs GR-SAFETY first, then the hard gates (opt-outs, eating-disorder flag, phase reliability, baseline data), then personal memory (mute, two recent "no" answers, cooldown), then each rule's two-signal trigger. Matches are ranked: escalation first. In learning phase 1 (her first cycle in the app), literature confidence comes next, then personal memory; in phase 2, personal memory comes before confidence. |
| `reasoner.py` | The single model call (`claude-opus-5-5`, adaptive thinking, JSON-schema output, server-side refusal fallback), plus `MockReasoner`, which has the same contract and runs offline. |
| `observations.py` | Nudge wording. Each nudge opens with a short observation of her own data ("You slept about 1 hour less than usual last night."), then the fixed yes/no ask. Code fills `observation_variants` from the knowledge file with rounded numbers. Variants rotate per user, so a repeated nudge is worded differently. If no variant can be filled, the plain question is used. |
| `takeout.py` | Her takeout context from Gmail receipts (restaurant, usual item, a lighter item, a sweet drink, a large size she has ordered) and the slot filling for food tips. A tip that needs a slot she has no data for is dropped. |
| `guardrails.py` | Code after the model. The rule must be one of today's matches, the question is always the fixed one, and the tips must belong to the rule and have passed the filter. The reasoning trace is scanned for diagnoses, causal claims, weight or calorie talk, and food or alcohol read as mood or stress. If any check fails, the mock's decision is used. |
| `memory.py` | Personal memory interface plus an in-memory stub and a JSON-file stub. A teammate owns the real version. |
| `agent.py` | `ReasoningAgent.run_day()` and `.answer()`, which tie it all together. |
| `demo.py` | Runs a simulated user day by day: builds her streams with `simulator/`, hands them to the agent, plays her tap and prints each prompt and the reasoning. |

## How a day flows

1. Compute signals from data available by midday: last night's sleep, steps up to yesterday, purchases and check-ins up to yesterday, period flow up to today, and today's weather.
2. Match rules in code. If GR-SAFETY fires (3 check-ins in a row at mood 1, severe pain, bleeding for more than 8 days, or no period for 60+ days), that message is today's only prompt. The severe-pain message is shown once per pattern; after that, severe period pain gets know_04 tips (tips tagged `severe_pain_checkin` are still filtered out).
3. Pick the day's single prompt slot. The period question comes first, but only if no import (HealthKit or a wearable) is already logging her periods, and at most every 3 days (`cycle_log.should_ask_period_started`). Then a nudge, if a rule matched and the cap allows it: at most 3 nudges in 7 days, never two days in a row, with the know_06 escalation exempt. Then the check-in (`stress_mood_checkin.should_show_checkin`).
4. Pre-filter tips with `tools/tip_filter.py` for the top 3 matched rules. A rule with no tips left is dropped (know_06 and know_20 are exceptions).
5. Make one reasoner call with the signals, the ranked rules with their evidence, the filtered tips, background notes (know_02, know_05, know_17) and a personal-memory summary. The model can return "no nudge".
6. Post-check the decision. If it fails, use the deterministic choice. The question she sees is always rendered in code: an observation, then the fixed ask.
7. Handle her answer. Yes shows 2 tips, no shows nothing, and a yes to know_06 shows the clinician line. A yes to know_20 stores a confirmed stress week, which lets know_10 fire that week. Every answer and tip choice goes to personal memory. A missing answer is only kept in the nudge log.

Cost: the model is called only on days with a matched rule and a free slot, about 0.2 to 0.3 calls per user per day for the two personas.

## What is mocked

* **Data:** all streams come from the synthetic persona files, read only by `simulator/`. The agent sees them only through `UserStreams`, as it would see live APIs. The hidden ground truth (`latent_ground_truth`, `cycle_ground_truth`) is read only by `simulator/user.py`, to play her.
* **Onboarding:** her last period start is the persona's first ground-truth cycle start, and her older history comes from the persona's `cycle_history_last_6` (treated as an imported period-app export).
* **Gmail receipts:** a small hand-made fixture, `simulator/mock_data/gmail_receipts.json` (coffee runs, a bakery cookie, a chocolate shop). Receipts have times and items, which Plaid lacks, so know_11 (sweet purchase) and know_16 (afternoon caffeine after a short night) can fire. They are event-driven: the nudge goes out 10 minutes after the receipt. In production the receipt webhook would trigger that run.
* **Personal memory:** an in-memory stub.
* **Reasoner:** `MockReasoner` by default. It picks the top-ranked rule and the 2 tips that best fit `when_to_use`.

## Agreed behavior

- **One prompt a day**, in this order: safety message, period question, nudge, check-in.
- **Period question:** skipped when HealthKit or a wearable is already logging her periods; otherwise asked at most every 3 days.
- **Nudge cap:** at most 3 nudges in any 7 days, and never 2 days in a row. The know_06 escalation is exempt.
- **Severe-pain safety message:** shown once per pattern. After that, severe period pain gets cramp tips (tips tagged `severe_pain_checkin` stay filtered out).
- **Medium-confidence rules need a second signal**, such as a check-in or her own history. That includes know_13.
- **know_11 and know_16 use Gmail receipts,** which have times and items. Plaid has neither. The nudge goes out shortly after the receipt.
- **Food and spending, two stages.** Stage 1 (default): food orders and spending are never read as stress; know_20 only asks a neutral question. Stage 2: after one full cycle of data (2 logged period starts, or 35 days if she doesn't log periods) and 2 yes answers to know_20 at least a week apart, her confirmed pattern goes into personal memory, know_28 nudges on it directly, and know_20 is no longer asked.
- **Learning phases.** Phase 1 is her first cycle in the app (fewer than 2 period starts logged in the app, or under 35 days if she doesn't log periods): patterns are inferred from the domain knowledge. Phase 2 is after that: personal memory leads, and when it conflicts with the domain knowledge, personal memory wins. GR-SAFETY, the eating-disorder block (know_21) and the wording rules apply in both phases. The model is told the phase in every call.
- **Tip evidence basis:** each tip in `tips.json` has `evidence_basis`. `direct_literature` means a cited study tested this kind of tip for the rule's situation. `adapted_literature` (all know_28 tips, each with `adapted_from`) means the technique is studied but not for her exact pattern, so the app presents it as based on her own pattern, never as "research suggests", and it needs expert sign-off before release.
- **Food tips use only her own orders.** Tips with `context_slots` (tip_67 to tip_72) fill in her most-ordered restaurant and items she has actually ordered there, from Gmail takeout receipts in the last 30 days. Naming only items she has bought there keeps the tip true to her and to that menu, with no menu lookup. If a slot can't be filled, the tip is dropped. Drinks are never used as her usual item. Preview: `python -m reasoning_agent.demo --persona maya --food-tips`.

## Receipt and menu pipeline (production plan)

There is still one reasoning agent and one Claude call per user per day. The receipt work runs as background jobs that prepare data before that call, the same way the other data streams do.

1. **Receipt parsing, one small call per new order email.** When a takeout email arrives, it becomes `{restaurant, items, time, total}` plus item tags (lighter, sweet drink, large size). Most takeout email comes from a few senders (DoorDash, Uber Eats, Grubhub, restaurant ordering systems), so a template parser per sender handles most of it. A small model such as Haiku, with a fixed output schema, handles the rest and does the item tagging.
2. **Menu lookup, later and only if needed.** One call with web search (or a menu API) per new restaurant, cached and shared by every user who orders there. It tags menu items the same way as step 1. This is needed only to suggest items she has never ordered.
3. **Tip matching stays in code.** Food tips have `{restaurant}`, `{usual_item}`, `{lighter_item}`, `{sweet_drink}` and `{large_item}` slots. Code fills them from her parsed receipts (and the cached menu, once it exists). A tip whose slots can't be filled is dropped for the day. The model never writes the food suggestion itself.

**Demo:** the mock receipts in `simulator/mock_data/gmail_receipts.json` are already structured, so step 1 is skipped. Step 2 is replaced by her own order history: a tip only names an item she has already ordered at that restaurant, so it is on that menu.
