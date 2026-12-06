// Director presets. Each one is a world the engine can run from, set up so that one moment of the flow is about to happen.
// Most are cut from the simulated history (longitudinal.ts), so the log, the patterns and the event log are already full.
// Nothing here scripts the outcome: the nudge that appears is whatever the engine decides for that world.

import { MOOD_LABEL } from '../copy';
import { DAY, MIN, at, dayOf } from './clock';
import { cycleDayOn } from './cycle';
import { beginTip, evaluate, finishAction, housekeeping, reply, selfLog, showNudge } from './engine';
import { simulate } from './longitudinal';
import { recordTipShown } from './personalContext';
import { defaultSignals } from './signals';
import type { Nudge, Screen, Signals, StateId, World } from './types';
import { completeSetup, freshWorld, scrollSession } from './world';

export type TendTab = 'today' | 'patterns' | 'settings';

export interface Built {
  world: World;
  screen: Screen;
  /** The Director scrolls for her, so the moment arrives without touching the phone. */
  autoScroll: boolean;
  /** How fast the clock runs when the scene opens. Real time (1) unless the moment is about waiting. */
  speed?: number;
  shopQuery?: string;
  tendTab?: TendTab;
}

export interface Scenario {
  id: string;
  title: string;
  /** What this moment shows. Director only. */
  about: string;
  /** What to do or watch for. Director only. */
  todo: string;
  build: () => Built;
}

/** Makes room in the rules: nothing asked yet today, the week not used up, nothing snoozed or halved. */
function runway(w: World) {
  const { ctx, now } = w;
  const day = dayOf(now, ctx.installedAt);
  const older = ctx.nudgeTimes.filter((t) => t <= now - 7 * DAY);
  const thisWeek = ctx.nudgeTimes.filter((t) => t > now - 7 * DAY && dayOf(t, ctx.installedAt) < day);
  ctx.nudgeTimes = [...older, ...thisWeek.slice(-1)];
  ctx.lastNudgeAt = ctx.nudgeTimes.length ? ctx.nudgeTimes[ctx.nudgeTimes.length - 1] : null;
  ctx.snoozedUntil = null;
  ctx.pending = null;
  ctx.unanswered = 0;
  ctx.unansweredSince = null;
  ctx.nudgedSessions = [];
  for (const st of Object.values(ctx.nudgeStats)) { st.factor = 1; st.ignoreStreak = 0; }
  const row = ctx.daily.find((d) => d.day === day);
  if (row) { row.shown = 0; row.engaged = 0; row.kinds = {}; row.asked = []; row.actions = 0; }
  ctx.stateDays = ctx.stateDays.filter((s) => s.day !== day);
  ctx.watches = [];
}

const set = (w: World, s: Partial<Signals>) => Object.assign(w.signals, s);

/** Day 59 of the simulated history: day 23 of her cycle, after a short night and a long late scroll. */
function slump(hour = 13, minute = 10): World {
  const w = simulate(59);
  w.now = at(59, hour, minute);
  set(w, { sleepHours: 5.4, lateScrollMin: 50, hrvDelta: -8, tempDelta: 0.3, steps: 2600, daylightMin: 12, calendarLoad: 'normal', musicMood: 'neutral', lateEats: false, weatherC: 8, roomWarm: false });
  runway(w);
  // "A short night late in the cycle shows up as fog" has held for her every time so far.
  w.ctx.guess.F01 = { yes: Math.max(5, w.ctx.guess.F01?.yes ?? 0), no: 0 };
  housekeeping(w);
  return w;
}

/** She said how she was on an earlier day, from the app: it goes into her states and into her responses, as it would have then. */
function said(w: World, days: [day: number, hour: number, state: StateId][]) {
  for (const [day, hour, state] of days) {
    w.ctx.stateDays.push({ day, hour, state, cycleDay: cycleDayOn(day, w.ctx.day1s), source: 'self', tags: [] });
    w.ctx.thread.push({ t: at(day, hour, 0), from: 'her', kind: 'mood', text: MOOD_LABEL[state], mood: state });
  }
  w.ctx.stateDays.sort((a, b) => a.day - b.day || a.hour - b.hour);
  w.ctx.thread.sort((a, b) => a.t - b.t);
}

