// Whiteboard box: Personal context. Lives on the phone.
// Both branches of "engaged?" end here: a reply teaches it, and so does silence.
// Every function mutates the context it is given; callers clone first when they need a new object.

import { CONFIRM_NO, CONFIRM_YES, DAY1_LINE, DID_IT_HELP, MOOD_LABEL, SEVERE_LINE } from '../copy';
import { DAY, HOUR, dayOf, hourOf } from './clock';
import { RULES } from './config';
import { cycleDayOn, day1Window } from './cycle';
import { TIPS } from './tips';
import type { ChatLine, DaySummary, Nudge, NudgeKind, NudgeStat, PersonalContext, Signals, StateId, Tag } from './types';

const stat = (): NudgeStat => ({ shown: 0, engaged: 0, ignored: 0, snoozed: 0, ignoreStreak: 0, factor: 1, lastShownAt: null });

export function newContext(installedAt: number): PersonalContext {
  return {
    installedAt,
    log: [],
    kpi: { shown: 0, engaged: 0, ignored: 0, snoozed: 0, tipsShown: 0, tipsStarted: 0, notForMe: 0, positiveOutcomes: 0, selfLogs: 0, weeklyOpens: 0, notifications: 0, rightGuesses: 0, wrongGuesses: 0 },
    nudgeStats: { checkin: stat(), confirm: stat(), wayout: stat(), day1: stat(), lookahead: stat() },
    hourStats: {},
    stateDays: [],
    guess: {},
    tipStats: {},
    lastNudgeAt: null,
    snoozedUntil: null,
    nudgeTimes: [],
    nudgedSessions: [],
    day1s: [],
    day1Ask: { lastAskedDay: null, lastNoDay: null, stoppedFor: null, irregularCount: 0 },
    pinkOn: false,
    pinkAskedDay: null,
    pinkAskAgain: false,
    actionsCompleted: 0,
    askHelped: null,
    vetoed: [],
    weekly: { readyDay: null, openedDay: null },
    lastEngagedAt: null,
    unanswered: 0,
    unansweredSince: null,
    drift: { asked: false, choice: null },
    daily: [],
    pending: null,
    notifiedDay: null,
    reminders: [],
    severePain: 0,
    thread: [],
    lookaheadDay: null,
    watches: [],
  };
}

export const cloneContext = (ctx: PersonalContext): PersonalContext => structuredClone(ctx);

export function logEvent(ctx: PersonalContext, now: number, type: string, detail: string) {
  ctx.log.push({ t: now, day: dayOf(now, ctx.installedAt), type, detail });
  if (ctx.log.length > 500) ctx.log.splice(0, ctx.log.length - 500);
}

/** Her responses over time: about half a year of them at her usual pace. */
export const THREAD_MAX = 400;

export function addLine(ctx: PersonalContext, now: number, from: ChatLine['from'], kind: ChatLine['kind'], text: string, mood?: StateId) {
  ctx.thread.push(mood ? { t: now, from, kind, text, mood } : { t: now, from, kind, text });
  if (ctx.thread.length > THREAD_MAX) {
    ctx.thread.splice(0, ctx.thread.length - THREAD_MAX);
    // If the oldest question has just gone, its answer goes with it: no answer is kept without what was asked.
    while (ctx.thread[0]?.kind === 'answer') ctx.thread.shift();
  }
}

function dayRow(ctx: PersonalContext, day: number): DaySummary {
  let row = ctx.daily.length ? ctx.daily[ctx.daily.length - 1] : undefined;
  if (!row || row.day !== day) {
    row = ctx.daily.find((d) => d.day === day);
    if (!row) {
      row = { day, cycleDay: cycleDayOn(day, ctx.day1s), shown: 0, engaged: 0, kinds: {}, asked: [], actions: 0, sleepHours: null, lateScrollMin: null };
      ctx.daily.push(row);
      if (ctx.daily.length > 400) ctx.daily.shift();
    }
  }
  return row;
}

