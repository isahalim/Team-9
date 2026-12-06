// The prototype's state: one world (clock, signals, profile, personal context, session) plus what the phone is showing.
// Every change clones the world, lets the engine mutate the clone, and publishes it. The engine never knows about React.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { DONE, NOTED, NOTIFICATION_QUESTION, NOTIFICATION_WEEK } from '../copy';
import { DAY, HOUR, MIN, dayOf, hourOf, startOfDay } from '../engine/clock';
import { RULES, UNTIL_I_SAY } from '../engine/config';
import {
  answerDrift, beginTip, evaluate, finishAction, housekeeping, markDay1, openWeekly, reply, selfLog, showNudge, vetoPlanItem, writeWords, type ReplyOutcome,
} from '../engine/engine';
import { APP_LABEL, isWatchedApp } from '../engine/idle';
import { STOPS, simulate, simulateQuiet } from '../engine/longitudinal';
import { cloneContext, logEvent, moveDay1, newContext, recordHelpedAnswer, recordIgnored, recordTipNotForMe, recordTipShown } from '../engine/personalContext';
import { SCENARIOS, type TendTab } from '../engine/scenarios';
import { applyAction } from '../engine/signals';
import { TIPS } from '../engine/tips';
import type { AppId, Evaluation, Mode, Nudge, Profile, Screen, Signals, StateId, World } from '../engine/types';
import { completeSetup, freshWorld, type SetupAnswers } from '../engine/world';

export type IslandPhase = 'hidden' | 'nudge' | 'resting' | 'tips' | 'action' | 'done';
/** Where she is answering: the Live Activity, the home-screen widget, or inside the app. */
export type Surface = 'island' | 'widget' | 'app';
export type DirectorTab = 'scenarios' | 'travel' | 'hood' | 'signals' | 'log';

export interface TipFlow { tips: string[]; index: number; state: StateId }

export interface IslandState {
  phase: IslandPhase;
  nudge: Nudge | null;
  expanded: boolean;
  /** Simulated time the phase began. */
  since: number;
  /** Real time of the last change or touch, in ms. */
  sinceReal: number;
  flow: TipFlow | null;
  message: string | null;
  /** Why the engine picked this nudge. Director only. */
  why: string | null;
}

/** A timed action in progress. It runs as a Live Activity wherever it was started. */
export interface ActionRun { tipId: string; state: StateId; startedAt: number; endsAt: number }
export interface WidgetState { flow: TipFlow | null; message: string | null; messageReal: number }
/** `note`: a "write it out" tip waiting for her words. The app shows a sheet with a text field for it. */
export interface TendState { tab: TendTab; flow: TipFlow | null; note: { tipId: string; state: StateId } | null }
/** What the phone itself can measure overnight: scrolling after 23:00, a late food order. */
export interface Night { index: number | null; lateMin: number; lateEats: boolean }
export interface QuietNote { text: string; at: number }

/** Simulated ms per real ms. 60 = one real second is one simulated minute. */
export const SPEEDS = [
  { value: 0, label: 'Pause' },
  { value: 1, label: '1×' },
  { value: 60, label: '60×' },
  { value: 600, label: '600×' },
];

const TIPS_LINGER_S = 20;
const DONE_LINGER_S = 2.4;
const ACTION_EXPANDED_S = 4;
const MESSAGE_LINGER_S = 3;

interface Data {
  world: World;
  ev: Evaluation;
  screen: Screen;
  island: IslandState;
  action: ActionRun | null;
  widget: WidgetState;
  tend: TendState;
  notification: QuietNote | null;
  speed: number;
  autoScroll: boolean;
  night: Night;
  shopQuery: string;
  seq: number;
  /** Counts the worlds loaded: a scene, a jump in time, or a wipe. The phone starts its screen afresh on each, so nothing is left over from the last. */
  loads: number;
  directorTab: DirectorTab;
  scenarioId: string | null;
  stopId: string | null;
  quiet: boolean;
}

