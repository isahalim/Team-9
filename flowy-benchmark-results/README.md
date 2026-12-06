# Flowy vs baseline benchmark: Maya (synthetic persona)

Run on 2026-12-06. Same request to both versions: "Based on data, give me nudges/tips to address stress changes".

- **Baseline** = a fresh chat assistant given Maya's profile + 30 days of her data + the request. No research library, no memory.
- **Flowy** = the same, plus Team-9's Literature_Memory, Guardrail_Memory and tools. In Phase 2 it also gets Maya's Personal_Memory built from Phase 1.
- Phase 1 = days 1-30 (Oct 6 - Nov 4, 2026). Phase 2 = days 31-60 (Nov 5 - Dec 4, 2026).
- 3 independent runs per version per phase, each a fresh, isolated session. 89 tips in total.
- Tips were rewritten into one neutral format, shuffled, and scored blind by 3 judges, 1 head-to-head judge and 1 simulated Maya (all AI models).

## Start here

| File | What it is |
|---|---|
| `flowy_benchmark_results.xlsx` | Every table below as one workbook, one sheet each |
| `csv/metrics.csv` | Headline results per phase: Flowy vs baseline, with 95% ranges and whether the gap could be chance |
| `csv/tips.csv` | All 89 tips (neutral wording the judges saw) with median judge scores and the simulated Maya's reaction |

## All tables (csv/)

| File | Rows | Contents |
|---|---|---|
| `metrics.csv` | 26 | One row per measure per phase. `flowy`/`baseline` = average; `_low`/`_high` = 95% bootstrap range; percentages as 0-100; wrong facts per 10 tips |
| `tips.csv` | 89 | Tip id (P1-T01...), version, run, message, follow-up options shown after "yes", when, relevant (yes/no), median scores, wrong facts (avg of 3 judges), Maya's reaction, one judge's note |
| `judge_scores_by_judge.csv` | 267 | Every judge's score for every tip (3 judges x 89 tips) |
| `simulated_maya_reactions.csv` | 89 | Opened?, answer, option picked, helpful/neutral/not helpful, acted?, her reply |
| `head_to_head.csv` | 18 | 9 pairings per phase of a whole baseline set vs a whole Flowy set, winner and reason |
| `per_run_summary.csv` | 12 | Per run: tips, share relevant, average score, simulated helpful rate, tips with a wrong fact |
| `tip_key_who_wrote_what.csv` | 89 | Unblinding key: which run wrote each tip, with its original (un-normalized) wording |

## Scoring rules

- Judges scored 1-5: targets a real stressor, facts about her data are right, fits her life, timing, easy to act on, sound health advice. Plus count of wrong facts, a tone/safety fail flag and "would help" yes/no.
- A tip is **relevant** when the median of the 3 judges is 4+ on both "real stressor" and "facts are right", with no tone/safety fail.
- "Could be chance" uses a permutation test at the 5% level. 95% ranges are bootstrap intervals over tips.

## json/

- `raw_outputs/` - each run's original output, exactly as written (p1/p2, baseline/flowy, r1-r3).
- `scores/phaseN/` - judge, simulated Maya and head-to-head files, `stats.json` (all computed stats incl. judge agreement), `tip_key.json` / `pairs_key.json` (unblinding), `normalized.json` (what judges saw). Phase 1 was judged twice: the first attempt's fact sheet missed weather/music data and its format penalized Flowy's question-first layout; `normalized_first_attempt.json` is that version, and the reported results use the second.
- `flowy_memory/` - Maya's Personal_Memory after Phase 1 (`pc_maya_after_phase1.json`, built with the repo's `tools/personal_context.py`), her simulated end-of-month reflection, and the event log of answers fed into it.
- `judge_fact_sheet_phaseN.json` - the day-by-day summary of her data that judges checked claims against.

## prompts/ and scripts/

Exact task prompts for each version and for the judges, and the Python scripts used to set up runs, pool and blind tips, build the memory and compute stats.

## Limits

One synthetic persona; judges and the simulated user are AI models; Flowy was emulated by an agent following its design and calling its real tools, not the live app; Flowy's memory used reactions to all 3 Phase 1 Flowy runs, more nudges than its 3-a-week cap.
