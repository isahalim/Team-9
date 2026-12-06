# Flowy

**Flowy is a personal health agent for menstrual health and stress coping.** It is neither just a period tracker or a AI chatbot to answer health questions. Flowy learns how period cycle and everyday behavior of the user relate to stress, checks in at the right moment, offers a small evidence-based tip, and remembers what actually helps. Over time Flowly learn from user patterns and provide personalized advice.

> Flowy does not diagnose or treat any condition. When a pattern looks like something a clinician should see, it suggests talking to one.

**Demo:** TODO (add link)

## What makes Flowy an agent

- **It notices.** Flowy reads data she already produces (sleep, activity, screen time, purchases and food orders, wearables, optionally Apple HealthKit) and lines it up with her cycle phase. It looks for behavior patterns that tend to help or worsen stress before and during her period.
- **It asks before it assumes.** When a stress-related pattern shows up, Flowy sends one short check-in instead of drawing a conclusion. Her answer decides what happens next.
- **It personalizes.** Every answer, tip choice and reflection goes into her **personal context** (`Personal_Memory/`). Flowy blends that with expert, literature-based knowledge (`Literature_Memory/`), and her own experience wins where the two disagree about what is relevant to her.
- **It stays safe.** A separate **guardrail document** (`Guardrail_Memory/`) always outranks both her personal context and the literature. It decides what Flowy may say, record or suggest.
- **It teaches.** Tips explain the why in plain language, and the end-of-cycle reflection helps her see what made her less stressed, building her own self-care literacy.
- **It stays light.** At most one prompt a day, at most 3 nudges in any 7 days, never 2 days in a row, and quiet hours from 21:00 to 08:00. Ratings and deeper questions wait for the end-of-cycle reflection.

## How it works

1. **Passive data streams.** Sleep, steps, purchases, wearable data and, optionally, Apple HealthKit. Period start dates come from onboarding, a one-tap "Has your period started?" prompt, or a HealthKit/wearable import.
2. **Reasoning agent.** It maps her data against **domain knowledge memory** (an expert-verified, literature-based set of rules) and her **personal context**, with the **guardrails** checked first.
3. **Check-in nudge.** A simple pop-up with three answers: Yes / No / I'm not sure. Stress patterns (know_10, know_20, know_28) ask one shared stress question; symptom and mood patterns keep their own question.
   - **Yes** shows 2 tips for her to pick from. Tips she picks are saved and reused; tips she keeps skipping are retired.
   - **No** shows nothing. For a stress pattern it is noted in her personal context as "not stress for her here", unless the guardrails protect that pattern.
   - **I'm not sure** records nothing.
   - **Escalation** shows a suggestion to see a clinician instead of tips.
4. **Feedback loop.** Her answers feed her **personal context**, which overrides the general domain knowledge for her, but never the **guardrails**. Tip ratings and "how related is this to your stress?" are asked once, in the end-of-cycle reflection, not daily. She can also add her own tips there, screened by the guardrails.
5. **Mood and stress check-in.** A separate 1 to 5 check-in. It runs daily in the late luteal phase and the first 2 period days, and twice a week otherwise. She never gets more than one prompt a day.

**Cost by design:** about one Claude call per user per day. Everything else (phase calculation, scheduling, safety checks, filtering and ranking tips) runs in plain code.

## Repository structure

