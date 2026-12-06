// Weekly patterns, the series behind the charts, the cycle view and the history report.
// All computed on the phone from personal context.
// Everything here is shown inside the app only, so precise words are allowed.

import { PHASE_NAME_APP, STATE_NAME_APP } from '../copy';
import { at, dayOf, fmtFullDate, fmtShortDate } from './clock';
import { cycleDayOn, cycleIndexOf, cycleLength, cycleLengths, day1Window, isIrregular, phaseOf, stretches } from './cycle';
import { bestWindows, budget } from './rules';
import { TIPS, tipScore } from './tips';
import type { PersonalContext, StateId, Tag, World } from './types';

type Low = Exclude<StateId, 'fine'>;
const LOW: Low[] = ['lowEnergy', 'foggy', 'tense', 'achy', 'down', 'restless', 'warm'];

const TAG_PHRASE: Partial<Record<Tag, string>> = {
  shortSleep: 'a short night', lateScroll: 'a long late scroll', heavyDay: 'a packed day', lowDaylight: 'little daylight',
  lowMovement: 'little movement', lateEats: 'a late food order', warmContext: 'warm surroundings', lowHrv: 'a low-HRV night', tempUp: 'a warmer night',
};

export interface Cluster { state: Low; cycles: number; from: number; to: number }

const dayRange = (from: number, to: number) => (from === to ? `day ${from}` : `days ${from} to ${to}`);

/** For each state: the point of the cycle where it has shown up in the most cycles. */
export function cycleClusters(ctx: PersonalContext): Cluster[] {
  const out: Cluster[] = [];
  for (const state of LOW) {
    const entries = ctx.stateDays.filter((s) => s.state === state && s.cycleDay !== null);
    let best: (Cluster & { n: number }) | null = null;
    for (const e of entries) {
      const near = entries.filter((x) => Math.abs(x.cycleDay! - e.cycleDay!) <= 2);
      const cycles = new Set(near.map((x) => cycleIndexOf(x.day, ctx.day1s))).size;
      if (!best || cycles > best.cycles || (cycles === best.cycles && near.length > best.n)) {
        best = { state, cycles, n: near.length, from: Math.min(...near.map((x) => x.cycleDay!)), to: Math.max(...near.map((x) => x.cycleDay!)) };
      }
    }
    if (best) out.push({ state: best.state, cycles: best.cycles, from: best.from, to: best.to });
  }
  return out.sort((a, b) => b.cycles - a.cycles);
}

/**
 * The tip she has taken to. Proven: started at least twice and followed by a good outcome at least once.
 * Before any tip is proven, it is the best one she has started at all.
 */
function keptTip(ctx: PersonalContext): { id: string; proven: boolean } | null {
  const known = Object.keys(ctx.tipStats).filter((id) => TIPS[id] && ctx.tipStats[id].notForMe < 2 && ctx.tipStats[id].started >= 1);
  const best = (ids: string[]) => [...ids].sort((x, y) => tipScore(ctx, y) - tipScore(ctx, x) || ctx.tipStats[y].helped - ctx.tipStats[x].helped)[0];
  const proven = known.filter((id) => ctx.tipStats[id].started >= 2 && ctx.tipStats[id].helped >= 1);
  if (proven.length) return { id: best(proven), proven: true };
  return known.length ? { id: best(known), proven: false } : null;
}

export interface Insight { id: string; title: string; detail: string }
export interface PlanItem { id: string; text: string; veto: string | null; vetoed: boolean }
export interface WeekDay { day: number; label: string; date: string; shown: number; engaged: number; states: StateId[]; cycleDay: number | null; today: boolean }

