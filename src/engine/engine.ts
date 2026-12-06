// The loop on the whiteboard, end to end:
// signals -> agent -> behavior pattern -> match with findings and personal context -> static rules
// -> wait for an idle moment -> nudge -> engaged? -> tips -> outcome -> personal context.
//
// evaluate() only reads. Everything below it writes to the world it is given,
// so the live prototype and the long simulation run exactly the same code.

import { DRIFT_Q, NOTIFICATION_QUESTION, NOTIFICATION_WEEK, REMINDER_TEXT } from '../copy';
import { derivePattern } from './agent';
import { HOUR, at, dayOf, hourOf, weekdayOf } from './clock';
import { RULES, UNTIL_I_SAY } from './config';
import { cycleDayOn, cycleLength } from './cycle';
import { FINDINGS, guessState, matchFindings } from './findings';
import { isIdle, isWatchedApp } from './idle';
import { pickNudge } from './nudge';
import { settleWatches, startWatch } from './outcome';
import {
  addLine, logEvent, maintain, markHere, noteDay, nudgesInLastDays, nudgesOnDay, recordActionDone, recordDay1, recordReply, recordSelfLog,
  recordShown, recordTipStarted, recordWords, type ReplyResult,
} from './personalContext';
import { allowNotification, allowNudge, budget } from './rules';
import { TIPS, rankTips } from './tips';
import type { Evaluation, Nudge, StateId, World } from './types';

export function evaluate(w: World): Evaluation {
  const { now, signals, profile, ctx, session } = w;
  const day = dayOf(now, ctx.installedAt);
  const hour = hourOf(now);
  const cycleDay = profile.mode === 'cycle' ? cycleDayOn(day, ctx.day1s) : null;
  const length = cycleLength(ctx.day1s);
  const pattern = derivePattern(signals, { cycleDay, cycleLength: length, mode: profile.mode, hour, profile });
  const guess = guessState(pattern.tags, ctx, profile, day, cycleDay);
  const inSession = !!session && isWatchedApp(session.app, profile);
  const tips = rankTips(guess.state, guess.finding?.tips ?? [], ctx, { hour, inSession });
  const idle = isIdle(session, profile, now);
  const pick = pickNudge({ now, day, hour, cycleDay, profile, ctx, session, guess, tips, idle });
  const b = budget(ctx, profile, now);

  let rule = { allowed: true, reason: 'Nothing to gate' };
  let show = false;
  let hold: string | null = null;
  if (!profile.setupDone) hold = 'Setup is not finished';
  else if (!pick.nudge) hold = pick.why;
  else {
    rule = allowNudge(ctx, profile, now, pick.nudge.kind, pick.nudge.topic, session?.id ?? null);
    if (!rule.allowed) hold = rule.reason;
    else if (!idle.idle) hold = idle.reason;
    else show = true;
  }
  return {
    now, day, hour, cycleDay, cycleLength: length,
    tags: pattern.tags, patternSummary: pattern.summary,
    guess, tips, rule,
    budget: { perDay: b.perDay, perWeek: b.perWeek, usedToday: nudgesOnDay(ctx, day), usedWeek: nudgesInLastDays(ctx, now, 7), why: b.why },
    idle, nudge: profile.setupDone ? pick.nudge : null, nudgeWhy: pick.why, show, hold,
  };
}

/** Tips for a state she confirmed or logged. Findings propose, personal context ranks. */
export function tipsFor(w: World, state: StateId): string[] {
  if (state === 'fine') return [];
  const ev = evaluate(w);
  let preferred: string[] = [];
  if (ev.guess.state === state && ev.guess.finding) preferred = ev.guess.finding.tips;
  else {
    const forState = FINDINGS.filter((f) => f.state === state && (!f.mode || f.mode === w.profile.mode));
    const match = forState.find((f) => f.when.every((t) => ev.tags.includes(t))) ?? forState[0];
    preferred = match ? match.tips : [];
  }
  const inSession = !!w.session && isWatchedApp(w.session.app, w.profile);
  return rankTips(state, preferred, w.ctx, { hour: ev.hour, inSession }).slice(0, RULES.maxTips);
}

