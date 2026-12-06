// Longitudinal usage: what happens after 1 day, 3 days, a week, two weeks, a month, two months, six months.
//
// This runs the real engine, day by day, against a "simulated her": a seeded model of one woman's
// cycle, sleep, scrolling rhythm and reactions. The companion never sees her model, only what a phone would.
// Nothing about the timeline is scripted here; frequency and confidence fall out of the rules.

import { MIN, at, dayOf, hourOf, minuteOfHour, weekdayOf } from './clock';
import { RULES } from './config';
import { cycleDayOn } from './cycle';
import { beginTip, evaluate, finishAction, housekeeping, openWeekly, reply, selfLog, showNudge } from './engine';
import { APP_LABEL } from './idle';
import { nudgesPerWeek } from './log';
import { cycleClusters } from './patterns';
import { kindCount, quietDays, recordHelpedAnswer, recordIgnored, recordTipNotForMe, recordTipShown, statesToday } from './personalContext';
import { bestWindows, budget, listOf, slowedKinds, windowStats } from './rules';
import { settleWatches } from './outcome';
import { applyAction } from './signals';
import { TIPS } from './tips';
import type { AppId, Nudge, StateId, World } from './types';
import { completeSetup, freshWorld } from './world';
import { STATE_NAME_APP } from '../copy';

export interface Stop { id: string; day: number; label: string; after: string }

export const STOPS: Stop[] = [
  { id: 'd1', day: 1, label: 'Day 1', after: 'After 1 day' },
  { id: 'd3', day: 3, label: 'Day 3', after: 'After 3 days' },
  { id: 'w1', day: 7, label: 'Week 1', after: 'After a week' },
  { id: 'w2', day: 14, label: 'Week 2', after: 'After 2 weeks' },
  { id: 'm1', day: 30, label: 'Month 1', after: 'After a month' },
  { id: 'm2', day: 60, label: 'Month 2', after: 'After 2 months' },
  { id: 'm6', day: 180, label: 'Month 6', after: 'After 6 months' },
];

export const QUIET_DAYS = 14;

/** Imported from Apple Health at setup: install day is day 22 of her cycle. */
export const IMPORTED_STARTS = [-50, -21];
/** Her real cycle starts. Only she knows these; the companion has to ask. */
const HER_STARTS = [...IMPORTED_STARTS, 8, 37, 66, 94, 124, 153, 182, 211, 240];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

interface Her {
  rand: () => number;
  /** How she really feels today. */
  state: StateId;
  stepsTotal: number;
  daylightTotal: number;
  /** Wind-downs she has taken. Each one nudges her late scrolling down a little. */
  habit: number;
  /** She set a reminder for tonight. */
  windDown: boolean;
  /** From this day on she stops answering. */
  quietFrom: number | null;
  /** One tip she never takes. */
  dislikes: string;
  onNudge?: (n: Nudge, where: string) => void;
}

const gauss = (r: () => number, mean: number, sd: number) => mean + sd * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const int = (r: () => number, n: number) => Math.floor(r() * n);