/**
 * The slump day at 17:40, for the Calendar scene. She has named her mood on most of the last ten days,
 * and this afternoon she said "Foggy" and asked for a wind-down reminder, so the month holds everything Tend writes:
 * how she felt, a reminder tonight, and her days ahead from tomorrow.
 */
function calendarDay(): World {
  const w = slump(16, 30);
  said(w, [[50, 19, 'tense'], [52, 20, 'fine'], [53, 8, 'lowEnergy'], [55, 11, 'fine'], [56, 20, 'fine'], [57, 18, 'tense'], [58, 21, 'lowEnergy']]);
  selfLog(w, 'foggy', 'the app');
  beginTip(w, 'windDown');
  finishAction(w, 'windDown', 'foggy');
  w.now = at(59, 17, 40);
  housekeeping(w);
  return w;
}

/** Answers the way a scripted her would, so short hand-made histories still go through the real engine. */
function live(w: World, day: number, hour: number, minute: number, answer: (n: Nudge) => string) {
  w.now = at(day, 8, 5);
  housekeeping(w);
  w.now = at(day, hour, minute);
  w.session = scrollSession('feed', w.now, 7);
  const ev = evaluate(w);
  if (ev.show && ev.nudge) {
    const n = ev.nudge;
    showNudge(w, n);
    const out = reply(w, n, answer(n));
    const tip = out.startTip ?? out.tips[0];
    const state = out.state ?? n.state;
    if (tip && state !== 'fine') {
      if (!out.startTip) recordTipShown(w.ctx, tip, w.now, 'island');
      beginTip(w, tip, !out.startTip);
      w.now += 2 * MIN;
      finishAction(w, tip, state);
    }
  }
  w.session = null;
  w.now = at(day, 19, 30);
  housekeeping(w);
  w.now = at(day, 23, 0);
  housekeeping(w);
}

/** Symptom-led, three weeks in: warm spells on warm days, most of them after a short night. */
function peri(): World {
  const w = completeSetup(freshWorld(), { profile: { lifeStage: 'peri', ageBand: '45 to 54' } });
  const warmDays = new Set([1, 2, 4, 6, 8, 9, 11, 13, 15, 16, 18]);
  for (let d = 0; d < 20; d++) {
    const warm = warmDays.has(d);
    w.signals = { ...defaultSignals(), sleepHours: warm ? 5.8 : 7.3, weatherC: warm ? 29 : 21, roomWarm: warm };
    live(w, d, 14, 30 + (d % 3) * 5, (n) => {
      if (n.kind === 'confirm') return warm && n.state === 'warm' ? 'yes' : 'no';
      if (n.kind === 'checkin') return warm && n.lowState === 'warm' ? 'low' : 'ok';
      return 'start';
    });
  }
  w.now = at(20, 14, 40);
  w.signals = { ...defaultSignals(), sleepHours: 5.7, weatherC: 29, roomWarm: true, steps: 3100, daylightMin: 22 };
  housekeeping(w);
  return w;
}

/** Two days in, no wearable: the phone can only estimate sleep from when it was last used. */
function phoneOnly(): World {
  const w = completeSetup(freshWorld(), { profile: { hasWearable: false }, imported: [-40, -12] });
  for (let d = 0; d < 2; d++) live(w, d, 13, 5, () => (d === 0 ? 'ok' : 'good'));
  w.now = at(2, 13, 0);
  set(w, { sleepHours: 5.6, lateScrollMin: 45, steps: 1900, daylightMin: 20 });
  housekeeping(w);
  return w;
}

const idleIn = (w: World, app: 'clips' | 'feed') => {
  // Four minutes in, two flicks so far: one more and the detector calls it idle.
  w.session = scrollSession(app, w.now, 4, 2);
  return w;
};