/** Once a day: keep the night's passive signals so behavior change can be measured later. */
export function noteDay(ctx: PersonalContext, now: number, s: Signals) {
  const row = dayRow(ctx, dayOf(now, ctx.installedAt));
  row.sleepHours = s.sleepHours;
  row.lateScrollMin = s.lateScrollMin;
  row.cycleDay = cycleDayOn(row.day, ctx.day1s);
}

const hourKey = (now: number) => String(hourOf(now));
const tipStat = (ctx: PersonalContext, id: string) => (ctx.tipStats[id] ??= { shown: 0, started: 0, notForMe: 0, helped: 0 });
const credit = (ctx: PersonalContext, findingIds: string[], yes: number, no: number) => {
  for (const id of findingIds) {
    const g = (ctx.guess[id] ??= { yes: 0, no: 0 });
    g.yes += yes; g.no += no;
  }
};

/** She reacted to something: she is here, so the quiet counter starts over. */
function here(ctx: PersonalContext, now: number) {
  ctx.lastEngagedAt = now;
  ctx.unanswered = 0;
  ctx.unansweredSince = null;
}

/** She came back on her own: opened the patterns, answered the app's question. */
export const markHere = here;

export function recordShown(ctx: PersonalContext, n: Nudge, now: number, sessionId: string | null, where = 'island') {
  const day = dayOf(now, ctx.installedAt);
  const st = ctx.nudgeStats[n.kind];
  st.shown++; st.lastShownAt = now;
  ctx.kpi.shown++;
  ctx.lastNudgeAt = now;
  ctx.nudgeTimes.push(now);
  if (ctx.nudgeTimes.length > 80) ctx.nudgeTimes.shift();
  if (sessionId) { ctx.nudgedSessions.push(sessionId); if (ctx.nudgedSessions.length > 8) ctx.nudgedSessions.shift(); }
  const h = (ctx.hourStats[hourKey(now)] ??= { shown: 0, engaged: 0 });
  h.shown++;
  const row = dayRow(ctx, day);
  row.shown++;
  row.kinds[n.kind] = (row.kinds[n.kind] ?? 0) + 1;
  if (n.kind === 'checkin' || n.kind === 'confirm') {
    const about = n.kind === 'checkin' ? n.lowState : n.state;
    if (!row.asked.includes(about)) row.asked.push(about);
  }
  // A way out or a heads-up carries its tip in the nudge itself.
  if (n.tipId) { tipStat(ctx, n.tipId).shown++; ctx.kpi.tipsShown++; }
  ctx.pending = null;
  ctx.unanswered++;
  if (ctx.unansweredSince === null) ctx.unansweredSince = now;
  if (n.kind === 'day1') {
    if (n.variant === 'end') { ctx.pinkAskedDay = day; ctx.pinkAskAgain = false; }
    else ctx.day1Ask.lastAskedDay = day;
  }
  if (n.kind === 'lookahead') ctx.lookaheadDay = day;
  logEvent(ctx, now, 'nudge_shown', `${n.kind} on the ${where}: "${n.text}"`);
}

/** The "No" branch: nothing more is shown, and the silence is still information. */
export function recordIgnored(ctx: PersonalContext, n: Nudge, now: number, app: string) {
  const st = ctx.nudgeStats[n.kind];
  st.ignored++; st.ignoreStreak++;
  ctx.kpi.ignored++;
  let halved = false;
  if (st.ignoreStreak >= RULES.ignoresToHalve) { st.factor = Math.max(0.125, st.factor / 2); st.ignoreStreak = 0; halved = true; }
  logEvent(ctx, now, 'nudge_ignored', `${n.kind} about ${n.topic}, in ${app}, at ${hourOf(now)}:00. No tips shown${halved ? '. Two in a row: this kind is now shown half as often' : ''}`);
  return { halved };
}