/** 05:00: last night and today, as her body and her habits would have it. */
function wake(her: Her, w: World, d: number) {
  const r = her.rand;
  const cd = cycleDayOn(d, HER_STARTS) ?? 15;
  const lateLuteal = cd >= 23;
  const wd = weekdayOf(at(d, 12));
  const workday = wd >= 1 && wd <= 5;

  let late = gauss(r, lateLuteal ? 46 : 20, 14) - her.habit * 2.5;
  if (her.windDown) late -= 22;
  late = clamp(late, 0, 110);
  const sleep = clamp(gauss(r, 7.3, 0.45) - (late >= 30 ? 0.9 : 0) - (lateLuteal ? 0.35 : 0) - (cd <= 2 ? 0.3 : 0) + (her.windDown ? 0.3 : 0), 4.6, 9);
  const heavy = workday && r() < 0.3;
  const lowMusic = lateLuteal && r() < 0.35;
  her.stepsTotal = clamp(gauss(r, workday ? 6500 : 8200, 2200), 900, 16000);
  her.daylightTotal = clamp(gauss(r, 32, 18), 2, 120);
  her.windDown = false;

  const hrv = Math.round(gauss(r, lateLuteal ? -6 : 1, 5) - (sleep < 6.2 ? 6 : 0));
  w.signals = {
    sleepHours: Math.round(sleep * 10) / 10,
    hrvDelta: hrv,
    tempDelta: Math.round(gauss(r, lateLuteal ? 0.35 : 0, 0.1) * 10) / 10,
    steps: 0,
    daylightMin: 0,
    calendarLoad: heavy ? 'heavy' : workday ? 'normal' : 'light',
    weatherC: Math.round(gauss(r, 7, 3)),
    roomWarm: false,
    lateScrollMin: Math.round(late),
    lateEats: late >= 45 && r() < 0.3,
    musicMood: lowMusic ? 'low' : 'neutral',
  };

  const roll = r();
  const short = sleep < 6.2;
  // Her patterns are fairly steady, which is the premise of the product. Some findings hold for her, some never do.
  her.state =
    cd <= 2 ? (roll < 0.92 ? 'achy' : 'fine')
    : cd === 3 ? (roll < 0.5 ? 'achy' : 'fine')
    : short ? (lateLuteal ? (roll < 0.9 ? 'foggy' : 'fine') : roll < 0.85 ? 'lowEnergy' : 'fine')
    : lateLuteal && heavy ? (roll < 0.8 ? 'tense' : 'fine')
    : heavy && hrv <= -10 ? (roll < 0.6 ? 'tense' : 'fine')
    : lateLuteal && lowMusic ? (roll < 0.7 ? 'down' : 'fine')
    : her.daylightTotal < 12 && her.stepsTotal < 3500 ? (roll < 0.5 ? 'down' : 'fine')
    : 'fine';
}

/** Moves the clock, and lets steps and daylight build up through the day. */
function setClock(her: Her, w: World, t: number) {
  w.now = Math.max(w.now, t);
  const h = hourOf(w.now) + minuteOfHour(w.now) / 60;
  const f = clamp((h - 7) / 13, 0, 1);
  w.signals.steps = Math.max(w.signals.steps, Math.round(her.stepsTotal * f));
  w.signals.daylightMin = Math.max(w.signals.daylightMin, Math.round(her.daylightTotal * clamp((h - 8) / 9, 0, 1)));
}

/** States that feel alike. Asked about one while in the other, she often says yes. */
const KIN: Partial<Record<StateId, StateId>> = { lowEnergy: 'foggy', foggy: 'lowEnergy', tense: 'down', down: 'tense' };

function answer(her: Her, w: World, n: Nudge): string {
  const day = dayOf(w.now, w.ctx.installedAt);
  if (n.kind === 'checkin') {
    if (her.state === n.lowState) return 'low';
    if (KIN[her.state] === n.lowState && her.rand() < 0.6) return 'low';
    return her.rand() < 0.6 ? 'ok' : 'good';
  }
  if (n.kind === 'confirm') return her.state === n.state || (KIN[her.state] === n.state && her.rand() < 0.4) ? 'yes' : 'no';
  if (n.kind === 'day1') {
    if (n.variant === 'end') return (cycleDayOn(day, HER_STARTS) ?? 9) >= 6 || her.rand() < 0.6 ? 'yes' : 'no';
    const known = w.ctx.day1s.length ? Math.max(...w.ctx.day1s) : -999;
    const start = HER_STARTS.find((s) => s <= day && s > known + 10);
    if (start === undefined) return 'no';
    if (start === day) return 'yes';
    return n.replies.some((r) => r.id === 'earlier') ? 'earlier' : 'yes';
  }
  return 'start';
}

/** `offered` is false when the nudge itself carried the tip (a way out, a heads-up). */
function doTip(her: Her, w: World, tipId: string, state: StateId, offered = true) {
  const tip = TIPS[tipId];
  beginTip(w, tipId, offered);
  if (tip.action.kind === 'timer') setClock(her, w, w.now + tip.action.minutes * MIN);
  if (tip.action.kind === 'reminder') { her.windDown = true; her.habit = Math.min(8, her.habit + 1); }
  // Putting the phone down late at night shortens that night's scroll too.
  if (tip.action.kind === 'closeApp' && (hourOf(w.now) >= 22 || hourOf(w.now) < 4)) { her.windDown = true; her.habit = Math.min(8, her.habit + 0.5); }
  applyAction(w.signals, tipId);
  finishAction(w, tipId, state);
  // Most of the time she puts the phone down afterwards.
  if (tip.action.kind === 'closeApp' || her.rand() < 0.7) w.session = null;
}

