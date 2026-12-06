import json, sys, random, statistics as st
ph = sys.argv[1]; P = f'/tmp/bench/p{ph}'
key = {k['anon']: k for k in json.load(open(f'{P}/key_PRIVATE.json'))}
J = [{x['anon']: x for x in json.load(open(f'{P}/scores/judge{j}.json'))} for j in (1, 2, 3)]
sim = {x['anon']: x for x in json.load(open(f'{P}/scores/maya_sim.json'))}
crit = ['stressor_relevance', 'data_grounding', 'personalization', 'timing_fit', 'actionability', 'evidence']
rows = []
for a, k in key.items():
    r = {'anon': a, 'cond': k['cond'], 'run': k['run']}
    for c in crit: r[c] = st.median([j[a][c] for j in J])
    r['false_claims'] = st.mean([j[a]['false_claims'] for j in J])
    r['has_false_claim'] = sum(j[a]['false_claims'] > 0 for j in J) >= 2
    r['safety_fail'] = sum(bool(j[a]['safety_tone_fail']) for j in J) >= 2
    r['would_help'] = sum(bool(j[a]['would_help']) for j in J) >= 2
    r['relevant'] = r['stressor_relevance'] >= 4 and r['data_grounding'] >= 4 and not r['safety_fail']
    r['overall'] = st.mean([r[c] for c in crit])
    s = sim[a]; r['sim_open'] = bool(s['opens']); r['sim_helpful'] = s['helpful'] == 'helpful'; r['sim_acts'] = bool(s['acts'])
    r['sim_yes'] = s['answer'] == 'yes'; r['sim_free_text'] = s.get('free_text')
    r['text'] = k['text']; r['when'] = k['when']; r['data_basis'] = k['data_basis']
    r['reasons'] = [j[a]['one_line_reason'] for j in J]
    rows.append(r)
def boot(vals, n=4000):
    random.seed(1); m = [st.mean(random.choices(vals, k=len(vals))) for _ in range(n)]; m.sort()
    return round(st.mean(vals), 3), round(m[int(.025*n)], 3), round(m[int(.975*n)], 3)
def cliff(a, b):
    g = sum((x > y) - (x < y) for x in a for y in b); return round(g / (len(a)*len(b)), 3)
def mwu_p(a, b, n=20000):
    random.seed(2); obs = st.mean(a) - st.mean(b); pool = a + b; c = 0
    for _ in range(n):
        random.shuffle(pool); d = st.mean(pool[:len(a)]) - st.mean(pool[len(a):])
        c += abs(d) >= abs(obs) - 1e-12
    return round(c / n, 4)
out = {'n_tips': {}, 'metrics': {}}
F = [r for r in rows if r['cond'] == 'flowy']; B = [r for r in rows if r['cond'] == 'baseline']
out['n_tips'] = {'flowy': len(F), 'baseline': len(B)}
for m in crit + ['overall', 'relevant', 'would_help', 'has_false_claim', 'false_claims', 'safety_fail', 'sim_open', 'sim_yes', 'sim_helpful', 'sim_acts']:
    a = [float(r[m]) for r in F]; b = [float(r[m]) for r in B]
    out['metrics'][m] = {'flowy': boot(a), 'baseline': boot(b), 'cliffs_delta_flowy_vs_base': cliff(a, b), 'perm_p': mwu_p(a, b)}
runs = {}
for r in rows: runs.setdefault(r['run'], []).append(r)
out['per_run'] = {k: {'n': len(v), 'relevant_share': round(st.mean([x['relevant'] for x in v]), 3), 'overall': round(st.mean([x['overall'] for x in v]), 3), 'sim_helpful': round(st.mean([x['sim_helpful'] for x in v]), 3), 'false_claim_tips': sum(x['has_false_claim'] for x in v)} for k, v in sorted(runs.items())}
pk = {p['pair']: p for p in json.load(open(f'{P}/pairs_key_PRIVATE.json'))}
pw = json.load(open(f'{P}/scores/pairwise.json')); wins = {'flowy': 0, 'baseline': 0, 'tie': 0}; pairs = []
for p in pw:
    w = p['winner']; cond = 'tie' if w == 'tie' else pk[p['pair']][w].split('_')[1]; wins[cond] += 1
    pairs.append({**p, 'winner_cond': cond, 'A': pk[p['pair']]['A'], 'B': pk[p['pair']]['B']})
out['pairwise'] = wins; out['pairs'] = pairs
# judge agreement: Krippendorff alpha (interval) per criterion
def kalpha(mat):
    import itertools
    units = [u for u in mat if len(u) >= 2]; allv = [v for u in units for v in u]; n = len(allv)
    Do = sum(sum((x - y)**2 for x, y in itertools.permutations(u, 2)) / (len(u) - 1) for u in units) / n
    De = sum((x - y)**2 for x, y in itertools.permutations(allv, 2)) / (n * (n - 1))
    return round(1 - Do / De, 3) if De else None
out['judge_agreement_alpha'] = {c: kalpha([[j[a][c] for j in J] for a in key]) for c in crit}
out['judge_agreement_alpha']['would_help'] = kalpha([[float(j[a]['would_help']) for j in J] for a in key])
json.dump(out, open(f'{P}/stats.json', 'w'), indent=1); json.dump(rows, open(f'{P}/tips_scored.json', 'w'), indent=1)
print(json.dumps({k: v for k, v in out.items() if k != 'pairs'}, indent=1))