export interface ReplyResult {
  engaged: boolean;
  snoozed: boolean;
  /** The state she confirmed, when her reply named one. Tips follow only then. */
  confirmed: StateId | null;
  /** She said the stated guess was wrong. */
  wrong: boolean;
  day1: boolean;
  /** For way-out and look-ahead: she took the offered tip. */
  startTip: string | null;
}

/**
 * `findingIds`: every finding that pointed at the state she was asked about.
 * Her answer is evidence for or against each of them.
 */
export function recordReply(ctx: PersonalContext, n: Nudge, replyId: string, now: number, tags: Tag[], findingIds: string[] = n.findingId ? [n.findingId] : []): ReplyResult {
  const day = dayOf(now, ctx.installedAt);
  const cycleDay = cycleDayOn(day, ctx.day1s);
  const st = ctx.nudgeStats[n.kind];
  const res: ReplyResult = { engaged: false, snoozed: false, confirmed: null, wrong: false, day1: false, startTip: null };

  if (replyId === 'notnow') {
    st.snoozed++; ctx.kpi.snoozed++;
    ctx.snoozedUntil = now + RULES.snoozeHours * HOUR;
    ctx.unanswered = 0; ctx.unansweredSince = null;
    res.snoozed = true;
    logEvent(ctx, now, 'nudge_snoozed', `${n.kind}: "Not now". Quiet for ${RULES.snoozeHours} hours`);
    return res;
  }

  res.engaged = true;
  st.engaged++; st.ignoreStreak = 0; st.factor = 1;
  ctx.kpi.engaged++;
  here(ctx, now);
  // The log shows what was asked and what she said, whichever surface she answered on.
  const settled = n.kind === 'checkin' && replyId === 'low' ? n.lowState : n.kind === 'confirm' && replyId === 'yes' ? n.state : undefined;
  addLine(ctx, now, 'tend', 'ask', n.text);
  addLine(ctx, now, 'her', 'answer', n.replies.find((r) => r.id === replyId)?.label ?? replyId, settled);
  (ctx.hourStats[hourKey(now)] ??= { shown: 0, engaged: 0 }).engaged++;
  dayRow(ctx, day).engaged++;
  const push = (state: StateId, source: 'checkin' | 'confirm' | 'correct') =>
    ctx.stateDays.push({ day, hour: hourOf(now), state, cycleDay, source, tags });

  if (n.kind === 'checkin') {
    if (replyId === 'low') {
      res.confirmed = n.lowState;
      push(n.lowState, 'checkin');
      credit(ctx, findingIds, 1, 0);
      logEvent(ctx, now, 'state_confirmed', `Check-in answered: ${n.lowState}`);
    } else {
      push('fine', 'checkin');
      credit(ctx, findingIds, 0, 1);
      logEvent(ctx, now, 'state_confirmed', `Check-in answered: ${replyId}. Nothing to offer${findingIds.length ? `. ${findingIds.join(', ')} missed for her this time` : ''}`);
    }
  } else if (n.kind === 'confirm') {
    if (replyId === 'yes') {
      credit(ctx, findingIds, 1, 0);
      ctx.kpi.rightGuesses++;
      res.confirmed = n.state;
      push(n.state, 'confirm');
      logEvent(ctx, now, 'state_confirmed', `Guess was right: ${n.state}`);
    } else {
      credit(ctx, findingIds, 0, 2);
      ctx.kpi.wrongGuesses++;
      res.wrong = true;
      push('fine', 'correct');
      logEvent(ctx, now, 'state_corrected', `"Not really" to ${n.state}. Counts double against that guess`);
    }
  } else if (n.kind === 'day1') {
    if (n.variant === 'end') {
      if (replyId === 'yes') { ctx.pinkOn = false; logEvent(ctx, now, 'day1', 'Back to usual: pink turned off'); }
      else { ctx.pinkAskAgain = true; logEvent(ctx, now, 'day1', 'Not back to usual yet. Will ask once more tomorrow'); }
    } else if (replyId === 'yes') {
      res.day1 = true;
      recordDay1(ctx, now, 'the island');
    } else if (replyId === 'earlier') {
      // It started on a day she did not answer. Best estimate: after her last "Not yet", near the predicted day.
      const w = day1Window(day, ctx.day1s);
      const afterNo = ctx.day1Ask.lastNoDay !== null ? ctx.day1Ask.lastNoDay + 1 : -Infinity;
      const guess = Math.min(day - 1, Math.max(afterNo, Math.min(w.predicted ?? day - 1, day - 1)));
      res.day1 = true;
      recordDay1(ctx, now, 'the island', guess, true);
    } else {
      ctx.day1Ask.lastNoDay = day;
      logEvent(ctx, now, 'day1', '"Not yet". Will ask again tomorrow, once');
    }
  } else {
    if (replyId === 'start' && n.tipId) res.startTip = n.tipId;
    logEvent(ctx, now, 'nudge_engaged', `${n.kind}: she took the offer`);
  }
  return res;
}

