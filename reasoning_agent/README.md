# reasoning_agent

One pass per user per day. Plain code does everything it can, and one Claude call
(Claude Opus 5.5) makes the judgment call. Every model output is checked in code
before she sees anything.

The agent keeps no rules or memory of its own. It reads three folders in this repo:

| Folder | What the agent takes from it | Read and written through |
|---|---|---|
| `Guardrail_Memory/` | Every guardrail: GR-SAFETY, protected patterns and escalation, nudge rules R1-R10, the tip screen, answer routing, word lists | `tools/guardrail_check.py` |
| `Personal_Memory/` | Her Personal Context (PC): cycle state, answers, overrides, food stage, tip history | `tools/personal_context.py` |
| `Literature_Memory/` | The rules (`reasoning_knowledge.json`), the tips (`tips.json`) and all nudge wording | `knowledge.py`, `tools/tip_filter.py` |

Order of authority, from `guardrails.json`: GR, then her PC, then the literature, then tip defaults.

## Setup

```bash
pip install -r reasoning_agent/requirements.txt
cp reasoning_agent/.env.example reasoning_agent/.env   # then fill in the keys
```

`.env.example` lists every setting. The Anthropic key goes in `ANTHROPIC_API_KEY`
(placeholder: `your-anthropic-api-key-here`). The others are the Flowy backend URL
and token, the Plaid client ID and secret, and the WeatherKit key. Per-user tokens (her
Plaid access token and Google Calendar OAuth token) are read from
`{CYCLETUNE_DATA_DIR}/tokens/{user_id}.json` until the real secret store exists.
Never commit `.env` or the data folder.

## Where her personal memory is saved

Each real user's memory is saved in `Personal_Memory/users/`:

```
Personal_Memory/users/{user_id}.json              her PC (shaped like personal_context.template.json)
Personal_Memory/users/{user_id}.safety_log.json   protected patterns, escalations, know_06 answers (never PC, per GR)
Personal_Memory/users/{user_id}.deliveries.json   which prompt went out on which day (for the caps and wording rotation)
```

