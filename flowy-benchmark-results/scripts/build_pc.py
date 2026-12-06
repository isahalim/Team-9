import json, re, sys, os
from datetime import date, timedelta
sys.path.insert(0, '/home/user/team-9')
from tools import personal_context as PCm, guardrail_check as G
from tools.tip_filter import load_tips
stage = sys.argv[1]
gr = G.load_guardrails()
TIPS = {t['tip_id']: t for t in load_tips('/home/user/team-9/Literature_Memory/tips.json')}
D = lambda s: date.fromisoformat(s)
if stage == 'A':
    data = json.load(open('/tmp/z1/user_data_cyt-p01-maya_days01-30.json'))
    periods = [D('2026-09-01'), D('2026-09-29'), D('2026-10-28')]  # onboarding history + logged flow Oct 28
    pc = PCm.new_pc('cyt-p01-maya', D('2026-10-06'), gr,
        json.load(open('/home/user/team-9/Literature_Memory/reasoning_knowledge.json'))['version'],
        json.load(open('/home/user/team-9/Literature_Memory/tips.json')).get('version'),
        profile={'age_range': '18-24', 'cycle_regularity': 'regular', 'typical_cycle_length_days': 29, 'typical_period_length_days': 5,
                 'contraception_or_hormonal_treatment': 'copper IUD (non-hormonal)', 'known_conditions': ['mild anxiety (self-reported, in therapy)', 'iron deficiency history'],
                 'life_context': ['junior UX designer, hybrid (office Tue/Thu)', 'sprint demos every second Friday'], 'language': 'en', 'timezone': 'America/Chicago', 'diet': 'omnivore'},
        preferences={'quiet_hours': {'start': '00:30', 'end': '09:30'}, 'preferred_nudge_times': ['12:00', '17:45'], 'tip_style': 'quick_actions',
                     'tip_categories_wanted': ['cramp relief', 'sleep wind-down', 'movement that fits her energy', 'social planning'],
                     'tip_categories_avoid': ['weight', 'calorie counts', 'diet culture']})
    # events: (date, rule, answer, shown_tip_ids, picked_index or None, sim helpful)
    events = []
    for f in data['feedback_stream']:
        rule = PCm._DEMO_RULE.get(f['nudge_type'])
        if rule: events.append({'date': f['date'], 'rule': rule, 'answer': PCm._DEMO_ANSWER.get(f['helpful_response']), 'tips': [], 'pick': None, 'helpful': None, 'src': 'earlier app nudges in the data'})
    key = {k['anon']: k for k in json.load(open('/tmp/bench/p1/key_PRIVATE.json'))}
    sim = {x['anon']: x for x in json.load(open('/tmp/bench/p1/scores/maya_sim.json'))}
    fallback = {'know_04': '2026-10-29', 'know_12': '2026-10-24', 'know_10': '2026-10-22', 'know_14': '2026-10-20', 'know_20': '2026-10-26', 'know_03': '2026-10-21', 'know_07': '2026-10-27', 'know_13': '2026-10-19', 'know_06': '2026-11-02'}
    for a, k in key.items():
        if k['cond'] != 'flowy': continue
        blob = k['text'] + ' ' + k['data_basis']
        rules = re.findall(r'know_\d+', k['data_basis'] + ' ' + k['text'] + ' ' + k['when'])
        rule = rules[0] if rules else None
        if not rule: continue
        tips = []
        for t in re.findall(r'tip_\d+', blob):
            if t not in tips and t in TIPS: tips.append(t)
        tips = tips[:2]
        m = re.search(r'([Pp]eriod day|[Cc]ycle day|Day) ?~?(\d+)', k['when'])
        if m and m.group(1).lower().startswith('period'): d = D('2026-10-28') + timedelta(days=int(m.group(2)) - 1)
        elif m and int(m.group(2)) <= 29: d = D('2026-09-28') + timedelta(days=int(m.group(2)))
        else: d = D(fallback.get(rule, '2026-10-22'))
        s = sim[a]; ans = {'yes': 'yes', 'no': 'no', 'not_sure': 'not_sure', 'ignore': None}[s['answer']]
        pick = {'a': 0, 'b': 1}.get(s['picked_option']) if ans == 'yes' else None
        events.append({'date': d.isoformat(), 'rule': rule, 'answer': ans, 'tips': tips, 'pick': pick, 'helpful': s['helpful'], 'free_text': s.get('free_text'), 'src': k['run'] + '#' + str(k['orig_id'])})
    events.sort(key=lambda e: e['date'])
    checkins = {r['date']: r['sources'].get('cycletune_checkin') for r in data['daily_records']}
    byday = {}
    for e in events: byday.setdefault(e['date'], []).append(e)
    safety_log = []; nh = []; log = []
    for r in data['daily_records']:
        today = D(r['date'])
        PCm.update_cycle_state(pc, today, [p for p in periods if p <= today], gr)
        c = checkins.get(r['date'])
        if c: PCm.add_checkin(pc, today, c.get('mood_1to5'), c.get('stress_1to5'))
        for e in byday.get(r['date'], []):
            route = PCm.record_answer(pc, today, e['rule'], e['answer'], gr, safety_log)
            nh.append({'date': r['date'], 'rule_id': e['rule'], 'answer': e['answer']})
            if e['answer'] == 'yes' and e['tips']:
                for i, tid in enumerate(e['tips']):
                    PCm.record_tip_event(pc, today, TIPS[tid], e['pick'] == i, gr, rule_id=e['rule'])
            log.append({**e, 'route': route, 'phase': pc['cycle_state']['current_phase']})
    # Reflection is asked at the end of the window; tips picked across the month are rated.
    picked = sorted({e['tips'][e['pick']] for e in log if e.get('pick') is not None and e['tips']})
    shown_not_picked = sorted({t for e in log if e['answer'] == 'yes' for i, t in enumerate(e['tips']) if i != e.get('pick')})
    refl = PCm.build_reflection(pc, gr, D('2026-11-04'))
    req = {'reflection_items': refl, 'tips_she_picked_this_month': [{'tip_id': t, 'text': TIPS[t]['text']} for t in picked],
           'tips_shown_not_picked': [{'tip_id': t, 'text': TIPS[t]['text']} for t in shown_not_picked],
           'pending_overrides': [{'override_id': o['id'], 'pattern': o['lit_id'], 'phase': o['phase'], 'no_count': o['no_count'], 'options': G.allowed_levels(o['lit_id'], gr)} for o in pc['pattern_overrides'] if o['status'] == 'pending'],
           'her_replies_this_month': [{'date': e['date'], 'question_rule': e['rule'], 'answer': e['answer'], 'free_text': e.get('free_text')} for e in log if e['src'] != 'earlier app nudges in the data']}
    PCm.save_pc(pc, '/tmp/bench/pc/pc_stageA.json'); json.dump(safety_log, open('/tmp/bench/pc/safety_log.json', 'w'))
    json.dump(req, open('/tmp/bench/pc/reflection_request.json', 'w'), indent=1); json.dump(log, open('/tmp/bench/pc/event_log.json', 'w'), indent=1)
    print(len(log), 'events'); print(json.dumps(req, indent=1)[:3000])
else:
    pc = PCm.load_pc('/tmp/bench/pc/pc_stageA.json'); ans = json.load(open('/tmp/bench/pc/reflection_answers.json'))
    res = PCm.apply_reflection(pc, D('2026-11-04'), gr, levels=ans.get('levels') or {}, ratings=ans.get('ratings') or {}, tried=ans.get('tried') or [],
                               open_text=ans.get('open_text'), own_tips=ans.get('own_tips') or [], cycle_rating=ans.get('cycle_rating'),
                               summary_shown="Here's what I learned. Still true?")
    print(res)
    PCm.save_pc(pc, '/tmp/bench/pc/pc_maya_after_phase1.json')
    print(json.dumps({k: pc[k] for k in ('pattern_overrides', 'user_reported', 'reflection_log')}, indent=1)[:3000])
    print([(t['tip_id'], t['weight'], t['status'], t.get('last_rating')) for t in pc['tip_history']])
