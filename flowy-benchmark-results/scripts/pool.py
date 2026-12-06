import json, random, sys, glob, os
phase = sys.argv[1]; random.seed(int(phase)*1000+7)
items = []
for f in sorted(glob.glob(f'/tmp/bench/runs/p{phase}_*/output.json')):
    run = f.split('/')[-2]; cond = run.split('_')[1]
    for t in json.load(open(f)):
        items.append({'run': run, 'cond': cond, 'orig_id': t.get('id'), 'text': t['text'], 'when': t['when'], 'data_basis': t['data_basis']})
random.shuffle(items)
for i, t in enumerate(items): t['anon'] = f'T{i+1:02d}'
os.makedirs(f'/tmp/bench/p{phase}', exist_ok=True)
json.dump(items, open(f'/tmp/bench/p{phase}/key_PRIVATE.json', 'w'), indent=1)
os.makedirs(f'/tmp/bench/p{phase}/blind', exist_ok=True)
json.dump([{'anon': t['anon'], 'text': t['text'], 'when': t['when'], 'data_basis': t['data_basis']} for t in items], open(f'/tmp/bench/p{phase}/blind/raw_shuffled.json', 'w'), indent=1)
print(len(items))
