# CycleTune

CycleTune helps women become more aware of their own menstrual health and take care of themselves through the cycle. It reads data she already produces, notices patterns that line up with her cycle, and offers a small, evidence-based suggestion at the right moment.

> CycleTune does not diagnose or treat any condition. When a pattern looks like something a clinician should see, it suggests talking to one.

**Demo:** TODO (add link)

## How it works

1. **Passive data streams.** Sleep, steps, purchases, wearable data and, optionally, Apple HealthKit. Period start dates come from onboarding, a one-tap "Has your period started?" prompt, or a HealthKit/wearable import.
2. **Reasoning agent.** It maps her data against **domain knowledge memory**: an expert-verified, literature-based set of rules plus guardrails.
3. **Nudge.** A simple yes/no pop-up.
   - **Yes** shows 2 tips for her to pick from.
   - **No** shows nothing.
   - **Escalation** shows a suggestion to see a clinician instead of tips.
4. **Feedback loop.** Her answers feed a **personal memory**, which overrides the general domain knowledge for her.
5. **Mood and stress check-in.** A separate 1 to 5 check-in. It runs daily in the late luteal phase and the first 2 period days, and twice a week otherwise. She never gets more than one prompt a day.

**Cost by design:** about one Claude call per user per day. Everything else (phase calculation, scheduling, filtering tips) runs in plain code.

## Repository structure

```
Team-9/
├── README.md
├── reasoning_agent/          # the reasoning agent: API clients, rule matching, daily Claude call, output check
├── Literature_Memory/        # domain knowledge memory: what the literature says
│   ├── reasoning_knowledge.json   # nudge rules, background rules, guardrails, safety (know_01 to know_27)
│   └── tips.json                  # tip library with evidence tiers and safety tags
├── Guardrail_Memory/         # the guardrails (GR): safety, protected patterns, nudge rules, tip screen
├── Personal_Memory/          # personal context (PC) template and examples; real users' files go in users/ (git-ignored)
├── tools/                    # deterministic code the pipeline calls (no Claude call)
│   ├── cycle_phase.py             # which cycle phase a day is in, and whether it's reliable
│   ├── cycle_log.py               # period start dates from onboarding, taps and HealthKit
│   ├── stress_mood_checkin.py     # when to show the 1 to 5 mood and stress check-in
│   └── tip_filter.py              # narrows a rule's tips to safe, suitable candidates
└── Persona-data-to-ingest/   # simulated users: Maya and Denise, 60 days of data each (fictional)
```

The split follows a standard agent layout. **Memory** holds what the agent knows: domain knowledge from the literature, and personal memory about her. **Tools** are deterministic functions the pipeline calls. **Data** feeds the agent's input streams. The **agent** does the reasoning and makes the one model call.

## Repository contents

| Path | Purpose |
|---|---|
| `Literature_Memory/reasoning_knowledge.json` | Domain knowledge: nudge rules, background rules, guardrails, nudge field categories and the phase glossary. Entries are numbered `know_01` to `know_27`; each keeps its old id (R01, G01, ...) in `previous_id`. |
| `Literature_Memory/tips.json` | Tip library for the agent: evidence tiers, wording rules and the tips. Each tip carries an evidence tier, safety tags and an `expert_verified` flag. |
| `tools/tip_filter.py` | Filters a rule's tips in code before the agent sees them: avoid_if flags, allergens and diet, outdoor tips in bad weather or dark, time available, expert verification (demo mode allowed), no repeats within 7 days, tier A over B over C, and the movement or food set for know_10. Holds the list of valid avoid_if flags. |
| `tools/cycle_log.py` | Collects and stores period start dates. Each entry has a `source` tag (`onboarding`, `user_tap`, `healthkit` or another wearable name) so HealthKit or wearable imports plug in, with de-duplication across sources. |
| `tools/cycle_phase.py` | Single source of truth for which cycle phase a day is in, plus whether the prediction is reliable enough to use. |
| `tools/stress_mood_checkin.py` | Decides whether to show the 1 to 5 mood and stress check-in today. |
| `reasoning_agent/` | The reasoning agent: API clients (HealthKit via the backend, Plaid, WeatherKit, Google Calendar), signals, rule matching, the daily Claude call and the check on its output. It reads Guardrail_Memory, Personal_Memory and Literature_Memory and keeps no rules of its own. See `reasoning_agent/README.md`. |
| `Persona-data-to-ingest/` | Simulated users. Two synthetic personas (`cyt-p01-maya`, `cyt-p02-denise`), each with a persona profile and 60 days of simulated user data, plus the iOS data collection tables (PDF). All data is fictional. |

## Getting started

The Python helpers in `tools/` are plain, deterministic code (no Claude call) and use only the standard library (Python 3.8+). Import them as `from tools.cycle_phase import get_phase`, or run one from the repo root:

```bash
python3 -m tools.stress_mood_checkin   # prints a sample check-in schedule for one cycle
```

Run the reasoning agent's tests (offline, no API key needed):

```bash
python3 -m unittest discover -s reasoning_agent/tests -t .
```

To run it for a user, see `reasoning_agent/README.md` (needs the API credentials in `reasoning_agent/.env`).

TODO: setup and run instructions for the app.

## Frontend

TODO: describe the app frontend and how to run it.

## Personal memory

TODO: personal memory is owned by a teammate. Describe how it is stored and how it overrides domain knowledge.

## Team

TODO: add team members and roles.

## License

TODO: choose a license.