interface Actions {
  tick: (realDt: number) => void;
  jump: (ms: number) => void;
  jumpTo: (hour: number, minute: number) => void;
  setSpeed: (speed: number) => void;
  /** She touched the phone: a stopped clock starts again, in real time. */
  wake: () => void;
  setAutoScroll: (on: boolean) => void;
  open: (app: AppId) => void;
  home: () => void;
  lock: () => void;
  scrolled: () => void;
  typed: () => void;
  searchFocus: (on: boolean) => void;
  setShopQuery: (q: string) => void;
  islandReply: (replyId: string) => void;
  islandToggle: () => void;
  islandTouch: () => void;
  tipStart: (surface: Surface) => void;
  tipAnother: (surface: Surface) => void;
  tipNotForMe: (surface: Surface) => void;
  pendingReply: (surface: Surface, replyId: string) => void;
  log: (surface: Surface, state: StateId, severe?: boolean) => void;
  day1: (surface: Surface, daysAgo?: number) => void;
  /** In the app only: the latest start was marked on the wrong day. */
  correctDay1: (daysAgo: number) => void;
  helped: (yes: boolean) => void;
  drift: (choice: 'quieter' | 'pause' | 'keep') => void;
  /** A "write it out" tip: her lines are kept in her responses, and the tip counts as done. */
  saveNote: (text: string) => void;
  /** She closed the writing sheet without saving. */
  cancelNote: () => void;
  seeWeekly: () => void;
  veto: (key: string, vetoed: boolean) => void;
  patchProfile: (change: (p: Profile) => void, logLine?: string) => void;
  pause: (how: 'day' | 'week' | 'until' | 'resume') => void;
  setMode: (mode: Mode) => void;
  deleteEverything: () => void;
  finishSetup: (answers: SetupAnswers) => void;
  setSignals: (patch: Partial<Signals>) => void;
  loadScenario: (id: string) => void;
  travel: (stopId: string, quiet: boolean) => void;
  openNotification: () => void;
  setTendTab: (tab: TendTab) => void;
  setDirectorTab: (tab: DirectorTab) => void;
}

export type Store = Data & Actions;

const hiddenIsland = (): IslandState => ({ phase: 'hidden', nudge: null, expanded: false, since: 0, sinceReal: 0, flow: null, message: null, why: null });
const emptyWidget = (): WidgetState => ({ flow: null, message: null, messageReal: 0 });
const emptyTend = (tab: TendTab = 'today'): TendState => ({ tab, flow: null, note: null });
const newNight = (): Night => ({ index: null, lateMin: 0, lateEats: false });

const cloneWorld = (w: World): World => ({
  now: w.now,
  signals: { ...w.signals },
  profile: structuredClone(w.profile),
  ctx: cloneContext(w.ctx),
  session: w.session ? { ...w.session } : null,
});

/** The part of the state one change may touch. `w` is already a private copy. */
interface Draft {
  w: World;
  screen: Screen;
  island: IslandState;
  action: ActionRun | null;
  widget: WidgetState;
  tend: TendState;
  notification: QuietNote | null;
  night: Night;
  seq: number;
  shopQuery: string;
}

function enterApp(d: Draft, app: AppId) {
  const { w } = d;
  d.seq++;
  w.session = { id: `s${w.now}-${d.seq}`, app, startedAt: w.now, scrolls: 0, lastScrollAt: null, lastTypingAt: null, searchFocused: false };
  d.screen = app;
  if (app !== 'shop') d.shopQuery = '';
  const hour = hourOf(w.now);
  if (app === 'eats' && (hour >= 22 || hour < 4) && w.profile.setupDone && w.profile.sources.usage && !d.night.lateEats) {
    d.night.lateEats = true;
    logEvent(w.ctx, w.now, 'signal', 'Eats opened late in the evening. Noted as a rhythm signal for tomorrow, nothing about what was ordered');
  }
}

function leaveApp(d: Draft, to: 'home' | 'lock') {
  if (d.screen === 'tend') {
    // A tip left open in the app is a tip she let go.
    if (d.tend.flow || d.tend.note) logEvent(d.w.ctx, d.w.now, 'tip_passed', 'She let the tip go. Nothing more is shown');
    d.tend = { ...d.tend, flow: null, note: null };
  }
  d.w.session = null;
  d.screen = to;
  d.shopQuery = '';
}