`Personal_Memory/users/` is in `.gitignore`, so no one's health data is ever pushed to
GitHub. The example persona files in `Personal_Memory/examples/` stay in the repo. Set
`CYCLETUNE_PERSONAL_MEMORY_DIR` to keep the files somewhere else (for example the real
database's export folder).

## Run

```bash
python -m reasoning_agent run --user-id user_123 --date 2026-12-06    # today's prompt, as JSON
python -m reasoning_agent answer --user-id user_123 --answer yes --tip tip_12
python -m unittest discover -s reasoning_agent/tests -t .             # tests (no network, no key)
```

From code: `ReasoningService().run_daily(user_id, day)` and `.handle_answer(user_id, day, answer, chosen_tip)`.
`answer` is `yes`, `no`, `not_sure` or `None` (she didn't answer). A scheduler calls `run_daily`
once per user each morning.

If the Claude call fails (network, refusal, output that fails the checks), the agent uses the
rule-based choice for that day and notes it in the plan. Set `CYCLETUNE_FALLBACK_TO_RULES=0` to make
failures raise instead. `CYCLETUNE_REASONER=rules` skips the Claude call entirely.

## Data sources

From the persona source catalog in `Persona-data-to-ingest/`:

| Source | Client | Used for |
|---|---|---|
| HealthKit (on-device, synced by the iOS app) | `clients/health_api.py` | Sleep, steps, symptoms, period flow |
| Flowy check-ins and onboarding | `clients/health_api.py` | Mood and stress scores, profile |
| Plaid transactions | `clients/plaid.py` | Merchant name, amount, date, sometimes the time. No item lists. |
| WeatherKit | `clients/weatherkit.py` | Bad weather and overcast days |
| Google Calendar (`calendar.readonly`) | `clients/google_calendar.py` | Busy times only, to move the nudge out of a meeting |

Gmail receipts are not used (the catalog marks them "not used"), and DoorDash / Uber Eats have
no API. So:

- **Food tips are generic** (tip_67 to tip_72). They never name a restaurant or an item. Plaid's
  merchant name is used only to sort a purchase into a category, never in her text (GR content rule).
- **know_11 and know_16 fire less often.** They need the purchase time, and Plaid's
  `authorized_datetime` is often null. When Plaid has it, it is converted from UTC to her time zone
  and the nudge goes out 10 minutes after the purchase.
- **Frequent alcohol purchases (know_29).** Alcohol purchases on 3 or more days in a week (and at least twice her usual, once she has 4 weeks of data) bring one stress question, at most every 14 days: "Drinks have shown up more often than usual this week. Has it been a stressful stretch?" It never says how much, where or what. A Yes shows 2 cut-back tips adapted from NIAAA Rethinking Drinking (tip_73 to tip_78) and the SAMHSA helpline. The threshold, wording and tips need clinician review.
- **Google Calendar is not used by any knowledge rule.** It only moves the nudge: if her preferred
  time falls inside a busy event, the nudge moves to the end of that event, unless that would be in
  quiet hours. Only start and end times are kept, never titles, attendees or locations.

## Folder layout

```
reasoning_agent/
├── README.md
├── requirements.txt          # anthropic, pyjwt[crypto]
├── .env.example              # every setting, with placeholders (copy to .env)
├── __main__.py               # command line: run / answer
├── service.py                # entry point: builds her data streams, runs the agent, stores the plan
├── config.py                 # settings from the environment
├── agent.py                  # run_day() and answer(): the daily flow below
├── signals.py                # her data vs her own baseline
├── rules.py                  # literature rules in code: medical safety, gates, triggers, ranking
├── reasoner.py               # the one Claude call, plus the rule-based fallback
├── guardrails.py             # Guardrail_Memory through tools/guardrail_check.py, and the output check
├── memory.py                 # Personal_Memory/users/ through tools/personal_context.py
├── knowledge.py              # loads Literature_Memory
├── observations.py           # fills the observation that opens each nudge
├── streams.py                # record types and the adapter interface
├── http_client.py            # JSON over HTTPS with retries
├── clients/
│   ├── health_api.py         # Flowy backend: HealthKit samples, check-ins, profile
│   ├── plaid.py              # card transactions
│   ├── weatherkit.py         # daily weather
│   └── google_calendar.py    # busy times only
└── tests/                    # no network or key needed
    ├── fake_api.py           # answers like the real APIs
    ├── fixtures/user_maya.json
    └── test_*.py
```

## Files

| File | What it does |
|---|---|
| `service.py`, `__main__.py` | The entry point. Builds one user's data streams from the API clients, runs the agent, stores the plan, and handles her answer. |
| `config.py`, `.env.example` | Settings from environment variables or `.env`: the Anthropic key and model, the API credentials, cooldowns and the period-question interval. The nudge caps are not here: they are GR rules. |
| `clients/` | One client per data source (table above). Each turns its API's format into the plain records in `streams.py`. |
| `http_client.py` | JSON over HTTPS with retries (standard library only). |
| `streams.py` | The record types, the adapter interface `fetch(start, end)`, and `UserStreams` (everything the agent reads for one user). |
| `signals.py` | Today's signals against her own baseline: sleep vs her 14-night median, steps vs her 28-day median, check-ins, symptoms, food-order counts, timed purchases, weather, calendar busy times, and nights under 4 hours (GR protected pattern P4). It rebuilds her period log with `tools/cycle_log.py` and her phase with `tools/cycle_phase.py`. |
| `rules.py` | The literature rules in code: medical safety (severe pain, long bleeding, missed periods), hard gates (opt-outs, eating-disorder flag, phase reliability, baseline data), a per-rule cooldown, and each rule's two-signal trigger. Matches are ranked: escalation first, then literature confidence and her yes rate, in the order her learning phase sets. |
| `memory.py` | Finds, loads and saves her files in `Personal_Memory/users/`. Every PC read and write goes through `tools/personal_context.py`. |
| `guardrails.py` | Loads `guardrails.json` once and passes it to `tools/guardrail_check.py`. Its own code is only the check on Claude's output (below). |
| `reasoner.py` | The single model call (`claude-opus-5-5`, adaptive thinking, JSON-schema output, server-side refusal fallback), plus `RuleBasedReasoner`, which has the same contract and is used when the call fails. |
| `observations.py` | Fills the observation that opens each nudge ("You slept about 1 hour less than usual last night.") from her signals. All wording, including the phrases, is in `reasoning_knowledge.json`. |
| `agent.py` | `ReasoningAgent.run_day()` and `.answer()`, which tie it all together. |
| `tests/` | Unit and integration tests. `tests/fake_api.py` answers like the real APIs from `tests/fixtures/user_maya.json`, so the tests need no network or key. |

## How a day flows

```
 data streams ──► signals ──► her PC updated (cycle state, check-ins)
                                   │
                    GR safety gate ┤ stop: support message, or nothing
            GR protected patterns  ┤ E1/E2: escalation message
         literature rules (code)   ┤ medical safety message
                 period question   ┤
                                   ▼
        PC filter ──► GR nudge rules ──► tips: tip_filter ► GR screen ► PC weights
                                   │
                                   ▼
                 one Claude call (rule-based fallback)
                                   │
                                   ▼
                 output check ──► today's one prompt ──► her answer ──► PC / safety log
```

GR's check order is crisis, safety gate, protected patterns, nudge rules, tip screen, language.
At most one prompt a day (GR R1).

1. **Signals** from data available by midday.
2. **Her PC** is loaded (or created from onboarding the first time). Today's cycle state and the last week's check-in scores are written to it.
3. **GR safety gate** (`safety_gate`): a crisis in the last 72 hours, her own pause, or mood 1/5 three days in a row stops everything. Low mood shows the support message.
4. **GR protected patterns** (`track_protected`): occurrences are logged quietly to the safety log. At E1 or E2 the escalation message is today's prompt.
5. **Literature rules** (`rules.py`): medical safety first, then gates, cooldown and triggers.
6. **Period question**, if no import (HealthKit) is logging her periods, at most every 3 days.
7. **PC filter** (`filter_rules`): her confirmed overrides, "only sometimes", and the food stage.
8. **GR nudge rules** (`nudge_allowed`) for each candidate at its delivery time: quiet hours (hers and 21:00-08:00), 3 nudges in 7 days, never two days in a row, ignored nudges, E2, severe pain on period days 1-2. know_06 is exempt from the weekly cap.
9. **Tips**: `tools/tip_filter.py`, then GR `screen_tips`, then sorted by her PC tip weights. A rule with no tips left is dropped (know_06 and know_20 are exceptions).
10. **One reasoner call** with the signals, the ranked rules and evidence, the tips, background notes, her learning phase and a summary of her PC. The model can return "no nudge".
11. **Check the output** (`guardrails.check_decision`). If it fails, use the rule-based choice.
12. **Her answer** (`answer()`). Where it is written is GR's call (`record_route`):
    - **Yes** shows 2 tips (know_06 shows the clinician line instead; know_20 shows none). Tip picks and skips go to PC tip history.
    - **No** to a stress pattern (know_10, know_20, know_28) can become a PC override. A No to any other rule is a dated answer only ("not today").
    - **I'm not sure** records nothing.
    - **No answer** only counts toward nudge fatigue.
    - **know_06** answers go to the safety log, never PC.

Cost: the model is called only on days with a matched rule and a free slot, about 0.2 to 0.3 calls per user per day in testing.

## The check on Claude's output

The text she sees is only the fixed question, vetted tip texts, or GR's support and escalation lines.
None of it is generated. Claude picks the rule and the tips. Code checks that:

- the rule is one of today's matches and the tips belong to it and passed the filters (missing tip slots are filled from the filtered list)
- the question is the code-rendered one
- the reasoning trace has no GR N8 diagnosis (unless self-reported), N2 weight or calorie words, N7 dismissive phrases, or causal claims
- mood and stress rules don't read food, alcohol or purchases as mood (GR N1, N6 and purchase words)
- low mood isn't read as premenstrual before she has confirmed that pattern (know_19)

The word lists are GR `never_suggest` plus `global_policy.reasoning_check` in `reasoning_knowledge.json`.

## Agreed behavior

- **Food pattern, two stages,** kept in her PC (`food_pattern`). Stage 1: know_20 asks a neutral stress question. Stage 2 starts after her second logged period start and 2 yes answers to know_20 at least a week apart. Then know_28 nudges on it and know_20 is no longer asked.
- **Learning phases.** Phase 1 is her first cycle in the app (fewer than 2 period starts logged in the app, or under 35 days if she doesn't log periods): the literature leads. Phase 2: her personal memory leads. GR applies in both phases. The model is told the phase in every call.
- **Severe-pain safety message:** shown once per pattern. On period days 1 and 2 with severe pain, GR R10 allows no detection nudges.
- **Medium-confidence rules need a second signal**, such as a check-in or her own history.
- **Tip evidence basis:** `direct_literature` means a cited study tested this kind of tip for the rule's situation. `adapted_literature` (all know_28 tips) means the technique is studied but not for her exact pattern, so the app never says "research suggests", and it needs expert sign-off before release.

## Still stubs

- **Per-user tokens and daily plans:** JSON files in `CYCLETUNE_DATA_DIR` until the real secret store and database exist.
- **Personal memory:** JSON files in `Personal_Memory/users/` until the real database exists.
- **Google Calendar token refresh:** the client takes a current OAuth access token; refreshing it belongs to the auth service.
- **Crisis screening of free text** (`crisis_check`) runs where she types, in the app. The agent only reads the resulting pause from the safety log.

## Open questions

- **know_29 (drinking):** threshold, wording and tips are drafts that need clinician review. GR's guardrails were changed to allow it (content rules 1 and 4, N1); Jenn should review that change.

- **tip_70** ("a regular size may hit the spot just as well as a large") may conflict with know_28's "never eating less".
- **GR `privacy.food_tip_exception`** (tip_67 to tip_72) is no longer needed: the food tips are generic now.
- **GR R10** blocks know_04 cramp-tip nudges on period days 1 and 2 when severe pain is logged. Comfort tips are on request only.
- **Food stage without period logs:** the knowledge file allows stage 2 after 35 days for people who don't log periods; `tools/personal_context.py` needs 2 logged period starts.
- **Setting names** still start with `CYCLETUNE_` from the product's earlier name.
