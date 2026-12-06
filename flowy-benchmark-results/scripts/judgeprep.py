import json, random, sys, os, shutil
ph = sys.argv[1]; P = f'/tmp/bench/p{ph}'; random.seed(99+int(ph))
src = {1: '/tmp/z1', 2: '/tmp/z3'}[int(ph)]
J = f'{P}/judge_inputs'; os.makedirs(J, exist_ok=True)
shutil.copy('/tmp/z1/persona_cyt-p01-maya.json', f'{J}/persona_full.json')
shutil.copy(f'/tmp/bench/fact_p{ph}.json', f'{J}/fact_sheet.json')
norm = json.load(open(f'{P}/blind/normalized.json'))
shutil.copy(f'{P}/blind/normalized.json', f'{J}/tips.json')
key = {k['anon']: k for k in json.load(open(f'{P}/key_PRIVATE.json'))}
runs = sorted({k['run'] for k in key.values()})
sets = {r: [n for n in norm if key[n['anon']]['run'] == r] for r in runs}
base = [r for r in runs if '_baseline_' in r]; fl = [r for r in runs if '_flowy_' in r]
pairs = []; pk = []
for b in base:
    for f in fl:
        a, c = (b, f) if random.random() < .5 else (f, b)
        pid = f'P{len(pairs)+1}'
        pairs.append({'pair': pid, 'set_A': sets[a], 'set_B': sets[c]}); pk.append({'pair': pid, 'A': a, 'B': c})
random.shuffle(pairs)
json.dump(pairs, open(f'{J}/pairs.json', 'w'), indent=1); json.dump(pk, open(f'{P}/pairs_key_PRIVATE.json', 'w'), indent=1)
print(len(norm), len(pairs))