export interface Effects {
  /** A quiet notification to put on the lock screen, if one was sent. */
  notification: string | null;
}

function notify(w: World, text: string, force = false): boolean {
  const { ctx, profile, now } = w;
  if (!force && !allowNotification(ctx, profile, now).allowed) return false;
  if (!force) ctx.notifiedDay = dayOf(now, ctx.installedAt);
  ctx.kpi.notifications++;
  logEvent(ctx, now, 'notification', `Quiet notification: "${text}"`);
  return true;
}

/** Everything that happens on its own as time passes. Safe to call on every tick. */
export function housekeeping(w: World): Effects {
  const { ctx, profile, now } = w;
  const fx: Effects = { notification: null };
  if (!profile.setupDone) return fx;
  const day = dayOf(now, ctx.installedAt);
  const hour = hourOf(now);

  maintain(ctx, now, profile.mode === 'cycle');
  noteDay(ctx, now, w.signals);
  settleWatches(w);

  if (ctx.pending && dayOf(ctx.pending.createdAt, ctx.installedAt) !== day) {
    logEvent(ctx, now, 'widget_expired', `"${ctx.pending.text}" was not answered on the widget. Dropped, no penalty`);
    ctx.pending = null;
  }

  // Reminders she asked for arrive at the time she chose.
  const dueReminders = ctx.reminders.filter((r) => r.at <= now);
  if (dueReminders.length) {
    ctx.reminders = ctx.reminders.filter((r) => r.at > now);
    const fresh = dueReminders.filter((r) => now - r.at < HOUR);
    if (fresh.length && profile.pausedUntil === null && notify(w, fresh[fresh.length - 1].label, true)) fx.notification = fresh[fresh.length - 1].label;
  }

  // Sunday evening: the week's patterns are computed on the phone.
  if (weekdayOf(now) === RULES.weeklyWeekday && hour >= RULES.weeklyHour && ctx.weekly.readyDay !== day && day >= 6) {
    ctx.weekly.readyDay = day;
    logEvent(ctx, now, 'weekly', "The week's patterns were computed on the phone");
    if (notify(w, NOTIFICATION_WEEK)) fx.notification = NOTIFICATION_WEEK;
  }

  // No idle moment: the widget carries the question. Only Day 1 earns a notification.
  const ev = evaluate(w);
  if (ev.nudge && !ev.show && ev.rule.allowed && !ctx.pending) {
    const urgent = ev.nudge.kind === 'day1' && ev.nudge.variant !== 'end';
    const noIsland = !profile.surfaces.liveActivities;
    if (hour >= RULES.carryHour || (urgent && hour >= 12) || (noIsland && hour >= RULES.notifQuietTo)) {
      ctx.pending = ev.nudge;
      logEvent(ctx, now, 'widget_carry', `No idle moment: the widget now carries "${ev.nudge.text}"`);
      if (urgent && notify(w, NOTIFICATION_QUESTION)) fx.notification = NOTIFICATION_QUESTION;
    }
  }
  return fx;
}

/** The nudge appears. */
export function showNudge(w: World, n: Nudge, where = 'island') {
  recordShown(w.ctx, n, w.now, where === 'island' ? w.session?.id ?? null : null, where);
}

export interface ReplyOutcome {
  result: ReplyResult;
  /** The state tips are for, when her reply named one. */
  state: StateId | null;
  /** Tips to show one at a time. Empty unless she engaged and there is something to offer. */
  tips: string[];
  /** A tip whose action should start straight away (way out, look-ahead). */
  startTip: string | null;
}