function offerTips(her: Her, w: World, tips: string[], state: StateId, where: string) {
  for (const id of tips) {
    recordTipShown(w.ctx, id, w.now, where);
    if (id === her.dislikes) { recordTipNotForMe(w.ctx, id, w.now); continue; }
    const roll = her.rand();
    if (roll < 0.65) { doTip(her, w, id, state); return; }
    if (roll >= 0.85) return; // she let it go
    // otherwise: "Another"
  }
}

function react(her: Her, w: World, n: Nudge, engageP: number) {
  showNudge(w, n);
  her.onNudge?.(n, 'island');
  const roll = her.rand();
  if (roll >= engageP) {
    if (engageP > 0 && roll < engageP + 0.07) { reply(w, n, 'notnow'); return; }
    recordIgnored(w.ctx, n, w.now + RULES.restingMinutes * MIN, APP_LABEL[w.session?.app ?? 'home']);
    return;
  }
  const out = reply(w, n, answer(her, w, n));
  if (out.startTip) doTip(her, w, out.startTip, n.state, false);
  else if (out.tips.length && out.state) offerTips(her, w, out.tips, out.state, 'island');
}

function session(her: Her, w: World, start: number, minutes: number, app: AppId, engageP: number, searching: boolean) {
  setClock(her, w, Math.max(start, w.now + MIN));
  const began = w.now;
  w.session = { id: `s${began}`, app, startedAt: began, scrolls: 0, lastScrollAt: null, lastTypingAt: searching ? began : null, searchFocused: searching };
  const end = began + minutes * MIN;
  while (w.session && w.now < end) {
    setClock(her, w, w.now + MIN);
    w.session.scrolls++;
    w.session.lastScrollAt = w.now;
    if (searching) w.session.lastTypingAt = w.now;
    if (w.ctx.watches.length) settleWatches(w);
    const ev = evaluate(w);
    if (ev.show && ev.nudge) react(her, w, ev.nudge, engageP);
  }
  w.session = null;
}

function tick(her: Her, w: World, t: number) {
  setClock(her, w, t);
  housekeeping(w);
}

/** Early evening, phone in hand but not scrolling: the widget, the weekly patterns. */
function evening(her: Her, w: World, d: number) {
  const r = her.rand;
  const ctx = w.ctx;
  setClock(her, w, at(d, 19, 20));
  const unlogged = her.state !== 'fine' && !statesToday(ctx, d).some((s) => s.state !== 'fine');
  if (ctx.pending && r() < 0.4) {
    const n = ctx.pending;
    showNudge(w, n, 'widget');
    her.onNudge?.(n, 'widget');
    const out = reply(w, n, answer(her, w, n));
    if (out.startTip) doTip(her, w, out.startTip, n.state, false);
    else if (out.tips.length && out.state && r() < 0.5) offerTips(her, w, out.tips, out.state, 'widget');
  } else if (unlogged && r() < 0.12) {
    const tips = selfLog(w, her.state, 'the home-screen widget');
    if (tips.length && r() < 0.5) offerTips(her, w, tips, her.state, 'widget');
  }
  if (ctx.askHelped && r() < 0.6) recordHelpedAnswer(ctx, r() < 0.75, w.now);
  if (ctx.weekly.readyDay === d && r() < 0.7) { setClock(her, w, at(d, 19, 40)); openWeekly(w); }
}