const flowOf = (d: Draft, surface: Surface) => (surface === 'island' ? d.island.flow : surface === 'widget' ? d.widget.flow : d.tend.flow);

function setFlow(d: Draft, surface: Surface, flow: TipFlow | null, realNow: number) {
  if (surface === 'island') {
    d.island = flow ? { phase: 'tips', nudge: d.island.nudge, expanded: true, since: d.w.now, sinceReal: realNow, flow, message: null, why: d.island.why } : hiddenIsland();
  } else if (surface === 'widget') d.widget = { flow, message: null, messageReal: realNow };
  else d.tend = { ...d.tend, flow };
}

/** A short confirmation on the surface she used: "Noted", "Done". In the app, the card she tapped is the confirmation. */
function say(d: Draft, surface: Surface, message: string, realNow: number) {
  if (surface === 'island') d.island = { ...hiddenIsland(), phase: 'done', message, since: d.w.now, sinceReal: realNow };
  else if (surface === 'widget') d.widget = { flow: null, message, messageReal: realNow };
  else d.tend = { ...d.tend, flow: null };
}

function startFlow(d: Draft, surface: Surface, tips: string[], state: StateId, realNow: number) {
  recordTipShown(d.w.ctx, tips[0], d.w.now, surface);
  setFlow(d, surface, { tips, index: 0, state }, realNow);
}

function nextTip(d: Draft, surface: Surface, realNow: number) {
  const flow = flowOf(d, surface);
  if (!flow) return;
  if (flow.index + 1 >= flow.tips.length) { setFlow(d, surface, null, realNow); return; }
  const next = { ...flow, index: flow.index + 1 };
  recordTipShown(d.w.ctx, next.tips[next.index], d.w.now, surface);
  setFlow(d, surface, next, realNow);
}

/** She tapped a tip's one action. `offered` is false when the nudge itself carried the tip, so the log does not say it twice. */
function runTip(d: Draft, surface: Surface, tipId: string, state: StateId, realNow: number, offered = true) {
  const tip = TIPS[tipId];
  if (!tip) return;
  const { w } = d;
  beginTip(w, tipId, offered);
  setFlow(d, surface, null, realNow);
  const a = tip.action;
  if (a.kind === 'timer') {
    // A timer runs as a Live Activity, whichever surface started it.
    d.action = { tipId, state, startedAt: w.now, endsAt: w.now + a.minutes * MIN };
    d.island = { ...hiddenIsland(), phase: 'action', expanded: surface === 'island', since: w.now, sinceReal: realNow };
  } else if (a.kind === 'reminder') {
    finishAction(w, tipId, state);
    say(d, surface, NOTED, realNow);
  } else if (a.kind === 'done') {
    finishAction(w, tipId, state);
    applyAction(w.signals, tipId);
    say(d, surface, DONE, realNow);
  } else if (a.kind === 'closeApp') {
    // The watch starts while she is still in the app, so leaving it is what gets noticed.
    finishAction(w, tipId, state);
    leaveApp(d, 'home');
    say(d, 'island', DONE, realNow);
  } else {
    // Writing needs a keyboard, which a Live Activity does not have: the button opens the app with a writing sheet ready.
    d.island = hiddenIsland();
    d.widget = emptyWidget();
    if (d.screen !== 'tend') enterApp(d, 'tend');
    d.tend = { ...emptyTend('today'), note: { tipId, state } };
  }
}

function afterReply(d: Draft, surface: Surface, n: Nudge, out: ReplyOutcome, realNow: number) {
  if (out.result.snoozed) { setFlow(d, surface, null, realNow); return; }
  if (out.startTip) { runTip(d, surface, out.startTip, n.state, realNow, false); return; }
  if (out.tips.length && out.state) { startFlow(d, surface, out.tips, out.state, realNow); return; }
  say(d, surface, NOTED, realNow);
}