export const SCENARIOS: Scenario[] = [
  {
    id: 'setup',
    title: 'First open: setup',
    about: 'Just installed. Eleven short steps, all skippable.',
    todo: 'Go through setup.',
    build: () => ({ world: freshWorld(), screen: 'tend', autoScroll: false }),
  },
  {
    id: 'slump',
    title: 'Slump, idle scroll',
    about: 'Two months in, cycle day 23, 5.4 h of sleep. Idly scrolling Clips.',
    todo: 'Answer the island, then take the tip.',
    build: () => ({ world: idleIn(slump(), 'clips'), screen: 'clips', autoScroll: true }),
  },
  {
    id: 'mood',
    title: 'Mood cards',
    about: 'The same day, with the app open.',
    todo: 'Tap a mood. The whole app takes its colour, and a tip follows.',
    build: () => ({ world: slump(), screen: 'tend', autoScroll: false, tendTab: 'today' }),
  },
  {
    id: 'calendar',
    title: 'In Apple Calendar',
    about: 'That evening, in Calendar. How she felt, a reminder and her days ahead, in neutral words.',
    todo: 'Tap a day, then "Calendars". Tend\'s two calendars sit among her own.',
    build: () => ({ world: calendarDay(), screen: 'calendar', autoScroll: false }),
  },
  {
    id: 'search',
    title: 'Searching with purpose',
    about: 'The same day, but searching in Shop. The nudge is held.',
    todo: 'Cancel the search and keep scrolling. The clock runs at 60×: about five seconds.',
    build: () => {
      const w = slump();
      w.session = { ...scrollSession('shop', w.now, 3, 4), searchFocused: true, lastTypingAt: w.now };
      return { world: w, screen: 'shop', autoScroll: false, speed: 60, shopQuery: 'rain jacket' };
    },
  },
  {
    id: 'ignore',
    title: 'Ignored nudge',
    about: 'The same day. She ignored the last stated guess.',
    todo: 'Leave the island alone. It rests, then goes. The clock runs at 60×: ten seconds.',
    build: () => {
      const w = idleIn(slump(), 'clips');
      w.ctx.nudgeStats.confirm.ignoreStreak = 1;
      return { world: w, screen: 'clips', autoScroll: true, speed: 60 };
    },
  },
  {
    id: 'day1',
    title: 'Day 1',
    about: 'Day 66: the predicted start. Scrolling Feed at lunch.',
    todo: 'Answer "Yes", then lock the phone: the clock is pink.',
    build: () => {
      const w = simulate(66);
      w.now = at(66, 12, 50);
      runway(w);
      housekeeping(w);
      w.ctx.pending = null;
      return { world: idleIn(w, 'feed'), screen: 'feed', autoScroll: true };
    },
  },
  {
    id: 'peri',
    title: 'Perimenopause afternoon',
    about: 'Symptom-led, three weeks in. 29° outside, a short night.',
    todo: 'The island asks about warmth. The widget has a "Warm" card.',
    build: () => ({ world: idleIn(peri(), 'feed'), screen: 'feed', autoScroll: true }),
  },
  {
    id: 'phoneOnly',
    title: 'No wearable',
    about: 'Day 3, no wearable. Much less sure.',
    todo: 'It asks instead of stating a guess.',
    build: () => ({ world: idleIn(phoneOnly(), 'feed'), screen: 'feed', autoScroll: true }),
  },
  {
    id: 'noIdle',
    title: 'No idle moment',
    about: 'The slump day, but she never scrolled. 19:20, home screen.',
    todo: 'The widget carries the question. Answer it there.',
    build: () => {
      const w = slump(19, 5);
      w.now = at(59, 19, 20);
      return { world: w, screen: 'home', autoScroll: false };
    },
  },
  {
    id: 'fine',
    title: 'Doing fine',
    about: 'Mid-cycle, 7.8 h of sleep, idly scrolling Clips.',
    todo: 'Nothing appears.',
    build: () => {
      const w = simulate(48);
      w.now = at(48, 13, 10);
      set(w, { sleepHours: 7.8, lateScrollMin: 5, hrvDelta: 2, tempDelta: 0, steps: 5200, daylightMin: 40, calendarLoad: 'normal', musicMood: 'neutral', lateEats: false, weatherC: 9, roomWarm: false });
      runway(w);
      housekeeping(w);
      return { world: idleIn(w, 'clips'), screen: 'clips', autoScroll: true };
    },
  },
  {
    id: 'heavy',
    title: 'Heavy stretch',
    about: 'Low mood on 9 of the last 14 days.',
    todo: 'One gentle line, inside the app only.',
    build: () => {
      const w = slump(20, 10);
      // She said so on those evenings, so it is in her responses too.
      said(w, [46, 47, 49, 50, 52, 53, 55, 56, 58].map((d) => [d, 21, 'down']));
      w.ctx.pending = null;
      return { world: w, screen: 'tend', autoScroll: false, tendTab: 'today' };
    },
  },
];