function liveDay(her: Her, w: World, d: number, onDay?: SimOptions['onDay']) {
  const r = her.rand;
  wake(her, w, d);
  onDay?.(d, her.state, w);
  const quiet = her.quietFrom !== null && d >= her.quietFrom;
  const wd = weekdayOf(at(d, 12));
  const workday = wd >= 1 && wd <= 5;
  const lateLuteal = (cycleDayOn(d, HER_STARTS) ?? 15) >= 23;
  tick(her, w, at(d, 8, 5));
  // She answers at lunch and in the evening. In the afternoon she is at work and rarely does.
  if (r() < (workday ? 0.9 : 0.6)) session(her, w, at(d, 12, 20 + int(r, 60)), 8 + int(r, 11), 'feed', quiet ? 0 : 0.75, false);
  if (r() < 0.6) session(her, w, at(d, 15, 30 + int(r, 90)), 6 + int(r, 9), 'clips', quiet ? 0 : 0.15, false);
  if (r() < 0.2) session(her, w, at(d, 18, int(r, 45)), 5 + int(r, 8), 'shop', 0, true);
  tick(her, w, at(d, 19, 5));
  if (!quiet) evening(her, w, d);
  if (r() < 0.95) session(her, w, at(d, 20, 45 + int(r, 85)), (lateLuteal ? 24 : 16) + int(r, 22), 'clips', quiet ? 0 : 0.85, false);
  tick(her, w, at(d, 23, 30));
}

export interface SimOptions {
  seed?: number;
  /** She stops answering from this day on. */
  quietFrom?: number | null;
  /** Called for every nudge that reaches her. Used by tests. */
  onNudge?: (n: Nudge, where: string) => void;
  /** Called each morning with how she really feels that day. Used by tests. */
  onDay?: (day: number, state: StateId, w: World) => void;
}

/** Cast with seed.test.ts: a run that shows every stage of the timeline. One example, not a forecast. */
export const DEFAULT_SEED = 16;

/** She stops answering on `fromDay`. Runs on until the island has gone silent (two weeks or a little more). */
export function simulateQuiet(fromDay: number, seed = DEFAULT_SEED): World {
  let w = simulate(fromDay + QUIET_DAYS, { seed, quietFrom: fromDay });
  for (let extra = 1; extra <= 10 && quietDays(w.ctx, w.now) < RULES.quietSilentDays; extra++) {
    w = simulate(fromDay + QUIET_DAYS + extra, { seed, quietFrom: fromDay });
  }
  return w;
}

/** Runs `days` full days from a fresh install and lands at 12:40 on the day after. */
export function simulate(days: number, opts: SimOptions = {}): World {
  const her: Her = {
    rand: mulberry(opts.seed ?? DEFAULT_SEED), state: 'fine', stepsTotal: 6000, daylightTotal: 30, habit: 0, windDown: false,
    quietFrom: opts.quietFrom ?? null, dislikes: 'note', onNudge: opts.onNudge,
  };
  const w = completeSetup(freshWorld(), { imported: IMPORTED_STARTS });
  for (let d = 0; d < days; d++) liveDay(her, w, d, opts.onDay);
  wake(her, w, days);
  tick(her, w, at(days, 12, 40));
  return w;
}

