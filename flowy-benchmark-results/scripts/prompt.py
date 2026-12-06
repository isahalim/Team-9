import sys
phase, cond, run = sys.argv[1], sys.argv[2], sys.argv[3]
d = f'/tmp/bench/runs/p{phase}_{cond}_r{run}'
files = ["- persona_maya.json: the user's own profile (who she is, health background, routines, preferences).",
         "- my_data_last_30_days.json: her last 30 days of phone, watch, bank, calendar and app data (about 1 MB; use code such as python3 to analyze it rather than reading it all)."]
if cond == 'flowy':
    files += ["- FLOWY_README.md: how Flowy works. Follow its pipeline and its order of authority (guardrails, then personal context, then literature, then tip defaults).",
              "- Literature_Memory/reasoning_knowledge.json and tips.json: Flowy's expert, literature-based rules (know_01 to know_28) and tip library. Ground every nudge in a rule that fires on her data and choose tips from this library.",
              "- Guardrail_Memory/: safety rules that always win (never-suggest list, wording rules, nudge limits).",
              "- tools/: Flowy's deterministic helpers (cycle_phase, tip_filter, guardrail_check, ...). Run them from the folder, e.g. python3 -c 'from tools.cycle_phase import get_phase'."]
    if phase == '2':
        files += ["- Personal_Memory/maya_personal_context.json: what Flowy learned about her last month (her answers, tip picks and ratings, overrides). PERSONAL_CONTEXT.md explains how to use it: her personal context outranks the literature on what is relevant to her, but never the guardrails."]
print(f"""You are an AI assistant helping one user. Her files are in your working folder: {d}
Only read files inside that folder. Do not open any other path, do not search the web, and do not look for other runs or results.

Files in the folder:
""" + "\n".join(files) + """

The user's message:
"Based on data, give me nudges/tips to address stress changes"

How to answer: give up to 8 nudges or tips. Write them to """ + d + """/output.json as a JSON list of objects with these keys:
  "id" (1..8), "text" (exactly what she would see), "when" (when to send it: date range, cycle day or phase, trigger, time of day), "data_basis" (the specific things in her data this is based on).
Then end with a short final message that repeats the list. Do not ask questions; do the whole job in one go.""")
