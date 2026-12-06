// Whiteboard box: Static rules. They gate every nudge and explain themselves in plain words.

import { DAY, HOUR, dayOf, fmtShortDate, fmtTime, hourOf } from './clock';
import { RULES, UNTIL_I_SAY } from './config';
import { nudgesInLastDays, nudgesOnDay, quietDays, recentEngageRate } from './personalContext';
import type { NudgeKind, PersonalContext, Profile, Topic } from './types';

export { RULES, UNTIL_I_SAY };

export interface Budget {
  perDay: number;
  perWeek: number | null;
  phase: string;
  /** For the Director: why this is the allowance. */
  why: string;
  /** The same, in the words the app uses to her. */
  say: string;
}

/**
 * How often it may speak. The allowance shrinks as it gets to know her:
 * it needs answers early on, and should need very few later.
 */
export function budget(ctx: PersonalContext, profile: Profile, now: number): Budget {
  const day = dayOf(now, ctx.installedAt);
  const cap = (n: number) => Math.max(0, Math.min(n, RULES.maxPerDay, profile.dailyBudget));
  let b: Budget;
  if (day < 7) {
    b = { perDay: cap(2), perWeek: null, phase: 'First week', why: 'First week: up to 2 a day while it learns her baseline', say: 'First week: up to 2 questions a day while I learn what is usual for you' };
  } else if (day < 30) {
    const rate = recentEngageRate(ctx, now, 7);
    b = rate >= 0.75
      ? { perDay: cap(2), perWeek: null, phase: 'First month', why: `She answered ${Math.round(rate * 100)}% this week: up to 2 a day`, say: 'You answered most of them this week: up to 2 questions a day' }
      : { perDay: cap(1), perWeek: null, phase: 'First month', why: 'After week 1: 1 a day unless she answers most of them', say: 'After the first week: 1 question a day, unless you answer most of them' };
  } else if (day < 90) {
    b = { perDay: cap(1), perWeek: 5, phase: 'Settled', why: 'After a month: at most 5 a week, at the times she answers', say: 'After a month: at most 5 questions a week, at the times you tend to answer' };
  } else {
    b = { perDay: cap(1), perWeek: 3, phase: 'Long term', why: 'After three months: at most 3 a week', say: 'After three months: at most 3 questions a week' };
  }
  if (ctx.drift.choice === 'quieter') {
    b.perDay = Math.min(b.perDay, 1);
    b.perWeek = Math.min(b.perWeek ?? 2, 2);
    b.why = 'She chose "quieter": at most 2 a week';
    b.say = 'You chose quieter: at most 2 questions a week';
  }
  return b;
}

export interface RuleCheck { allowed: boolean; rule: string; reason: string }

const no = (rule: string, reason: string): RuleCheck => ({ allowed: false, rule, reason });

export const isPaused = (profile: Profile, now: number) => profile.pausedUntil !== null && profile.pausedUntil > now;

const WINDOW_HOURS = 3;
const windowOf = (hour: number) => Math.floor(hour / WINDOW_HOURS);
const windowLabel = (w: number) => `${w * WINDOW_HOURS}:00 and ${(w + 1) * WINDOW_HOURS}:00`;

export interface WindowStat { window: number; label: string; shown: number; engaged: number }

/** Her answers grouped into three-hour windows of the day. */
export function windowStats(ctx: PersonalContext): WindowStat[] {
  const out: WindowStat[] = [];
  for (let w = 0; w < 24 / WINDOW_HOURS; w++) out.push({ window: w, label: windowLabel(w), shown: 0, engaged: 0 });
  for (const [h, s] of Object.entries(ctx.hourStats)) {
    const w = out[windowOf(Number(h))];
    w.shown += s.shown; w.engaged += s.engaged;
  }
  return out;
}

/** The windows in which she tends to answer, best first. */
export function bestWindows(ctx: PersonalContext): WindowStat[] {
  return windowStats(ctx)
    .filter((w) => w.engaged >= 2)
    .sort((a, b) => b.engaged / b.shown - a.engaged / a.shown || b.engaged - a.engaged);
}

/** Once a better window is known, stop asking in one where she has never answered. */
function badWindow(ctx: PersonalContext, hour: number): string | null {
  if (ctx.vetoed.includes('window')) return null;
  const stats = windowStats(ctx);
  const here = stats[windowOf(hour)];
  if (here.shown < 3 || here.engaged > 0) return null;
  if (!stats.some((w) => w.engaged >= 2)) return null;
  return `She has not answered between ${here.label} (0 of ${here.shown}): waiting for a better window`;
}