/** She started it herself: a widget chip, the island glyph, or the app. No guess needed. */
export function recordSelfLog(ctx: PersonalContext, state: StateId, now: number, tags: Tag[], where: string, severe = false, findingIds: string[] = []) {
  const day = dayOf(now, ctx.installedAt);
  ctx.stateDays.push({ day, hour: hourOf(now), state, cycleDay: cycleDayOn(day, ctx.day1s), source: 'self', tags });
  ctx.kpi.selfLogs++;
  here(ctx, now);
  ctx.pending = null;
  if (severe) ctx.severePain++;
  addLine(ctx, now, 'her', 'mood', severe ? SEVERE_LINE : MOOD_LABEL[state], state);
  credit(ctx, findingIds, 1, 0);
  logEvent(ctx, now, 'self_log', `She logged ${state}${severe ? ' (severe)' : ''} from ${where}`);
}

/** Marks a cycle start. `onDay` is for a start that happened before today; `estimated` when that day is a best guess. */
export function recordDay1(ctx: PersonalContext, now: number, where: string, onDay?: number, estimated = false) {
  const today = dayOf(now, ctx.installedAt);
  const day = onDay ?? today;
  if (ctx.day1s.some((d) => Math.abs(d - day) < 10)) return;
  ctx.day1s.push(day);
  ctx.day1s.sort((a, b) => a - b);
  ctx.day1Ask.lastAskedDay = today;
  ctx.day1Ask.lastNoDay = null;
  ctx.day1Ask.stoppedFor = null;
  ctx.pinkOn = today - day <= 6;
  ctx.pinkAskedDay = null;
  ctx.pinkAskAgain = false;
  ctx.pending = null;
  if (where !== 'Apple Health') here(ctx, now);
  // A "Yes" on the island is already in the log as a question and an answer.
  if (where !== 'Apple Health' && where !== 'the island') addLine(ctx, now, 'her', 'mood', DAY1_LINE(today - day));
  const ago = `${today - day} day${today - day > 1 ? 's' : ''} ago`;
  const when = day === today ? 'today' : estimated ? `${ago} (her "Earlier"; she can correct it in the app)` : ago;
  logEvent(ctx, now, 'day1', `Day 1 marked for ${when}, from ${where}. Cycle resets, tips switch to the Day 1 to 5 set${ctx.pinkOn ? ', pink on' : ''}`);
}

/** How far back a start can still be corrected, and how far back one can be marked. */
export const DAY1_CORRECT_DAYS = 9;