```
Team-9/
├── README.md
├── reasoning_agent/          # the personal health agent: API clients, rule matching, daily Claude call, output check
├── Literature_Memory/        # domain knowledge memory: what the literature says
│   ├── reasoning_knowledge.json   # nudge rules, background rules, guardrails, safety (know_01 to know_28; know_18 and know_21 moved to GR)
│   └── tips.json                  # tip library with evidence tiers and safety tags
├── Guardrail_Memory/         # safety rules (GR): always outrank personal memory and the literature
│   ├── guardrails.json            # what code reads: tiers, protected patterns P1-P8, never-suggest N1-N8, crisis, nudge rules R1-R10
│   └── GUARDRAILS.md              # the full GR document (snapshot of the Claude Doc)
├── Personal_Memory/          # personal context (PC): her profile, preferences, overrides, tip history, reflections
│   ├── personal_context.template.json  # blank PC for a new user
│   ├── PERSONAL_CONTEXT.md        # the PC rules (snapshot of the Claude Doc)
│   └── examples/pc_cyt-p01-maya.json   # Maya's PC after her 60 synthetic days
├── tools/                    # deterministic code the pipeline calls (no Claude call)
│   ├── cycle_phase.py             # which cycle phase a day is in, and whether it's reliable
│   ├── cycle_log.py               # period start dates from onboarding, taps and HealthKit
│   ├── stress_mood_checkin.py     # when to show the 1 to 5 mood and stress check-in
│   ├── tip_filter.py              # narrows a rule's tips to safe, suitable candidates
│   ├── guardrail_check.py         # GR checks: crisis, safety gate, protected patterns, nudge caps, tip screen
│   └── personal_context.py        # reads and writes PC by its rules; demo runs Maya through the daily flow
└── Persona-data-to-ingest/   # simulated users: Maya and Denise, 60 days of data each (fictional)
```

The split follows a standard agent layout. **Memory** holds what the agent knows: domain knowledge from the literature, and personal memory about her. **Tools** are deterministic functions the pipeline calls. **Data** feeds the agent's input streams. The **agent** does the reasoning and makes the one model call. Guardrails sit above all of it.

## Repository contents

| Path | Purpose |
|---|---|
| `Literature_Memory/reasoning_knowledge.json` | Domain knowledge: nudge rules, background rules, guardrails, nudge field categories and the phase glossary. Entries are numbered `know_01` to `know_28`; each keeps its old id (R01, G01, ...) in `previous_id`. The food-order and alcohol guardrails (know_18, know_21) were removed; those safety rules now live in the Flowy Guardrail Document (GR). |
| `Literature_Memory/tips.json` | Tip library for the agent: evidence tiers, wording rules and the tips. Each tip carries an evidence tier, safety tags and an `expert_verified` flag. |
| `tools/tip_filter.py` | Filters a rule's tips in code before the agent sees them: avoid_if flags, allergens and diet, outdoor tips in bad weather or dark, time available, expert verification (demo mode allowed), no repeats within 7 days, tier A over B over C, and the movement or food set for know_10. Holds the list of valid avoid_if flags. |
| `tools/cycle_log.py` | Collects and stores period start dates. Each entry has a `source` tag (`onboarding`, `user_tap`, `healthkit` or another wearable name) so HealthKit or wearable imports plug in, with de-duplication across sources. |
| `tools/cycle_phase.py` | Single source of truth for which cycle phase a day is in, plus whether the prediction is reliable enough to use. |
| `tools/stress_mood_checkin.py` | Decides whether to show the 1 to 5 mood and stress check-in today. |
| `Guardrail_Memory/guardrails.json` | The Flowy Guardrail Document (GR) as data. Safety tiers 0-3 for every know_ rule and tip, protected patterns P1-P8 with the E0-E3 escalation ladder, never-suggest tips N1-N8, crisis signals and resources, nudge rules R1-R10 (Team-9 limits: 1 prompt a day, 3 nudges in 7 days, never 2 days in a row, quiet 21:00-08:00), and the privacy rules. All thresholds are drafts awaiting clinician review. |
| `Guardrail_Memory/GUARDRAILS.md` | The full GR text. The Claude Doc is the source; this is a snapshot. |
| `tools/guardrail_check.py` | Enforces GR in code: `crisis_check`, `safety_gate`, `track_protected` (writes the separate safety log), `nudge_allowed`, `screen_tips` (runs after `tip_filter`), `screen_user_tip`, and `record_route` (where an answer may be written). |
| `Personal_Memory/personal_context.template.json` | Blank personal context (PC) for one user, JSON form of the YAML in `PERSONAL_CONTEXT.md`. |
| `Personal_Memory/PERSONAL_CONTEXT.md` | PC rules: what each section holds, when it changes, and how overrides, tip retirement and the reflection work. |
| `tools/personal_context.py` | Writes PC only through its rules: cycle state, check-in scores, answers and overrides (pending, confirmed, deleted), the know_20 to know_28 food stage, tip ranking and retirement, and the end-of-cycle reflection. `python3 -m tools.personal_context` runs a rule self-check and replays Maya's 60 days. |
| `reasoning_agent/` | The reasoning agent: API clients (HealthKit via the backend, Plaid, WeatherKit, Google Calendar), signals, rule matching, the daily Claude call and the check on its output. It runs the daily flow below through `tools/guardrail_check.py` and `tools/personal_context.py`, and keeps no rules of its own. Real users' PC files go in `Personal_Memory/users/`, which git ignores. See `reasoning_agent/README.md`. |
| `Persona-data-to-ingest/` | Simulated users. Two synthetic personas (`cyt-p01-maya`, `cyt-p02-denise`), each with a persona profile and 60 days of simulated user data, plus the iOS data collection tables (PDF). All data is fictional. The data files still use the product's earlier working name, CycleTune, in schema names and field keys such as `cycletune_checkin`; these are data identifiers, so the code reads them as they are. |

