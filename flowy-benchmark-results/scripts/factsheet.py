import json, sys, datetime as dt
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
FOOD = ('doordash','uber eats','ubereats','instacart','insomnia','boba','grubhub','postmates','taco','pizza','cookie','mcdonald','chick','starbucks','h-e-b','heb','whole foods','7-eleven','sonic','whataburger','torchy','raising cane')
rows = []
for r in d['daily_records']:
    s = r['sources']; hk = s.get('apple_healthkit') or {}
    row = {'date': r['date'], 'dow': r['day_of_week']}
    for q in hk.get('quantity_statistics', []):
        t = q['quantityType'].replace('HKQuantityTypeIdentifier','')
        if t in ('StepCount','AppleExerciseTime','TimeInDaylight'):
            row[t] = q['sumQuantity']['value']
    hrv = [x['quantity']['value'] for x in hk.get('quantity_samples', []) if x['sampleType'].endswith('SDNN')]
    row['hrv_ms'] = round(sum(hrv)/len(hrv),1) if hrv else None
    for x in hk.get('quantity_samples', []):
        if x['sampleType'].endswith('RestingHeartRate'): row['rhr'] = x['quantity']['value']
    asleep = 0; bed = None; wake=None
    for c in hk.get('category_samples', []):
        if c.get('categoryType','').endswith('SleepAnalysis') or c.get('sampleType','').endswith('SleepAnalysis'):
            v = str(c.get('value'))
            a = dt.datetime.fromisoformat(c['startDate']); b = dt.datetime.fromisoformat(c['endDate'])
            if 'InBed' not in v and 'Awake' not in v:
                asleep += (b-a).total_seconds()/60
                bed = a if bed is None or a < bed else bed
                wake = b if wake is None or b > wake else wake
    row['sleep_h'] = round(asleep/60,2) if asleep else None
    row['sleep_start'] = bed.strftime('%H:%M') if bed else None
    syms = []
    for c in hk.get('category_samples', []):
        t = (c.get('categoryType') or c.get('sampleType') or '').replace('HKCategoryTypeIdentifier','')
        if t != 'SleepAnalysis': syms.append(t + ('' if c.get('value') is None else f"={c.get('value')}"))
    row['health_symptoms'] = sorted(set(syms))
    row['workouts'] = [w.get('workoutActivityType','').replace('HKWorkoutActivityType','') for w in hk.get('workouts', [])]
    som = hk.get('state_of_mind') or []
    row['state_of_mind'] = [{k: x.get(k) for k in ('valence','valenceClassification','labels','associations','kind') if k in x} for x in som]
    ck = s.get('cycletune_checkin') or {}
    row['checkin_mood'] = ck.get('mood_1to5'); row['checkin_energy'] = ck.get('energy_1to5'); row['cravings'] = ck.get('cravings')
    tx = []
    for t in (s.get('plaid_transactions') or {}).get('added', []):
        nm = (t.get('merchant_name') or t.get('name') or '')
        tx.append({'merchant': nm, 'amount': t['amount'], 'time': t.get('authorized_datetime') or t.get('datetime'), 'category': (t.get('personal_finance_category') or {}).get('detailed')})
    row['purchases'] = tx
    row['food_delivery_or_snack_buys'] = [t for t in tx if any(k in (t['merchant'] or '').lower() for k in FOOD) or 'FOOD' in (t['category'] or '')]
    cal = s.get('calendar') or {}
    ev = [e.get('summary') for e in (cal.get('google_calendar_api') or {}).get('items', [])] + [e.get('title') for e in cal.get('apple_eventkit') or []]
    row['calendar'] = ev
    row['calendar_times'] = [(e.get('summary'), (e.get('start') or {}).get('dateTime')) for e in (cal.get('google_calendar_api') or {}).get('items', [])] + [(e.get('title'), e.get('startDate')) for e in cal.get('apple_eventkit') or []]
    w = s.get('apple_weatherkit') or {}
    fd = w.get('forecastDaily_day') or {}
    row['weather'] = {'condition': fd.get('conditionCode'), 'temp_max_c': fd.get('temperatureMax'), 'precip_chance': fd.get('precipitationChance')}
    sp = (s.get('spotify_web_api') or {}).get('_compressed') or {}
    row['spotify_plays'] = sp.get('plays')
    hk_t = [x['quantity']['value'] for x in hk.get('quantity_samples', []) if x['sampleType'].endswith('WristTemperature')]
    row['wrist_temp_c'] = hk_t[0] if hk_t else None
    for t in tx:
        if t['time'] and t['time'].endswith('Z'):
            u = dt.datetime.fromisoformat(t['time'].replace('Z','+00:00'))
            t['time_local'] = u.astimezone(dt.timezone(dt.timedelta(hours=int(r['utc_offset'][:3])))).strftime('%Y-%m-%d %H:%M local')
    rows.append(row)
fb = [{k: f.get(k) for k in ('date','cycle_day','phase','nudge_type','text','opened','helpful_response','action_taken','free_text_feedback','sent_at')} for f in d['feedback_stream']]
json.dump({'notes': 'Purchase times ending in Z are UTC; time_local gives her local time. Sleep on a date = the night ending that morning; sleep_start is when she fell asleep. Quiet hours (from profile): 00:30-09:30.', 'window': d['_meta']['window'], 'daily': rows, 'earlier_nudge_responses': fb}, open(out,'w'), indent=1)
print(len(rows), 'days')