/** She corrects the latest start, in the app. Only a recent one can be moved, and never onto another cycle. */
export function moveDay1(ctx: PersonalContext, now: number, toDay: number): boolean {
  const today = dayOf(now, ctx.installedAt);
  const last = [...ctx.day1s].filter((d) => d <= today).sort((a, b) => b - a)[0];
  if (last === undefined || today - last > DAY1_CORRECT_DAYS) return false;
  if (toDay === last || toDay > today || today - toDay > DAY1_CORRECT_DAYS) return false;
  if (ctx.day1s.some((d) => d !== last && Math.abs(d - toDay) < 10)) return false;
  ctx.day1s = ctx.day1s.map((d) => (d === last ? toDay : d)).sort((a, b) => a - b);
  // What she logged since belongs to the corrected count.
  for (const s of ctx.stateDays) if (s.day >= Math.min(last, toDay)) s.cycleDay = cycleDayOn(s.day, ctx.day1s);
  for (const d of ctx.daily) if (d.day >= Math.min(last, toDay)) d.cycleDay = cycleDayOn(d.day, ctx.day1s);
  // The pink follows the corrected count, unless she had already said she was back to usual.
  const turnedOffByHer = today - last <= 6 && !ctx.pinkOn;
  const pink = !turnedOffByHer && today - toDay <= 6;
  if (pink && !ctx.pinkOn) { ctx.pinkAskedDay = null; ctx.pinkAskAgain = false; }
  ctx.pinkOn = pink;
  here(ctx, now);
  const ago = today - toDay;
  addLine(ctx, now, 'her', 'mood', DAY1_LINE(ago));
  logEvent(ctx, now, 'day1', `She corrected the start to ${ago === 0 ? 'today' : `${ago} day${ago > 1 ? 's' : ''} ago`}, in the app`);
  return true;
}

export function recordTipShown(ctx: PersonalContext, tipId: string, now: number, where: string) {
  tipStat(ctx, tipId).shown++;
  ctx.kpi.tipsShown++;
  logEvent(ctx, now, 'tip_shown', `${tipId} on the ${where}`);
}

/** `offered`: the tip came after her answer, as its own offer. False when the nudge itself carried it (a way out, a heads-up). */
export function recordTipStarted(ctx: PersonalContext, tipId: string, now: number, offered = true) {
  tipStat(ctx, tipId).started++;
  ctx.kpi.tipsStarted++;
  dayRow(ctx, dayOf(now, ctx.installedAt)).actions++;
  here(ctx, now);
  if (offered && TIPS[tipId]) {
    addLine(ctx, now, 'tend', 'tip', TIPS[tipId].text);
    addLine(ctx, now, 'her', 'answer', TIPS[tipId].action.label);
  }
  logEvent(ctx, now, 'tip_started', `${tipId}: action started`);
}

export function recordTipNotForMe(ctx: PersonalContext, tipId: string, now: number) {
  const s = tipStat(ctx, tipId);
  s.notForMe++;
  ctx.kpi.notForMe++;
  here(ctx, now);
  logEvent(ctx, now, 'tip_not_for_me', `${tipId}: "Not for me"${s.notForMe >= 2 ? '. Will not be offered again' : ''}`);
}

export function recordActionDone(ctx: PersonalContext, tipId: string, now: number) {
  ctx.actionsCompleted++;
  if (ctx.actionsCompleted % RULES.askHelpedEvery === 0) ctx.askHelped = tipId;
  logEvent(ctx, now, 'action_done', `${tipId}: action finished. Watching what happens next, quietly`);
}

/** `ranks`: whether a good outcome should move the tip up. False when the outcome is the action itself. */
export function recordOutcome(ctx: PersonalContext, tipId: string, positive: boolean, summary: string, now: number, ranks = true) {
  if (positive) { ctx.kpi.positiveOutcomes++; if (ranks) tipStat(ctx, tipId).helped++; }
  logEvent(ctx, now, 'outcome', `${tipId}: ${summary}`);
}

export function recordHelpedAnswer(ctx: PersonalContext, yes: boolean, now: number) {
  const id = ctx.askHelped;
  if (!id) return;
  const s = tipStat(ctx, id);
  if (yes) s.helped++; else s.notForMe++;
  ctx.askHelped = null;
  here(ctx, now);
  addLine(ctx, now, 'tend', 'ask', DID_IT_HELP);
  addLine(ctx, now, 'her', 'answer', yes ? CONFIRM_YES : CONFIRM_NO);
  logEvent(ctx, now, 'outcome', `${id}: she said it ${yes ? 'helped' : 'did not help'}`);
}