## Getting started

The Python helpers in `tools/` are plain, deterministic code (no Claude call) and use only the standard library (Python 3.8+). Import them as `from tools.cycle_phase import get_phase`, or run one from the repo root:

```bash
python3 -m tools.stress_mood_checkin   # prints a sample check-in schedule for one cycle
python3 -m tools.guardrail_check       # shows where answers go and screens two user-written tips
python3 -m tools.personal_context      # rule self-check, then Maya's 60 days through the daily flow (--save rewrites the example PC)
```

Run the reasoning agent's tests (offline, no API key needed):

```bash
python3 -m unittest discover -s reasoning_agent/tests -t .
```

To run it for a user, see `reasoning_agent/README.md` (needs the API credentials in `reasoning_agent/.env`).

TODO: setup and run instructions for the app.

## Frontend

TODO: describe the app frontend and how to run it.

## Personal memory and guardrails

Precedence, highest first: **guardrails (GR) → her personal context (PC) → literature → tip defaults.** Her answers can change what is *relevant* to her, never what is *safe*.

Daily flow, all in code before the one Claude call:

1. `personal_context.update_cycle_state` (phase from `cycle_phase`) and `add_checkin` (1-5 scores).
2. `guardrail_check.crisis_check` on anything she types, then `safety_gate` (crisis pause, her pause, 3 days of mood 1/5) and `track_protected` (P1-P8 into the safety log, which is kept apart from PC).
3. Rules that fired go through `personal_context.filter_rules` (drops patterns she has settled, phase-only rules when the phase isn't reliable, and applies the food stage), then `guardrail_check.nudge_allowed`.
4. Her answer goes to `personal_context.record_answer`, which asks `guardrail_check.record_route` where it may be written: a No to a stress pattern makes a pending override, know_06 (Tier 2) answers go to the safety log, "I'm not sure" writes nothing.
5. After a Yes: `tip_filter.filter_tips` (with `personal_context.filter_profile`, which passes her retired tips) → `guardrail_check.screen_tips` → `personal_context.rank_tips` (2 tips: a past winner and one she hasn't tried) → `record_tip_event`.
6. At the end of each cycle: `build_reflection` (at most 5 items, plus the tips she was shown but didn't pick) and `apply_reflection`, which merges the feedback into PC: an overall cycle rating (1-5), helpful / neutral / not helpful ratings for tips she picked or tried anyway, pattern levels, and her own tips after GR screening. Next cycle, tips rated helpful are ranked first; not helpful counts toward retiring a tip; her own tips (`own_tip_candidates`) are screened by GR again and ranked like any other tip.

## Team

TODO: add team members and roles.

## License

TODO: choose a license.