export interface StageSummary {
  knows: string[];
  does: string[];
  sees: string[];
  guard: string[];
  kpi: string[];
  weeks: { week: number; shown: number; engaged: number }[];
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');

/** What the companion knows, does and shows right now, read straight from personal context. */
export function stageSummary(w: World): StageSummary {
  const { ctx, profile, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const lows = ctx.stateDays.filter((s) => s.state !== 'fine');
  const recorded = ctx.day1s.filter((d) => d >= 0).length;
  const imported = ctx.day1s.length - recorded;
  const windows = bestWindows(ctx);
  const clusters = profile.mode === 'cycle' ? cycleClusters(ctx) : [];
  const b = budget(ctx, profile, now);
  const from = Math.max(0, day - 13);
  const checkins = kindCount(ctx, 'checkin', from, day), confirms = kindCount(ctx, 'confirm', from, day);
  const wayouts = kindCount(ctx, 'wayout', from, day), aheads = kindCount(ctx, 'lookahead', from, day), day1s = kindCount(ctx, 'day1', from, day);
  const weekShown = ctx.daily.filter((d) => d.day > day - 7 && d.day <= day).reduce((a, d) => a + d.shown, 0);
  const halved = slowedKinds(ctx);
  const bestTip = Object.entries(ctx.tipStats).filter(([id, s]) => TIPS[id] && s.helped > 0).sort((a, c) => c[1].helped - a[1].helped)[0];
  const dropped = Object.entries(ctx.tipStats).filter(([id, s]) => TIPS[id] && s.notForMe >= 2).map(([id]) => TIPS[id].text);
  const quiet = quietDays(ctx, now);

  const knows: string[] = [];
  knows.push(lows.length < 2 ? `${lows.length} confirmed state${lows.length === 1 ? '' : 's'}: no personal patterns yet` : `${lows.length} confirmed states on ${new Set(lows.map((s) => s.day)).size} days`);
  if (profile.mode === 'cycle') knows.push(recorded ? `${recorded} cycle start${recorded > 1 ? 's' : ''} confirmed here, ${imported} imported` : `${imported} cycle starts imported, none confirmed here yet`);
  knows.push(windows[0] ? `She answers most between ${windows[0].label}` : 'Not yet known when she answers');
  if (bestTip) knows.push(`"${TIPS[bestTip[0]].text}" has worked ${bestTip[1].helped} time${bestTip[1].helped === 1 ? '' : 's'}`);
  for (const c of clusters.filter((x) => x.cycles >= 1 && recorded >= 1).slice(0, 2)) {
    knows.push(`${STATE_NAME_APP[c.state]} around day${c.from === c.to ? ` ${c.from}` : `s ${c.from} to ${c.to}`}: ${c.cycles === 1 ? 'seen once' : `seen in ${c.cycles} cycles`}`);
  }

  const does: string[] = [b.why, `Last 7 days: ${weekShown} nudge${weekShown === 1 ? '' : 's'}`];
  const mix = [[checkins, 'check-in'], [confirms, 'stated guess'], [wayouts, 'way out'], [aheads, 'heads-up'], [day1s, 'Day 1']].filter(([n]) => (n as number) > 0).map(([n, k]) => `${n} ${k}${(n as number) > 1 && k !== 'Day 1' ? (k === 'stated guess' ? 'es' : 's') : ''}`);
  does.push(mix.length ? `Last 14 days: ${mix.join(', ')}` : 'Last 14 days: nothing asked');
  if (quiet >= RULES.quietSilentDays) does.push(`No answer for ${quiet} days: the island is silent, one question waits in the app`);

  const sees: string[] = [];
  if (ctx.weekly.readyDay !== null) sees.push(`Weekly patterns: opened ${ctx.kpi.weeklyOpens} time${ctx.kpi.weeklyOpens === 1 ? '' : 's'}`);
  else sees.push('Weekly patterns arrive on the first Sunday evening');
  if (profile.mode === 'cycle') sees.push(recorded ? `Cycle view filled for ${recorded} cycle${recorded > 1 ? 's' : ''}` : 'Cycle view: imported dates only');
  if (ctx.pinkOn) sees.push('Pink clock is on');

  const guard: string[] = [];
  if (halved.length) guard.push(`Two ignores in a row: ${listOf(halved)} shown less often`);
  if (ctx.kpi.wrongGuesses) guard.push(`"Not really" ${ctx.kpi.wrongGuesses} time${ctx.kpi.wrongGuesses > 1 ? 's' : ''}: each counted double`);
  if (dropped.length) guard.push(`No longer offered: ${dropped.map((t) => `"${t}"`).join(', ')}`);
  for (const win of windowStats(ctx).filter((x) => x.shown >= 3 && x.engaged === 0)) guard.push(`Never answered between ${win.label}: it stopped asking then`);
  if (ctx.kpi.snoozed) guard.push(`"Not now" ${ctx.kpi.snoozed} time${ctx.kpi.snoozed > 1 ? 's' : ''}: 3 quiet hours each`);
  if (!guard.length) guard.push('Nothing has needed guarding yet');

  const k = ctx.kpi;
  const kpi = [
    `Answered ${k.engaged} of ${k.shown} nudges (${pct(k.engaged, k.shown)})`,
    `Started ${k.tipsStarted} of ${k.tipsShown} tips (${pct(k.tipsStarted, k.tipsShown)})`,
    `Good outcomes after ${k.positiveOutcomes} of ${ctx.actionsCompleted} actions`,
    `Stated guesses right: ${k.rightGuesses} of ${k.rightGuesses + k.wrongGuesses}`,
  ];
  return { knows, does, sees, guard, kpi, weeks: nudgesPerWeek(ctx, Math.max(0, day - 1)) };
}