/** The gate every island nudge passes. Day 1 is time-sensitive, so the softer rules do not hold it. */
export function allowNudge(ctx: PersonalContext, profile: Profile, now: number, kind: NudgeKind, topic: Topic, sessionId: string | null): RuleCheck {
  const day = dayOf(now, ctx.installedAt);
  if (!profile.setupDone) return no('setup', 'Setup is not finished');
  if (isPaused(profile, now)) {
    return no('pause', profile.pausedUntil === UNTIL_I_SAY ? 'Paused until she says' : `Paused until ${fmtShortDate(profile.pausedUntil!)}, ${fmtTime(profile.pausedUntil!)}`);
  }
  if (ctx.snoozedUntil !== null && ctx.snoozedUntil > now) return no('snooze', `"Not now" tapped: quiet until ${fmtTime(ctx.snoozedUntil)}`);
  if (kind !== 'day1' && profile.mutedTopics.includes(topic)) return no('mute', `She muted the topic "${topic}"`);

  const quiet = quietDays(ctx, now);
  if (quiet >= RULES.quietSilentDays) return no('quiet', `No answer for ${quiet} days: the island stays silent. One question waits in the app`);

  const b = budget(ctx, profile, now);
  if (b.perDay <= 0) return no('budget', 'Her daily budget is 0');
  const today = nudgesOnDay(ctx, day);
  if (today >= b.perDay) return no('budget', `Budget used: ${today} of ${b.perDay} today`);
  if (ctx.lastNudgeAt !== null && now - ctx.lastNudgeAt < RULES.minGapHours * HOUR) {
    return no('gap', `Last nudge at ${fmtTime(ctx.lastNudgeAt)}: ${RULES.minGapHours} h must pass`);
  }
  if (sessionId && ctx.nudgedSessions.includes(sessionId)) return no('session', 'Already nudged in this scroll session');

  // When she has stopped answering, everything slows down, Day 1 included.
  if (quiet >= RULES.quietSlowDays && ctx.lastNudgeAt !== null && now - ctx.lastNudgeAt < 3 * DAY) {
    return no('quiet', `No answer for ${quiet} days: asks every third day at most`);
  }
  if (ctx.unanswered >= RULES.quietMinUnanswered && ctx.lastNudgeAt !== null && now - ctx.lastNudgeAt < 2 * DAY) {
    return no('quiet', `${ctx.unanswered} in a row went unanswered: asks every other day at most`);
  }

  if (kind !== 'day1') {
    if (b.perWeek !== null) {
      const week = nudgesInLastDays(ctx, now, 7);
      if (week >= b.perWeek) return no('week', `${week} of ${b.perWeek} this week: staying quiet`);
    }
    const st = ctx.nudgeStats[kind];
    if (st.factor < 1 && st.lastShownAt !== null) {
      const usual = b.perWeek !== null ? (7 * 24) / b.perWeek : 24 / b.perDay;
      if (now - st.lastShownAt < (usual / st.factor) * HOUR) {
        const share = st.factor === 0.5 ? 'half' : st.factor === 0.25 ? 'a quarter' : 'an eighth';
        return no('halved', `Ignored twice in a row: this kind is shown ${share} as often`);
      }
    }
    const win = badWindow(ctx, hourOf(now));
    if (win) return no('window', win);
  }
  const week = b.perWeek !== null ? `, ${nudgesInLastDays(ctx, now, 7)} of ${b.perWeek} this week` : '';
  return { allowed: true, rule: 'ok', reason: `${today} of ${b.perDay} used today${week}` };
}

/** Quiet notifications: one a day at most, never at night, only for something that cannot wait. */
export function allowNotification(ctx: PersonalContext, profile: Profile, now: number): RuleCheck {
  const hour = hourOf(now);
  if (!profile.setupDone) return no('setup', 'Setup is not finished');
  if (!profile.surfaces.notifications) return no('off', 'Quiet notifications are turned off');
  if (isPaused(profile, now)) return no('pause', 'Paused');
  if (hour >= RULES.notifQuietFrom || hour < RULES.notifQuietTo) return no('night', `Held: notifications wait from ${RULES.notifQuietFrom}:00 to 0${RULES.notifQuietTo}:00`);
  if (ctx.notifiedDay === dayOf(now, ctx.installedAt)) return no('one', 'One quiet notification a day at most');
  return { allowed: true, rule: 'ok', reason: 'Allowed' };
}

const KIND_LABEL: Record<NudgeKind, string> = { checkin: 'check-ins', confirm: 'stated guesses', wayout: 'ways out', lookahead: 'heads-ups', day1: 'Day 1 questions' };

/** The kinds two ignores in a row have made rarer, in plain words. Day 1 is never slowed this way. */
export function slowedKinds(ctx: PersonalContext): string[] {
  return (Object.entries(ctx.nudgeStats) as [NudgeKind, PersonalContext['nudgeStats'][NudgeKind]][])
    .filter(([k, s]) => k !== 'day1' && s.factor < 1)
    .map(([k]) => KIND_LABEL[k]);
}

/** "a, b and c" */
export const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The rules as she can read them, with live numbers. Shown under the hood. */
export function ruleLines(ctx: PersonalContext, profile: Profile, now: number): string[] {
  const b = budget(ctx, profile, now);
  const day = dayOf(now, ctx.installedAt);
  const halved = slowedKinds(ctx);
  return [
    b.why,
    `${nudgesOnDay(ctx, day)} of ${b.perDay} used today${b.perWeek !== null ? `, ${nudgesInLastDays(ctx, now, 7)} of ${b.perWeek} this week` : ''}`,
    `${RULES.minGapHours} h between nudges, 1 per scroll session`,
    halved.length ? `Shown less often after two ignores: ${listOf(halved)}` : 'Two ignores in a row halve that kind of nudge',
    'Neutral words only outside the app',
  ];
}
