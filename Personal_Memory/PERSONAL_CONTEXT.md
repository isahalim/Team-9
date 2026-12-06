# Flowy: Personal Context Template

> **Snapshot of the PC Claude Doc** (https://claude.ai/artifact/GF5xsAH6zHSHXVPftj7A8D), exported 2026-12-06. The doc is the source for the wording; `Personal_Memory/personal_context.template.json` is what code reads and `tools/personal_context.py` enforces it. If they disagree, fix the JSON and the doc together.

> The repo keeps the template as JSON (standard library only, no YAML parser). The YAML below and the JSON template have the same fields; the JSON adds `pattern_answers` (dated Yes/No for symptom and mood rules) and the filter fields `flags`, `allergies`, `avoided_foods`, `diet`, plus `nudges_per_week_max` and `thumbs_down_in_a_row`.

2026-12-06 · Jenn Ji

## Purpose

The Personal Context (PC) is one per-user document that tells the Flowy agent who this person is, what they want, and what the system has learned about their stress. The agent reads it before every detection, nudge, tip, and reflection, and writes to it only through the rules below.

PC works alongside three other sources. It never replaces them.

| Source | What it holds | Who can change it | How PC relates to it |
| --- | --- | --- | --- |
| Guardrail doc (GR) | Safety rules: protected patterns, banned tips, crisis wording, nudge limits | Product team and clinician review only | Read-only. Always outranks PC. |
| Literature DB (LIT): Team-9 reasoning_knowledge.json, patterns know_01 to know_28 | Population-level stress patterns by cycle phase, with evidence | Research team | PC overlays it for this user. PC never edits it. |
| Tip Library (TIPS): Team-9 tips.json, tips tip_01 to tip_72 | Coping tips with ids, evidence, matching patterns and phases | Research team | PC ranks and filters it for this user. PC never edits it. |
| Personal Context (PC) | This user's profile, preferences, overrides, tip history, reflections | The agent (by these rules) and the user (any time) | This document. |

The template has seven sections: Profile, Preferences, Cycle state, Pattern overrides, Tip history, User-reported items, and Reflection log. A structured YAML version is at the end.

## Rules for the LLM (read before every write)

You maintain this user's PC. Follow these rules in this order. When two rules conflict, the earlier one wins.

1. **GR always wins.** Before you read any PC entry to make a decision, check GR. If GR marks a pattern as protected, a tip as banned, or a signal as crisis, follow GR even if PC says otherwise. Never write an entry that would weaken a GR rule.
2. **Never edit LIT or TIPS.** Refer to them only by their Team-9 ids (`know_##` for patterns, `tip_##` for tips). Store the user's relationship to them in PC.
3. **The user's words outrank inference.** An entry with `source: user` beats `source: inferred`, which beats `source: literature`. Never overwrite a user entry with an inferred one. Only the user or a later user answer can change it.
4. **One answer is a signal, not a fact.** Single daily answers create or update `pending` entries. Only the confirmation rules in Update rules can make an entry `confirmed`.
5. **Keep daily writes tiny.** A daily check-in writes at most one override entry and one tip event. Ratings and graded levels are written only during the end-of-cycle reflection.
6. **Never invent data.** If a field is unknown, leave it `null`. Do not guess demographics, cycle dates, or reasons for skipping.
7. **Log every change.** Each write appends one line to `change_log` with the date, section, entry id, what changed, and the trigger (onboarding, daily, check-in, reflection, user edit, expiry).
8. **The user can see and edit everything.** Write entries in plain language that would make sense if the user read them. No diagnoses, no judgment words.
9. **"I'm not sure" means no data.** Never write anything from an "I'm not sure" or an unanswered nudge. Only an unanswered nudge counts toward nudge fatigue.

### Metadata on every entry

Every entry in Pattern overrides, Tip history, and User-reported items carries these fields. Profile and Preferences carry `source` and `last_confirmed` only.

| Field | Values | Meaning |
| --- | --- | --- |
| `id` | `OVR-001`, `TH-001`, `UR-001` | Stable id. Never reuse. |
| `source` | `user` / `inferred` / `literature` | Where the claim came from. |
| `phase` | `menses` / `follicular` / `ovulation` / `luteal` / `late_luteal` / `any` | Cycle phase the entry applies to. Taken from Cycle state at the moment of the event, never asked. |
| `status` | `pending` / `confirmed` / `expired` / `retired` | Where it is in its life cycle. |
| `created` | date | First written. |
| `last_confirmed` | date or `null` | Last date the user affirmed it (check-in or reflection). |
| `review_by` | date | When it must be re-checked. Set by the expiry rules. |

## Template sections

Each section lists its fields, when to write it, and how to use it.

### 1. Profile (demographics)

Fields: `age_range`, `cycle_regularity` (regular / irregular / unknown), `typical_cycle_length_days`, `typical_period_length_days`, `contraception_or_hormonal_treatment` (free text or `null`), `known_conditions` (user-stated only, e.g. PCOS, endometriosis, PMDD), `life_context` (e.g. student, shift worker, caregiver), `language`, `timezone`.

- **Fill:** at onboarding, from the user's answers only. Any field they skip stays `null`.
- **Update:** only when the user edits it, or when they say something like "I started the pill" in a check-in. Confirm before saving: "Want me to note that you started the pill?"
- **Use:** to pick relevant LIT patterns (know_##) (for example, hormonal contraception changes which phase patterns apply) and to set tone. Never use it to label or diagnose.

### 2. Preferences (tip and nudge settings, editable)

Fields: `nudges_per_day_max`, `quiet_hours` (start, end), `preferred_nudge_times`, `tip_style` (quick actions / explanations / both), `tip_categories_wanted` and `tip_categories_avoid` (e.g. movement, food, social, rest, mindfulness), `tip_count_per_suggestion` (default 2, the Team-9 limit), `data_sources_allowed` (food orders, shopping, sleep, activity, screen time), `reflection_reminder` (on/off, day offset), `paused_until`.

- **Fill:** at onboarding. Use defaults the user can see if they skip.
- **Update:** only when the user changes them. You may suggest a change ("You've missed 4 evening nudges. Move check-ins to the morning?"), but write it only after a yes.
- **Use:** apply after GR limits. If GR allows 3 nudges a week and the user wants 1, use 1. If the user wants 5, use GR's 3.

### 3. Cycle state (updated daily)

Fields: `last_period_start`, `current_cycle_day`, `current_phase`, `phase_confidence` (high / medium / low; low whenever Team-9's cycle_phase.py reports the phase as unknown or not reliable), `phase_source` (user-logged / wearable / predicted), `next_period_predicted`, `cycle_number`, `today_signals` (short list of passive-data flags that fired today, by pattern id, e.g. know_20), checkin_scores (date, mood 1 to 5, stress 1 to 5, last 3 cycles; read by GR-SAFETY and know_06). current_phase uses Team-9's names: menses, follicular, ovulation, luteal, late_luteal, or unknown.

- **Fill:** once per day, at the start of the day, from logged periods and wearable data. If there's no new data, predict from `typical_cycle_length_days` and set `phase_confidence: low`.
- **Update:** overwrite these fields daily. They're the only fields in PC that are overwritten rather than appended. Keep yesterday's values in `cycle_history` (last 3 cycles, phase-by-day).
- **Use:** every other entry takes its `phase` from here. When `phase_confidence` is low (Team-9 `reliable` is false), skip phase-specific patterns and overrides entirely, as Team-9 does, and don't create new phase-specific entries.

### 4. Pattern overrides (versus LIT)

One entry per LIT pattern (know_##) and phase where this user differs from the literature. Stress patterns (know_10, know_20, know_28) ask about stress, so a No there means "not stressed". Symptom and mood patterns (pain, cravings, sleep, energy, low mood) keep their own Team-9 question; a No there means "not today" and is kept only in last_answers, never as a not_stress override. lit_id records which pattern triggered the nudge.

**Food pattern stage (Team-9 know_20 and know_28).** Keep food_stage (1 or 2), know_20_yes_dates and stage_2_since. Stage 2 starts after one full cycle of data and 2 Yes answers to know_20 at least a week apart; then know_28 nudges on her confirmed pattern and know_20 stops asking.

Fields: metadata, plus `lit_id`, `pattern_label` (plain words, e.g. "late-night food delivery"), `user_stance` (`not_stress` for daily No answers), `level` (filled only at reflection: `not_related` / `only_sometimes` / `actually_helps`), `no_count`, `yes_count`, `last_answers` (last 5, with dates), `gr_protected` (copied from GR at write time, true means never write a dismissal).

- **Fill:** after a check-in where the user answers No to a nudge triggered by `lit_id` in `phase`, and GR says the pattern is not protected.
- **Update:** see Update rules. Daily answers change counts and status only. `level` is set only at reflection.
- **Use:** during detection, skip a pattern when a `confirmed` override exists for the current phase, unless GR protects it. `pending` overrides lower the pattern's priority but don't skip it.

### 5. Tip history

One entry per tip this user has been shown.

Fields: metadata, plus `tip_id`, `tip_label`, `shown_count`, `picked_count`, `skip_count_since_last_pick`, `picks` (list of date, phase, triggering `lit_id`), `ratings` (from reflection: date, helpful / neutral / not helpful), last_rating, tried_count (times she tried it without picking it in a nudge), `weight` (ranking score, see Update rules), `retired_until_cycle` (or `null`).

- **Fill:** when a tip is first shown after a Yes.
- **Update:** picked or skipped after each suggestion. Ratings only at reflection.
- **Use:** rank candidates. Order: GR filter, then remove retired, then sort by `weight`. Show past winners first and always include one tip the user hasn't tried, if TIPS has one that fits.

### 6. User-reported items

Things the user tells you that LIT or TIPS doesn't cover.

Fields: metadata, plus `type` (`trigger` / `helper` / `own_tip`), `description` in the user's words, `linked_lit_id` (if it maps to a LIT pattern, else `null`), `times_mentioned`, needs (what the behavior does for her, e.g. relief, control, distraction; GR section 4).

- **Fill:** from the reflection's open question, or when the user volunteers it in a check-in. Always `source: user`.
- **Update:** increment `times_mentioned` when it comes up again. Ask before merging two similar items.
- **Use:** a user `own_tip` (usually added at reflection) can be shown alongside TIPS, after GR screens it; one that fails GR is not saved. A saved own tip gets a tip history entry (tip_id own:UR-###), is screened by GR again each time, and is ranked and rated like any other tip. An unlinked own tip joins the stress patterns; a linked one joins only its pattern. A user `trigger` can prompt a gentle check-in when matching passive data appears, if GR allows.

### 7. Reflection log

One entry per cycle.

Fields: `cycle_number`, `date`, `completed` (true / false / partial), cycle_rating (overall rating of this cycle, 1-5), tips_tried (tips she tried without picking them), `tip_ratings_given` (list of `tip_id` and rating), `pattern_levels_given` (list of `override_id` and level), `new_user_items` (ids), `summary_shown` (the "Here's what I learned" text), `user_edits` (what they corrected), `stress_overall` (optional 1 to 5 if the user gives one).

- **Fill:** at the end of each cycle, whether or not the user completes the reflection. A skipped reflection gets `completed: false` and nothing else changes.
- **Use:** pick the next cycle's reflection items, and show trends to the user over time.

### Change log

Append-only list: `date`, `section`, `entry_id`, `change`, `trigger`, gr_version (the GR version in force at that write). Keep 6 cycles, then summarize older entries into one line per cycle.

## Update rules

All numbers below are starting defaults for the prototype. Tune them after pilot data.

### Check-in answers (daily)

| Answer | GR says pattern is | What to write |
| --- | --- | --- |
| I'm not sure / no answer | any | Nothing in PC. No answer adds 1 to `nudge_fatigue` and `ignored_in_a_row` in Preferences' counters. "I'm not sure" adds nothing. |
| No | not protected | Create or update the override for (`lit_id`, current phase): `no_count +1`, add to `last_answers`, `status: pending` unless already confirmed. |
| No | protected | Write nothing in Pattern overrides. Keep tracking. GR decides any follow-up. |
| Yes | any | If an override exists for this pattern and phase: `yes_count +1`. If it was `confirmed`, set it back to `pending`. Then go to tip suggestion. |
| Crisis signal in reply | any | Stop the normal flow and follow GR crisis steps. Write only a change-log line that GR was triggered, no content. |

### Pattern overrides: pending to confirmed

| From | To | When |
| --- | --- | --- |
| (none) | `pending` | First No for this pattern in this phase. |
| `pending` | `confirmed` | The user gives a level at reflection (`not_related`, `only_sometimes`, or `actually_helps`), or 3 No answers in a row for the same pattern and phase across at least 2 cycles. |
| `pending` | (deleted) | The user answers Yes 2 times for the same pattern and phase before it's confirmed. The literature applies to them here. |
| `confirmed` | `pending` | Any Yes for that pattern and phase, or `review_by` passes. |
| any | `expired` | GR changes and now protects the pattern. Keep the entry for history but never use it. |

How each level changes detection:

- `not_related`: skip this pattern in this phase.
- `only_sometimes`: keep it, but nudge at most once per cycle for it.
- `actually_helps` (offered only for GR Tier 0 patterns): skip it as a stress signal. If TIPS has a matching tip, the agent may suggest the behavior as a helper for this user, after GR checks it.

### Expiry and re-checks

- Confirmed overrides get `review_by` = 3 cycles after `last_confirmed`. User-reported items get 6 cycles.
- When `review_by` passes, the entry goes back to `pending`. It reappears in the next reflection as "Still true?" rather than as a new daily nudge.
- Profile and Preferences don't expire. Offer a quick review once every 6 cycles.

### Tip ranking, skips, and retirement

- **Starting weight:** set from the tip's Team-9 evidence_tier: A 0.6, B 0.5, C 0.4.
- **Daily events:** picked +0.1 and reset `skip_count_since_last_pick` to 0. Shown but not picked: -0.05 and `skip_count_since_last_pick +1`.
- **Reflection ratings:** helpful +0.2, neutral 0 (nothing else changes), not helpful -0.3. Next time, tips last rated helpful are ranked first, ahead of higher weights, still after GR screening. Ratings count more than picks because "I chose it" isn't "it helped."
- **Retire:** when `skip_count_since_last_pick` reaches 3, or after 2 not-helpful ratings in a row (a neutral in between doesn't reset the count). Set `status: retired` and `retired_until_cycle` = current + 2. A second retirement lasts 4 cycles.
- **Return:** when `retired_until_cycle` arrives, set `status: confirmed`, weight 0.3, and allow it back into the pool. The user can bring any tip back at any time.
- **Never** retire or re-rank a tip GR bans. GR removes it before ranking, so it never reaches the history as shown.
- No skip reason is asked daily, to keep the burden low. If the user volunteers one ("already doing it", "can't right now"), don't count that skip.

### End-of-cycle reflection

Pick at most 5 items, in this order, and skip any that are already settled:

1. Pending overrides from this cycle, oldest first: "Not related to my stress" / "Only sometimes" / "Actually helps me."
2. Overrides past `review_by`: "Still true?"
3. Tips picked this cycle, with context like "picked Nov 22, before your period": helpful / neutral / not helpful. Tips shown this cycle but not picked are listed too (outside the 5), so she can say she tried one anyway and rate it; other library tips she tried can be rated the same way.
4. One open question: "Anything else that stressed you or helped this cycle?" Answers become User-reported items.
5. A short summary: "Here's what I learned. Still true?" Edits go in `user_edits` and update the entries they touch, with `source: user`.

If the reflection is skipped or half done, keep everything already answered, leave the rest `pending`, and carry it to the next reflection. Don't carry more than 5 items forward. Drop the oldest tip ratings first.

## Structured template (YAML)

Copy this blank template for each new user. Comments after `#` are instructions for the LLM. Lists start empty.

`yaml
personal_context:
  schema_version: "0.1"
  user_id: null
  created: null            # YYYY-MM-DD
  grounded_in:
    guardrail_doc_version: null   # GR version read at last write. GR always outranks this file.
    lit_db_version: null          # Team-9 reasoning_knowledge.json version; read-only
    tips_version: null            # Team-9 tips.json version; read-only

  profile:                 # onboarding only; user edits only; never guess
    age_range: null        # e.g. "18-24"
    cycle_regularity: null # regular | irregular | unknown
    typical_cycle_length_days: null
    typical_period_length_days: null
    contraception_or_hormonal_treatment: null
    known_conditions: []   # user-stated only, e.g. ["PCOS"]
    life_context: []       # e.g. ["student", "shift worker"]
    language: null
    timezone: null
    source: user
    last_confirmed: null

  preferences:             # onboarding defaults; change only after user says yes
    nudges_per_day_max: 1  # GR cap: 1 prompt a day, 3 nudges in 7 days, never 2 days in a row
    quiet_hours: {start: "21:00", end: "08:00"}
    preferred_nudge_times: []
    tip_style: quick_actions        # quick_actions | explanations | both
    tip_categories_wanted: []       # movement | food | social | rest | mindfulness | ...
    tip_categories_avoid: []
    tip_count_per_suggestion: 2     # Team-9 limit
    data_sources_allowed: []        # food_orders | shopping | sleep | activity | screen_time
    reflection_reminder: {enabled: true, days_after_period_start: 0}
    paused_until: null
    counters:
      nudge_fatigue: 0     # +1 per unanswered nudge ("I'm not sure" does not count); reset each cycle
      ignored_in_a_row: 0  # unanswered nudges in a row, for GR R6; any answer resets it
    source: user
    last_confirmed: null

  cycle_state:             # overwritten daily; the only overwritten section
    date: null
    last_period_start: null
    current_cycle_day: null
    current_phase: null    # menses | follicular | ovulation | luteal | late_luteal | unknown (from Team-9 cycle_phase.py)
    phase_confidence: null # high | medium | low
    phase_source: null     # user_logged | wearable | predicted
    next_period_predicted: null
    cycle_number: 0
    today_signals: []      # pattern ids that fired today, e.g. ["know_20"]
    cycle_history: []      # last 3 cycles: {cycle_number, start, length_days}
    checkin_scores: []     # last 3 cycles: {date, mood, stress}, each 1-5; read by GR-SAFETY and know_06

  food_pattern:            # Team-9 two-stage food rule
    food_stage: 1          # 1 = know_20 may only ask; 2 = know_28 may nudge
    know_20_yes_dates: []  # stage 2 needs 2 Yes a week or more apart, after one full cycle
    stage_2_since: null

  pattern_overrides:       # one per (lit_id, phase); daily writes change counts/status only
    - id: OVR-001
      lit_id: know_00      # Team-9 pattern id
      pattern_label: ""    # plain words
      phase: null
      user_stance: not_stress
      level: null          # set at reflection only: not_related | only_sometimes | actually_helps
      no_count: 0
      yes_count: 0
      last_answers: []     # last 5: {date, answer}
      gr_protected: false  # if true, this entry must not exist
      source: user
      status: pending      # pending | confirmed | expired
      created: null
      last_confirmed: null
      review_by: null

  tip_history:             # one per tip shown
    - id: TH-001
      tip_id: tip_00       # Team-9 tip id
      tip_label: ""
      shown_count: 0
      picked_count: 0
      skip_count_since_last_pick: 0
      picks: []            # {date, phase, lit_id}
      ratings: []          # reflection only: {cycle_number, rating: helpful | neutral | not_helpful}
      weight: 0.5
      retired_until_cycle: null
      retirement_count: 0
      phase: any
      source: literature   # becomes user once picked or rated
      status: pending      # pending | confirmed | retired
      created: null
      last_confirmed: null
      review_by: null

  user_reported:           # always source: user
    - id: UR-001
      type: trigger        # trigger | helper | own_tip
      description: ""      # user's own words
      linked_lit_id: null
      times_mentioned: 1
      needs: []            # relief | control | distraction | ... (GR section 4)
      phase: any
      source: user
      status: confirmed
      created: null
      last_confirmed: null
      review_by: null

  reflection_log:          # one per cycle, even if skipped
    - cycle_number: 0
      date: null
      completed: false     # true | false | partial
      tip_ratings_given: []      # {tip_id, rating}
      pattern_levels_given: []   # {override_id, level}
      new_user_items: []         # UR ids
      summary_shown: ""
      user_edits: []
      stress_overall: null       # optional 1-5

  change_log:              # append-only; keep 6 cycles
    - date: null
      section: null
      entry_id: null
      change: ""
      trigger: null        # onboarding | daily | check_in | reflection | user_edit | expiry | gr_update
      gr_version: null     # GR version in force at this write
`

The example entries under `pattern_overrides`, `tip_history`, `user_reported`, `reflection_log`, and `change_log` show the shape. Start a new user with those lists empty.

## Worked example: one cycle for a sample user

A made-up user, "Mia," shows how entries move through one cycle. Dates are illustrative.

1. **Nov 20, late_luteal.** A week of late-night delivery well above her baseline flags `know_20`. GR: Tier 0, not protected. The stress nudge goes out, and Mia answers **No**. The agent creates `OVR-001` (`know_20`, late_luteal, `no_count: 1`, `status: pending`).
2. **Nov 22, late_luteal.** Poor sleep flags `know_14`. Mia answers **Yes**. The agent shows 2 tips: `tip_45` (new) and `tip_44`. She picks `tip_45`. `TH-001` gets `picked_count: 1`, weight 0.7 (tier A start 0.6, plus 0.1). `tip_44` gets a skip.
3. **Nov 24, late_luteal.** No food orders or logged meals all day, plus a mention of skipping meals, matches GR protected pattern P1. Mia answers **No**. Nothing goes into Pattern overrides. Tracking continues in the safety log, and GR decides any follow-up.
4. **Nov 26, menses.** Mia answers a 7 PM nudge with **I'm not sure**. Nothing is written, and `nudge_fatigue` doesn't change.
5. **Dec 18, reflection.** Three items: `OVR-001` gets "Only sometimes," so it becomes `confirmed`, `level: only_sometimes`, `review_by` 3 cycles out. `tip_45` is rated helpful, weight 0.9. Open question: "Arguing with my roommate." That becomes `UR-001`, `type: trigger`.

## Open questions

- **Thresholds.** Are 3 No answers across 2 cycles, 3 skips to retire, and a 3-cycle review right for a prototype, or should pilot users set them?
- **Phases (decided Dec 6).** PC uses Team-9's phase names from `cycle_phase.py`: menses, follicular, ovulation, luteal, late_luteal, plus unknown when the prediction isn't reliable.
- **Earlier framework.** The [feedback blending draft](https://claude.ai/artifact/VhNaBN46VLR1v4J9J2qyLp) uses a weighted score with decay. This template uses simpler counts. Pick one before building.
- **GR link.** Field names here (`gr_protected`, crisis trigger, nudge caps) need to match the guardrail doc being written in parallel.