/** Time passes. Everything the phone does on its own happens here. */
function passTime(d: Draft, simDt: number, autoScroll: boolean) {
  const { w } = d;
  const from = w.now;
  w.now += simDt;
  const s = w.session;
  if (s && s.app === d.screen && isWatchedApp(s.app, w.profile)) {
    const hour = hourOf(w.now);
    if (hour >= 23 || hour < 5) d.night.lateMin += simDt / MIN;
    if (autoScroll && !s.searchFocused) {
      // "Scroll for her": about one flick every twenty seconds.
      const flicks = Math.floor(w.now / (MIN / 3)) - Math.floor(from / (MIN / 3));
      if (flicks > 0) { s.scrolls += flicks; s.lastScrollAt = w.now; }
    }
  }
  // 05:00: the night is over, and what this phone measured becomes "last night".
  const index = Math.floor((w.now - 5 * HOUR) / DAY);
  if (d.night.index === null) d.night.index = index;
  else if (index !== d.night.index) {
    if (w.profile.setupDone && w.profile.sources.usage) {
      w.signals.lateScrollMin = Math.round(d.night.lateMin);
      w.signals.lateEats = d.night.lateEats;
      logEvent(w.ctx, w.now, 'signal', `A new day. Late scrolling measured on this phone last night: ${Math.round(d.night.lateMin)} min`);
    }
    d.night = { index, lateMin: 0, lateEats: false };
  }
  const fx = housekeeping(w);
  if (fx.notification) d.notification = { text: fx.notification, at: w.now };
}

/** The island's own timers, then: is this the moment for a new nudge? */
function settle(d: Draft, realNow: number) {
  const { w } = d;
  if (d.action && w.now >= d.action.endsAt) {
    const a = d.action;
    d.action = null;
    finishAction(w, a.tipId, a.state);
    // Stands in for the sensors: what the phone would measure if she really did it.
    applyAction(w.signals, a.tipId);
    d.island = { ...hiddenIsland(), phase: 'done', message: DONE, since: w.now, sinceReal: realNow };
  }
  const i = d.island;
  const idleFor = (realNow - i.sinceReal) / 1000;
  if (i.phase === 'nudge' && idleFor >= RULES.expandSeconds) {
    d.island = { ...i, phase: 'resting', expanded: false, since: w.now, sinceReal: realNow };
  } else if (i.phase === 'resting' && w.now - i.since >= RULES.restingMinutes * MIN) {
    // The "No" branch of "engaged?": nothing more is shown, and the silence is written down.
    if (i.nudge) recordIgnored(w.ctx, i.nudge, w.now, APP_LABEL[w.session?.app ?? d.screen]);
    d.island = hiddenIsland();
  } else if (i.phase === 'tips' && idleFor >= TIPS_LINGER_S) {
    logEvent(w.ctx, w.now, 'tip_passed', 'She let the tip go. Nothing more is shown');
    d.island = hiddenIsland();
  } else if (i.phase === 'action' && i.expanded && idleFor >= ACTION_EXPANDED_S) {
    d.island = { ...i, expanded: false };
  } else if (i.phase === 'done' && idleFor >= DONE_LINGER_S) {
    d.island = hiddenIsland();
  }
  if (d.widget.message && (realNow - d.widget.messageReal) / 1000 >= MESSAGE_LINGER_S) d.widget = { ...d.widget, message: null };

  if (d.island.phase === 'hidden' && !d.action) {
    const ev = evaluate(w);
    if (ev.show && ev.nudge) {
      showNudge(w, ev.nudge);
      d.island = { phase: 'nudge', nudge: ev.nudge, expanded: true, since: w.now, sinceReal: realNow, flow: null, message: null, why: ev.nudgeWhy };
    }
  }
}