/** She answered. The "Yes" branch of "engaged?": tips follow only from here. */
export function reply(w: World, n: Nudge, replyId: string): ReplyOutcome {
  const tags = evaluate(w).tags;
  const about = n.kind === 'checkin' ? n.lowState : n.kind === 'confirm' ? n.state : null;
  const pointing = about ? matchFindings(tags, w.profile.mode).filter((f) => f.state === about).map((f) => f.id) : [];
  const result = recordReply(w.ctx, n, replyId, w.now, tags, pointing);
  const state = result.confirmed;
  const tips = state ? tipsFor(w, state) : [];
  return { result, state, tips, startTip: result.startTip };
}

/** She started it herself, from the widget, the island glyph or the app. */
export function selfLog(w: World, state: StateId, where: string, severe = false): string[] {
  const tags = evaluate(w).tags;
  // Any finding that pointed at this state today was right about her.
  const credited = matchFindings(tags, w.profile.mode).filter((f) => f.state === state).map((f) => f.id);
  recordSelfLog(w.ctx, state, w.now, tags, where, severe, credited);
  return tipsFor(w, state);
}

/** She typed something into the log. Nothing is read into it: it is hers. */
export function writeWords(w: World, text: string) {
  const words = text.trim();
  if (words) recordWords(w.ctx, w.now, words);
}

/** She tapped a tip's one action. `offered` is false when the nudge itself carried the tip. */
export function beginTip(w: World, tipId: string, offered = true) {
  const tip = TIPS[tipId];
  if (!tip) return;
  recordTipStarted(w.ctx, tipId, w.now, offered);
  if (tip.action.kind === 'reminder') {
    const day = dayOf(w.now, w.ctx.installedAt);
    let when = at(day, 0, Math.round(tip.action.atHour * 60), w.ctx.installedAt);
    if (when <= w.now) when += 24 * HOUR;
    w.ctx.reminders.push({ at: when, label: REMINDER_TEXT[tipId] ?? tip.text });
  }
}

/** The action finished. From here the phone watches quietly. */
export function finishAction(w: World, tipId: string, state: StateId) {
  recordActionDone(w.ctx, tipId, w.now);
  startWatch(w, tipId, state, w.now);
}

export function markDay1(w: World, where: string, onDay?: number) {
  recordDay1(w.ctx, w.now, where, onDay);
}

/** She opened the weekly patterns. */
export function openWeekly(w: World) {
  const { ctx, now } = w;
  if (ctx.weekly.readyDay === null || ctx.weekly.openedDay === ctx.weekly.readyDay) return;
  ctx.weekly.openedDay = ctx.weekly.readyDay;
  ctx.kpi.weeklyOpens++;
  markHere(ctx, now);
  logEvent(ctx, now, 'weekly_opened', 'She opened the weekly patterns');
}

/** After 14 quiet days the app asks once: quieter, pause, or keep. */
export function answerDrift(w: World, choice: 'quieter' | 'pause' | 'keep') {
  const { ctx, now } = w;
  ctx.drift = { asked: true, choice };
  markHere(ctx, now);
  addLine(ctx, now, 'tend', 'ask', DRIFT_Q);
  addLine(ctx, now, 'her', 'answer', choice === 'quieter' ? 'Quieter' : choice === 'pause' ? 'Pause' : 'Keep');
  if (choice === 'pause') w.profile.pausedUntil = UNTIL_I_SAY;
  logEvent(ctx, now, 'drift', `After a quiet stretch she chose: ${choice}`);
}

export function vetoPlanItem(w: World, key: string, vetoed: boolean) {
  const { ctx, now } = w;
  const has = ctx.vetoed.includes(key);
  if (vetoed && !has) ctx.vetoed.push(key);
  if (!vetoed && has) ctx.vetoed = ctx.vetoed.filter((k) => k !== key);
  logEvent(ctx, now, 'plan_veto', `${vetoed ? 'Vetoed' : 'Allowed again'}: ${key}`);
}