/** Her own words, written for a "write it out" tip. They stay in her responses: the event log only notes that she wrote. */
export function recordWords(ctx: PersonalContext, now: number, text: string) {
  addLine(ctx, now, 'her', 'words', text);
  here(ctx, now);
  logEvent(ctx, now, 'words', 'She wrote a few lines. Her words stay on the phone');
}

/** Housekeeping that depends only on the date. Safe to call on every tick. */
export function maintain(ctx: PersonalContext, now: number, cycleMode: boolean) {
  const day = dayOf(now, ctx.installedAt);
  if (cycleMode) {
    const cd = cycleDayOn(day, ctx.day1s);
    if (ctx.pinkOn && (cd === null || cd > 7)) { ctx.pinkOn = false; logEvent(ctx, now, 'day1', 'Pink turned off on its own after day 7'); }
    const w = day1Window(day, ctx.day1s);
    if (w.predicted !== null && w.daysPast > 7 && w.daysPast < 60 && ctx.day1Ask.stoppedFor !== w.predicted) {
      ctx.day1Ask.stoppedFor = w.predicted;
      ctx.day1Ask.irregularCount++;
      if (ctx.pending?.kind === 'day1') ctx.pending = null;
      logEvent(ctx, now, 'day1', 'Seven days past the window: stopped asking and noted it');
    }
  } else if (ctx.pinkOn) {
    const last = ctx.day1s.length ? ctx.day1s[ctx.day1s.length - 1] : null;
    if (last === null || day - last > 6) ctx.pinkOn = false;
  }
  if (ctx.snoozedUntil !== null && ctx.snoozedUntil <= now) ctx.snoozedUntil = null;
}

export const nudgesOnDay = (ctx: PersonalContext, day: number) =>
  ctx.nudgeTimes.filter((t) => dayOf(t, ctx.installedAt) === day).length;

export const nudgesInLastDays = (ctx: PersonalContext, now: number, days: number) =>
  ctx.nudgeTimes.filter((t) => t > now - days * DAY && t <= now).length;

/** Share of nudges she answered over the last N days. */
export function recentEngageRate(ctx: PersonalContext, now: number, days: number): number {
  const day = dayOf(now, ctx.installedAt);
  let shown = 0, engaged = 0;
  for (const d of ctx.daily) if (d.day > day - days && d.day <= day) { shown += d.shown; engaged += d.engaged; }
  return shown ? engaged / shown : 0;
}

export const statesToday = (ctx: PersonalContext, day: number) => ctx.stateDays.filter((s) => s.day === day);

export const kindCount = (ctx: PersonalContext, kind: NudgeKind, fromDay: number, toDay: number) =>
  ctx.daily.filter((d) => d.day >= fromDay && d.day <= toDay).reduce((a, d) => a + (d.kinds[kind] ?? 0), 0);

/** Low mood on 8 of the last 14 days, or severe pain marked 3 times. Shown in the app only. */
export function heavyStretch(ctx: PersonalContext, now: number): boolean {
  const day = dayOf(now, ctx.installedAt);
  const lowDays = new Set(ctx.stateDays.filter((s) => s.state === 'down' && s.day > day - RULES.heavyWindowDays && s.day <= day).map((s) => s.day));
  return lowDays.size >= RULES.heavyLowMoodDays || ctx.severePain >= RULES.heavySeverePain;
}

/**
 * Days she has been letting nudges go by. Counts from the first of at least three unanswered in a row,
 * so a week in which nothing was asked does not look like her drifting away.
 */
export function quietDays(ctx: PersonalContext, now: number): number {
  if (ctx.unansweredSince === null || ctx.unanswered < RULES.quietMinUnanswered) return 0;
  return dayOf(now, ctx.installedAt) - dayOf(ctx.unansweredSince, ctx.installedAt);
}
