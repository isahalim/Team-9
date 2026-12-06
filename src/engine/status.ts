// The one plain line the lock-screen widget shows. It describes the day, never the body.

import { SEVERE_LINE, STATUS_LINE, easyLine } from '../copy';
import { dayOf, hourOf } from './clock';
import { statesToday } from './personalContext';
import type { Guess, PersonalContext, StateId } from './types';

/**
 * The mood the whole app takes its colour from: the last thing she said about today.
 * "Good" counts only when she tapped it herself; an "OK" to a question clears the colour instead.
 */
export function moodToday(ctx: PersonalContext, now: number): StateId | null {
  const today = statesToday(ctx, dayOf(now, ctx.installedAt));
  const last = today[today.length - 1];
  if (!last) return null;
  if (last.state !== 'fine') return last.state;
  return last.source === 'self' ? 'fine' : null;
}

/** She has already marked today's ache as severe. Once a day is what the heavy-stretch rule counts, so the app takes it once. */
export function severeToday(ctx: PersonalContext, now: number): boolean {
  const day = dayOf(now, ctx.installedAt);
  return ctx.thread.some((l) => l.text === SEVERE_LINE && dayOf(l.t, ctx.installedAt) === day);
}

export function statusLine(ctx: PersonalContext, now: number, guess: Guess): string {
  const day = dayOf(now, ctx.installedAt);
  const known = [...statesToday(ctx, day)].reverse().find((s) => s.state !== 'fine');
  if (known) return STATUS_LINE[known.state];
  if (guess.state !== 'fine') return easyLine(hourOf(now));
  return STATUS_LINE.fine;
}