function fromScenario(id: string): Partial<Data> | null {
  const sc = SCENARIOS.find((s) => s.id === id);
  if (!sc) return null;
  const b = sc.build();
  return {
    world: b.world, ev: evaluate(b.world), screen: b.screen, autoScroll: b.autoScroll, speed: b.speed ?? 1, shopQuery: b.shopQuery ?? '',
    island: hiddenIsland(), action: null, widget: emptyWidget(), tend: emptyTend(b.tendTab ?? 'today'), notification: null,
    night: newNight(), scenarioId: id, stopId: null, quiet: false,
  };
}

function initial(): Data {
  const base: Data = {
    world: freshWorld(), ev: evaluate(freshWorld()), screen: 'tend',
    island: hiddenIsland(), action: null, widget: emptyWidget(), tend: emptyTend(), notification: null,
    speed: 1, autoScroll: false, night: newNight(), shopQuery: '', seq: 0, loads: 0,
    directorTab: 'scenarios', scenarioId: null, stopId: null, quiet: false,
  };
  return { ...base, ...fromScenario('slump') };
}

const STORAGE_KEY = 'tend-prototype-v1';

/** Forgets the saved state. Used when something saved by an older build cannot be read. */
export const forgetSaved = () => { try { localStorage.removeItem(STORAGE_KEY); } catch { /* private mode */ } };

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const mutate = (fn: (d: Draft, realNow: number) => void) => {
        const s = get();
        const d: Draft = {
          w: cloneWorld(s.world), screen: s.screen, island: s.island, action: s.action, widget: s.widget, tend: s.tend,
          notification: s.notification, night: { ...s.night }, seq: s.seq, shopQuery: s.shopQuery,
        };
        fn(d, Date.now());
        set({
          world: d.w, ev: evaluate(d.w), screen: d.screen, island: d.island, action: d.action, widget: d.widget, tend: d.tend,
          notification: d.notification, night: d.night, seq: d.seq, shopQuery: d.shopQuery,
        });
      };
      /** Only the session changes: no need to copy personal context. */
      const touchSession = (change: (s: NonNullable<World['session']>, now: number) => void) => {
        const st = get();
        const cur = st.world.session;
        if (!cur || cur.app !== st.screen) return;
        const session = { ...cur };
        change(session, st.world.now);
        const world = { ...st.world, session };
        set({ world, ev: evaluate(world) });
      };

      return {
        ...initial(),

        tick: (realDt) => mutate((d, realNow) => {
          const { speed, autoScroll } = get();
          const simDt = Math.round(realDt * speed);
          if (simDt > 0) passTime(d, simDt, autoScroll);
          settle(d, realNow);
        }),

        jump: (ms) => mutate((d, realNow) => {
          const { autoScroll } = get();
          const end = d.w.now + ms;
          while (d.w.now < end) passTime(d, Math.min(10 * MIN, end - d.w.now), autoScroll);
          // Without "Scroll for her" a jump is a gap: she comes back to the app and a new session starts.
          if (!autoScroll && ms > 5 * MIN && d.screen !== 'home' && d.screen !== 'lock') enterApp(d, d.screen);
          settle(d, realNow);
        }),

        jumpTo: (hour, minute) => mutate((d, realNow) => {
          // A long gap: she puts the phone down.
          leaveApp(d, 'lock');
          let end = startOfDay(d.w.now) + hour * HOUR + minute * MIN;
          if (end <= d.w.now) end += DAY;
          while (d.w.now < end) passTime(d, Math.min(10 * MIN, end - d.w.now), false);
          settle(d, realNow);
        }),

        setSpeed: (speed) => set({ speed }),
        // A timer she starts, or a nudge she answers, must never sit frozen on a clock somebody stopped earlier.
        wake: () => { if (get().speed === 0) set({ speed: 1 }); },
        setAutoScroll: (autoScroll) => set({ autoScroll }),

        open: (app) => mutate((d) => enterApp(d, app)),
        home: () => mutate((d) => leaveApp(d, 'home')),
        lock: () => mutate((d) => leaveApp(d, 'lock')),

        scrolled: () => touchSession((s, now) => { s.scrolls++; s.lastScrollAt = now; }),
        typed: () => touchSession((s, now) => { s.lastTypingAt = now; }),
        searchFocus: (on) => touchSession((s) => { s.searchFocused = on; }),
        setShopQuery: (shopQuery) => set({ shopQuery }),

        islandReply: (replyId) => mutate((d, realNow) => {
          const n = d.island.nudge;
          if (!n || (d.island.phase !== 'nudge' && d.island.phase !== 'resting')) return;
          afterReply(d, 'island', n, reply(d.w, n, replyId), realNow);
        }),

        islandToggle: () => {
          const { island } = get();
          const realNow = Date.now();
          if (island.phase === 'resting') set({ island: { ...island, phase: 'nudge', expanded: true, sinceReal: realNow } });
          else if (island.phase === 'action') set({ island: { ...island, expanded: !island.expanded, sinceReal: realNow } });
        },

        islandTouch: () => {
          const { island } = get();
          if (island.phase !== 'hidden') set({ island: { ...island, sinceReal: Date.now() } });
        },

        tipStart: (surface) => mutate((d, realNow) => {
          const flow = flowOf(d, surface);
          if (flow) runTip(d, surface, flow.tips[flow.index], flow.state, realNow);
        }),

        tipAnother: (surface) => mutate((d, realNow) => nextTip(d, surface, realNow)),

        tipNotForMe: (surface) => mutate((d, realNow) => {
          const flow = flowOf(d, surface);
          if (!flow) return;
          recordTipNotForMe(d.w.ctx, flow.tips[flow.index], d.w.now);
          nextTip(d, surface, realNow);
        }),

        // A question the widget (or the app) is carrying counts as shown only once she answers it there.
        pendingReply: (surface, replyId) => mutate((d, realNow) => {
          const n = d.w.ctx.pending;
          if (!n) return;
          showNudge(d.w, n, surface === 'app' ? 'app' : 'widget');
          afterReply(d, surface, n, reply(d.w, n, replyId), realNow);
        }),

        // She starts it herself: a mood card, on the widget or in the app.
        log: (surface, state, severe = false) => mutate((d, realNow) => {
          const tips = selfLog(d.w, state, surface === 'app' ? 'the app' : 'the home-screen widget', severe);
          // She has just said how she is: a question still resting on the island is moot.
          if (d.island.phase === 'nudge' || d.island.phase === 'resting') d.island = hiddenIsland();
          if (tips.length) startFlow(d, surface, tips, state, realNow);
          else say(d, surface, NOTED, realNow);
        }),

        day1: (surface, daysAgo = 0) => mutate((d, realNow) => {
          const today = dayOf(d.w.now, d.w.ctx.installedAt);
          markDay1(d.w, surface === 'app' ? 'the app' : 'the home-screen widget', today - daysAgo);
          if (d.island.nudge?.kind === 'day1') d.island = hiddenIsland();
          say(d, surface, NOTED, realNow);
        }),

        correctDay1: (daysAgo) => mutate((d, realNow) => {
          const today = dayOf(d.w.now, d.w.ctx.installedAt);
          if (moveDay1(d.w.ctx, d.w.now, today - daysAgo)) say(d, 'app', NOTED, realNow);
        }),

        helped: (yes) => mutate((d) => recordHelpedAnswer(d.w.ctx, yes, d.w.now)),
        drift: (choice) => mutate((d) => answerDrift(d.w, choice)),

        saveNote: (text) => mutate((d) => {
          const note = d.tend.note;
          if (!note || !text.trim()) return;
          writeWords(d.w, text);
          finishAction(d.w, note.tipId, note.state);
          d.tend = { ...d.tend, note: null };
        }),

        cancelNote: () => mutate((d) => {
          if (!d.tend.note) return;
          logEvent(d.w.ctx, d.w.now, 'tip_passed', 'She closed the writing sheet. Nothing more is shown');
          d.tend = { ...d.tend, note: null };
        }),

        seeWeekly: () => mutate((d) => openWeekly(d.w)),
        veto: (key, vetoed) => mutate((d) => vetoPlanItem(d.w, key, vetoed)),

        patchProfile: (change, logLine) => mutate((d) => {
          change(d.w.profile);
          if (logLine && d.w.profile.setupDone) logEvent(d.w.ctx, d.w.now, 'settings', logLine);
        }),

        pause: (how) => mutate((d) => {
          const { w } = d;
          w.profile.pausedUntil = how === 'resume' ? null : how === 'until' ? UNTIL_I_SAY : w.now + (how === 'day' ? 1 : 7) * DAY;
          logEvent(w.ctx, w.now, 'settings', how === 'resume' ? 'Resumed' : `Paused ${how === 'until' ? 'until she says' : how === 'day' ? 'for a day' : 'for a week'}`);
          if (how !== 'resume' && (d.island.phase === 'nudge' || d.island.phase === 'resting')) d.island = hiddenIsland();
        }),

        setMode: (mode) => mutate((d) => {
          d.w.profile.mode = mode;
          logEvent(d.w.ctx, d.w.now, 'settings', `Switched to ${mode === 'cycle' ? 'cycle-led' : 'symptom-led'} mode`);
        }),

        deleteEverything: () => {
          const now = get().world.now;
          const world: World = { ...freshWorld(), now, ctx: newContext(now) };
          set({
            world, ev: evaluate(world), screen: 'tend', island: hiddenIsland(), action: null, widget: emptyWidget(), tend: emptyTend(),
            notification: null, night: newNight(), scenarioId: null, stopId: null, quiet: false, loads: get().loads + 1,
          });
        },

        finishSetup: (answers) => mutate((d) => { completeSetup(d.w, answers); }),

        setSignals: (patch) => mutate((d) => { Object.assign(d.w.signals, patch); }),

        // A scene brings its own pace: real time for the ones she plays by hand, 60× for the ones about waiting.
        loadScenario: (id) => {
          const next = fromScenario(id);
          if (next) set({ ...next, loads: get().loads + 1 });
        },

        travel: (stopId, quiet) => {
          const stop = STOPS.find((s) => s.id === stopId);
          if (!stop) return;
          const world = quiet ? simulateQuiet(stop.day) : simulate(stop.day);
          set({
            world, ev: evaluate(world), screen: 'home', island: hiddenIsland(), action: null, widget: emptyWidget(), tend: emptyTend(),
            notification: null, night: newNight(), shopQuery: '', autoScroll: false, speed: 1, scenarioId: null, stopId, quiet, loads: get().loads + 1,
          });
        },

        openNotification: () => mutate((d) => {
          const note = d.notification;
          if (!note) return;
          d.notification = null;
          if (note.text === NOTIFICATION_WEEK) { enterApp(d, 'tend'); d.tend = emptyTend('patterns'); }
          else if (note.text === NOTIFICATION_QUESTION) leaveApp(d, 'home');
        }),

        setTendTab: (tab) => set({ tend: { ...get().tend, tab } }),
        setDirectorTab: (directorTab) => set({ directorTab }),
      };
    },
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        world: s.world, screen: s.screen, speed: s.speed, autoScroll: s.autoScroll, night: s.night, shopQuery: s.shopQuery, seq: s.seq,
        directorTab: s.directorTab, scenarioId: s.scenarioId, stopId: s.stopId, quiet: s.quiet, notification: s.notification, tendTab: s.tend.tab,
      }),
      merge: (saved, current) => {
        try {
          const p = saved as (Partial<Data> & { tendTab?: TendTab }) | undefined;
          if (!p?.world?.ctx || !p.world.profile || !p.world.signals) return current;
          const { tendTab, ...rest } = p;
          // Saves from older builds: before her responses were kept, and before Apple Calendar was a surface.
          if (!Array.isArray(p.world.ctx.thread)) p.world.ctx.thread = [];
          if (typeof p.world.profile.surfaces?.calendar !== 'boolean') p.world.profile.surfaces = { ...p.world.profile.surfaces, calendar: true };
          return { ...current, ...rest, tend: emptyTend(tendTab ?? 'today'), ev: evaluate(p.world) };
        } catch {
          return current;
        }
      },
    },
  ),
);