export interface Weekly {
  /** A weekly summary has been computed at least once. */
  ready: boolean;
  /** Computed and not opened yet. */
  fresh: boolean;
  early: boolean;
  title: string;
  insights: Insight[];
  plan: PlanItem[];
  strip: WeekDay[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function weekly(w: World): Weekly {
  const { ctx, now, profile } = w;
  const day = dayOf(now, ctx.installedAt);
  const cycleMode = profile.mode === 'cycle';
  const early = day < 13;
  const picks: Insight[] = [];
  const clusters = cycleMode ? cycleClusters(ctx) : [];
  const repeat = clusters.find((c) => c.cycles >= 2);
  const once = clusters.find((c) => c.cycles === 1);
  const newCycleSeen = ctx.day1s.some((d) => d >= 0);

  if (repeat) {
    picks.push({
      id: 'repeat',
      title: `${STATE_NAME_APP[repeat.state]} around ${dayRange(repeat.from, repeat.to)}: ${repeat.cycles === 2 ? 'twice now' : `${repeat.cycles} cycles running`}`,
      detail: 'It showed up at the same point of the cycle each time. I will give you a heads-up the evening before.',
    });
  }

  // Before and after: last seven nights against the seven before.
  const nights = ctx.daily.filter((d) => d.lateScrollMin !== null && d.sleepHours !== null);
  const last = nights.filter((d) => d.day > day - 7 && d.day <= day);
  const prev = nights.filter((d) => d.day > day - 14 && d.day <= day - 7);
  if (last.length >= 5 && prev.length >= 5) {
    const lateNow = mean(last.map((d) => d.lateScrollMin!)), lateWas = mean(prev.map((d) => d.lateScrollMin!));
    const sleepNow = mean(last.map((d) => d.sleepHours!)), sleepWas = mean(prev.map((d) => d.sleepHours!));
    if (lateWas - lateNow >= 5) {
      picks.push({ id: 'late', title: `Late scrolling is down: ${Math.round(lateWas)} to ${Math.round(lateNow)} min a night`, detail: 'Compared with the week before.' });
    } else if (sleepNow - sleepWas >= 0.2) {
      picks.push({ id: 'sleep', title: `Sleep is up: ${sleepWas.toFixed(1)} to ${sleepNow.toFixed(1)} h a night`, detail: 'Compared with the week before.' });
    } else if (lateNow - lateWas >= 10) {
      picks.push({ id: 'late-up', title: `Late scrolling is up: ${Math.round(lateWas)} to ${Math.round(lateNow)} min a night`, detail: 'After two long late scrolls in a week, I offer a way out of the next one.' });
    }
  }

  // This week: the state that showed up most, and what it tended to follow.
  const week = ctx.stateDays.filter((s) => s.day > day - 7 && s.day <= day && s.state !== 'fine');
  let top: { state: StateId; days: number } | null = null;
  for (const state of LOW) {
    const days = new Set(week.filter((s) => s.state === state).map((s) => s.day)).size;
    if (days >= 2 && (!top || days > top.days)) top = { state, days };
  }
  if (top) {
    const entries = week.filter((s) => s.state === top!.state);
    let link = 'No clear link to anything yet.';
    let bestTag: { tag: Tag; n: number } | null = null;
    for (const tag of Object.keys(TAG_PHRASE) as Tag[]) {
      const n = entries.filter((e) => e.tags.includes(tag)).length;
      if (n && (!bestTag || n > bestTag.n)) bestTag = { tag, n };
    }
    if (bestTag && bestTag.n / entries.length >= 0.6) link = `${bestTag.n} of ${entries.length} came after ${TAG_PHRASE[bestTag.tag]}.`;
    picks.push({ id: 'week-state', title: `${STATE_NAME_APP[top.state]} on ${top.days} days this week`, detail: link });
  }

  // The tip that has earned its place. The plan below speaks about the same one.
  const keep = keptTip(ctx);
  if (keep && keep.proven) {
    const st = ctx.tipStats[keep.id];
    const after = TIPS[keep.id].action.kind === 'reminder' ? 'The night after, you slept more or scrolled less.' : 'Afterwards you put the phone down or moved.';
    picks.push({
      id: 'tip',
      title: `"${TIPS[keep.id].text}" worked ${st.helped} of ${st.started} times`,
      detail: `${after} ${ctx.vetoed.includes(keep.id) ? 'You turned it off, so I will not offer it.' : 'I will keep offering it.'}`,
    });
  }

  if (!repeat && once && newCycleSeen) {
    picks.push({ id: 'once', title: `${STATE_NAME_APP[once.state]} around ${dayRange(once.from, once.to)}: seen once`, detail: 'One cycle is not a pattern yet. I will watch for it next time.' });
  }

  const windows = bestWindows(ctx);
  if (windows[0]) picks.push({ id: 'window', title: `You answer most between ${windows[0].label}`, detail: 'A time of day you never answer gets no more questions.' });

  if (!picks.length) picks.push({ id: 'early', title: 'Still getting to know you', detail: 'A few more answers and patterns will start to show up here.' });

  // Next week I'll try...
  const plan: PlanItem[] = [];
  const item = (id: string, text: string, veto: string | null) => plan.push({ id, text, veto, vetoed: veto !== null && ctx.vetoed.includes(veto) });
  if (windows[0]) item('window', 'Skip the hours you never answer', 'window');
  if (keep) item('tip', keep.proven ? `Keep offering ${TIPS[keep.id].name}` : `Offer ${TIPS[keep.id].name} again`, keep.id);
  const ahead = repeat ?? (newCycleSeen ? once : undefined);
  if (cycleMode && ahead) item('lookahead', `Heads-up before ${dayRange(ahead.from, ahead.to)}`, 'lookahead');
  for (const [id, s] of Object.entries(ctx.tipStats)) if (TIPS[id] && s.notForMe >= 2) item(`drop-${id}`, `Stop offering ${TIPS[id].name}`, null);
  const pace = budget(ctx, profile, now);
  item('pace', pace.perWeek !== null ? `At most ${pace.perWeek} questions a week` : `At most ${pace.perDay} question${pace.perDay === 1 ? '' : 's'} a day`, null);

  const strip: WeekDay[] = [];
  for (let d = day - 6; d <= day; d++) {
    const t = at(d, 12, 0, ctx.installedAt);
    const row = ctx.daily.find((x) => x.day === d);
    strip.push({
      day: d, label: WEEKDAYS[new Date(t).getUTCDay()], date: fmtShortDate(t), shown: row?.shown ?? 0, engaged: row?.engaged ?? 0,
      states: [...new Set(ctx.stateDays.filter((s) => s.day === d && s.state !== 'fine').map((s) => s.state))],
      cycleDay: cycleMode ? cycleDayOn(d, ctx.day1s) : null, today: d === day,
    });
  }

  return {
    ready: ctx.weekly.readyDay !== null,
    fresh: ctx.weekly.readyDay !== null && ctx.weekly.openedDay !== ctx.weekly.readyDay,
    early,
    title: early ? 'Early days' : 'This week',
    insights: picks.slice(0, 3),
    plan: plan.slice(0, 5),
    strip,
  };
}

// ---- The series behind the charts. Numbers only: the screen decides how to draw them. ----

export interface Night { day: number; label: string; date: string; value: number | null; today: boolean }
export interface Nightly {
  nights: Night[];
  /** Average over this stretch, and over the stretch of the same length before it. Null when nothing was measured. */
  mean: number | null;
  before: number | null;
}

const INITIAL = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Sleep or late scrolling, night by night. A week is labelled by weekday, anything longer by the date of each Monday. */
export function nightly(w: World, key: 'sleepHours' | 'lateScrollMin', span = 7): Nightly {
  const { ctx, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const valueOn = (d: number) => ctx.daily.find((x) => x.day === d)?.[key] ?? null;
  const avg = (from: number, to: number) => {
    const xs: number[] = [];
    for (let d = from; d <= to; d++) { const v = valueOn(d); if (v !== null) xs.push(v); }
    return xs.length ? mean(xs) : null;
  };
  const nights: Night[] = [];
  for (let d = day - span + 1; d <= day; d++) {
    const t = at(d, 12, 0, ctx.installedAt);
    const weekday = new Date(t).getUTCDay();
    nights.push({
      day: d, date: fmtShortDate(t), value: d < 0 ? null : valueOn(d), today: d === day,
      label: span <= 7 ? INITIAL[weekday] : weekday === 1 ? String(new Date(t).getUTCDate()) : '',
    });
  }
  return { nights, mean: avg(Math.max(0, day - span + 1), day), before: avg(Math.max(0, day - 2 * span + 1), day - span) };
}

export interface MapRow { state: Low; /** One number per column: in how many cycles (or, by day, whether) it showed up. */ cells: number[]; total: number }
export interface CycleMap {
  /** Columns: cycle days 1 to `length`. A longer cycle's extra days fall in the last one. */
  length: number;
  today: number | null;
  rows: MapRow[];
  /** The one thing worth saying about it: a state that keeps showing up at the same point. */
  finding: Cluster | null;
}

/** Every state she has confirmed, laid over the days of the cycle: darker where it has shown up in more cycles. */
export function cycleMap(w: World, maxRows = 5): CycleMap {
  const { ctx, now } = w;
  const length = cycleLength(ctx.day1s);
  const rows: MapRow[] = [];
  for (const state of LOW) {
    const seen: Set<number>[] = Array.from({ length }, () => new Set<number>());
    for (const s of ctx.stateDays) {
      if (s.state !== state || s.cycleDay === null) continue;
      seen[Math.min(length, s.cycleDay) - 1].add(cycleIndexOf(s.day, ctx.day1s));
    }
    const cells = seen.map((x) => x.size);
    const total = cells.reduce((a, b) => a + b, 0);
    if (total) rows.push({ state, cells, total });
  }
  rows.sort((a, b) => b.total - a.total);
  const clusters = cycleClusters(ctx);
  const repeat = clusters.find((c) => c.cycles >= 2);
  const once = ctx.day1s.some((d) => d >= 0) ? clusters.find((c) => c.cycles === 1) : undefined;
  const cd = cycleDayOn(dayOf(now, ctx.installedAt), ctx.day1s);
  return { length, today: cd === null ? null : Math.min(length, cd), rows: rows.slice(0, maxRows), finding: repeat ?? once ?? null };
}

export interface Lanes { days: { day: number; label: string; date: string; today: boolean }[]; rows: MapRow[] }

/** Symptom-led mode: no cycle, so the same rows are laid over the last days instead. */
export function lanes(w: World, span = 14, maxRows = 5): Lanes {
  const { ctx, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const days: Lanes['days'] = [];
  for (let d = day - span + 1; d <= day; d++) {
    const t = at(d, 12, 0, ctx.installedAt);
    days.push({ day: d, label: INITIAL[new Date(t).getUTCDay()], date: fmtShortDate(t), today: d === day });
  }
  const rows: MapRow[] = [];
  for (const state of LOW) {
    const cells = days.map((d) => (ctx.stateDays.some((s) => s.state === state && s.day === d.day) ? 1 : 0));
    const total = cells.reduce((a: number, b) => a + b, 0);
    if (total) rows.push({ state, cells, total });
  }
  rows.sort((a, b) => b.total - a.total);
  return { days, rows: rows.slice(0, maxRows) };
}

export interface TipBar { id: string; name: string; started: number; helped: number }

/** The tips she has taken, best first: how often each was followed by a good outcome. */
export function tipBars(ctx: PersonalContext, max = 4): TipBar[] {
  return Object.entries(ctx.tipStats)
    .filter(([id, s]) => TIPS[id] && s.started >= 1 && s.notForMe < 2)
    .map(([id, s]) => ({ id, name: TIPS[id].name, started: s.started, helped: Math.min(s.helped, s.started) }))
    .sort((a, b) => b.helped - a.helped || b.started - a.started)
    .slice(0, max);
}

export interface CycleStats {
  cycleDay: number | null;
  length: number;
  /** Cycle starts on record, imported ones included. */
  starts: number;
  /** Null until there are enough cycles to say. */
  regular: boolean | null;
  /** Days until the next predicted start: negative once it has passed. Null when nothing can be predicted. */
  nextIn: number | null;
  phase: string | null;
}

export function cycleStats(w: World): CycleStats {
  const { ctx, now, profile } = w;
  const day = dayOf(now, ctx.installedAt);
  const length = cycleLength(ctx.day1s);
  const cycleDay = cycleDayOn(day, ctx.day1s);
  const hormonal = profile.contraception === 'hormonal';
  const win = day1Window(day, ctx.day1s);
  return {
    cycleDay, length, starts: ctx.day1s.length,
    regular: cycleLengths(ctx.day1s).length >= 3 ? !isIrregular(ctx.day1s) : null,
    // With hormonal contraception nothing is predicted and no phase is named.
    nextIn: hormonal || win.predicted === null || cycleDay === null ? null : win.predicted - day,
    phase: hormonal || cycleDay === null || cycleDay > length ? null : PHASE_NAME_APP[phaseOf(cycleDay, length)],
  };
}

export interface CycleRow { label: string; phase: string; current: boolean; states: { state: StateId; cycles: number }[] }
export interface CycleView { cycleDay: number | null; length: number; starts: number; recorded: number; irregular: boolean; rows: CycleRow[] }

/** The in-app cycle view: each stretch of the cycle, and what has shown up in it. A plain list, not a wheel. */
export function cycleView(w: World): CycleView {
  const { ctx, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const length = cycleLength(ctx.day1s);
  const cycleDay = cycleDayOn(day, ctx.day1s);
  const rows = stretches(length).map((s) => {
    const states = LOW.map((state) => ({
      state: state as StateId,
      cycles: new Set(ctx.stateDays.filter((x) => x.state === state && x.cycleDay !== null && x.cycleDay >= s.from && x.cycleDay <= s.to).map((x) => cycleIndexOf(x.day, ctx.day1s))).size,
    })).filter((x) => x.cycles > 0).sort((a, b) => b.cycles - a.cycles);
    return { label: s.label, phase: PHASE_NAME_APP[phaseOf(Math.min(s.from + 1, length), length)], current: cycleDay !== null && cycleDay >= s.from && cycleDay <= s.to, states };
  });
  return { cycleDay, length, starts: ctx.day1s.length, recorded: ctx.day1s.filter((d) => d >= 0).length, irregular: isIrregular(ctx.day1s), rows };
}

export interface TimelineDay { day: number; date: string; states: StateId[] }

/** Symptom-led mode: no cycle, just what showed up on which day. Most recent first. */
export function timeline(w: World, days = 14): TimelineDay[] {
  const { ctx, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const out: TimelineDay[] = [];
  for (let d = day; d > day - days && d >= Math.min(0, day); d--) {
    out.push({ day: d, date: fmtShortDate(at(d, 12, 0, ctx.installedAt)), states: [...new Set(ctx.stateDays.filter((s) => s.day === d && s.state !== 'fine').map((s) => s.state))] });
  }
  return out;
}

export interface Report { ready: boolean; rows: { label: string; value: string }[]; text: string }

/** A plain history she can take to a clinician. Her words and her numbers, no interpretation. */
export function historyReport(w: World): Report {
  const { ctx, now, profile } = w;
  const day = dayOf(now, ctx.installedAt);
  const rows: { label: string; value: string }[] = [];
  rows.push({ label: 'Tracked since', value: fmtFullDate(ctx.installedAt) });
  if (profile.mode === 'cycle') {
    const lengths = cycleLengths(ctx.day1s);
    rows.push({ label: 'Cycle starts on record', value: String(ctx.day1s.length) });
    if (lengths.length) {
      rows.push({ label: 'Cycle length', value: `${Math.min(...lengths)} to ${Math.max(...lengths)} days, ${Math.round(mean(lengths))} on average` });
      rows.push({ label: 'Regularity', value: isIrregular(ctx.day1s) ? 'Varies by more than a week' : 'Steady' });
    }
    for (const c of cycleClusters(ctx).filter((x) => x.cycles >= 2).slice(0, 4)) {
      rows.push({ label: STATE_NAME_APP[c.state], value: `Cycle ${dayRange(c.from, c.to)}, in ${c.cycles} cycles` });
    }
  } else {
    for (const state of LOW) {
      const n = new Set(ctx.stateDays.filter((s) => s.state === state && s.day > day - 30).map((s) => s.day)).size;
      if (n) rows.push({ label: STATE_NAME_APP[state], value: `${n} day${n > 1 ? 's' : ''} in the last 30` });
    }
  }
  const lowMood = new Set(ctx.stateDays.filter((s) => s.state === 'down' && s.day > day - 30).map((s) => s.day)).size;
  rows.push({ label: 'Low-mood days, last 30', value: String(lowMood) });
  rows.push({ label: 'Severe pain marked', value: `${ctx.severePain} time${ctx.severePain === 1 ? '' : 's'}` });
  const nights = ctx.daily.filter((d) => d.day > day - 30 && d.sleepHours !== null);
  if (nights.length) rows.push({ label: 'Sleep, last 30 nights', value: `${mean(nights.map((d) => d.sleepHours!)).toFixed(1)} h on average` });
  const helped = Object.entries(ctx.tipStats).filter(([id, s]) => TIPS[id] && s.helped > 0).sort((a, b) => b[1].helped - a[1].helped).slice(0, 3);
  if (helped.length) rows.push({ label: 'What helped', value: helped.map(([id, s]) => `${TIPS[id].text.replace(/\?$/, '')} (${s.helped})`).join('; ') });
  const cycles = ctx.day1s.filter((d) => d >= 0).length;
  const ready = profile.mode === 'cycle' ? cycles >= 3 : day >= 60;
  return { ready, rows, text: rows.map((r) => `${r.label}: ${r.value}`).join('\n') };
}
