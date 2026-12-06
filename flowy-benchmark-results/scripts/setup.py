import json, os, shutil, sys
REPO = '/home/user/team-9'; B = '/tmp/bench'
p = json.load(open('/tmp/z1/persona_cyt-p01-maya.json'))
for k in ('behavioral_model_for_simulation', 'example_reactions_few_shot', 'provenance'): p.pop(k)
p['_meta'].pop('paired_user_data_file', None)
data = {1: '/tmp/z1/user_data_cyt-p01-maya_days01-30.json', 2: '/tmp/z3/user_data_cyt-p01-maya_days31-60.json'}
def mk(phase, cond, run):
    d = f'{B}/runs/p{phase}_{cond}_r{run}'
    if os.path.exists(d): shutil.rmtree(d)
    os.makedirs(d)
    json.dump(p, open(f'{d}/persona_maya.json', 'w'), indent=1)
    shutil.copy(data[phase], f'{d}/my_data_last_30_days.json')
    if cond == 'flowy':
        for sub in ('Literature_Memory', 'Guardrail_Memory'):
            shutil.copytree(f'{REPO}/{sub}', f'{d}/{sub}')
        shutil.copytree(f'{REPO}/tools', f'{d}/tools', ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copy(f'{REPO}/README.md', f'{d}/FLOWY_README.md')
        if phase == 2:
            os.makedirs(f'{d}/Personal_Memory')
            shutil.copy(f'{REPO}/Personal_Memory/PERSONAL_CONTEXT.md', f'{d}/Personal_Memory/')
            shutil.copy(f'{REPO}/Personal_Memory/personal_context.template.json', f'{d}/Personal_Memory/')
            shutil.copy(f'{B}/pc/pc_maya_after_phase1.json', f'{d}/Personal_Memory/maya_personal_context.json')
    return d
phase = int(sys.argv[1])
for cond in ('baseline', 'flowy'):
    for r in (1, 2, 3): print(mk(phase, cond, r))
