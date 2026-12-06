// The KPI log. These are the numbers the opt-in anonymous logs would carry: reactions only, never health data.

import type { PersonalContext } from './types';

export interface KpiRow { label: string; value: string; detail?: string }

const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');

export function kpiRows(ctx: PersonalContext): KpiRow[] {
  const k = ctx.kpi;
  const guesses = k.rightGuesses + k.wrongGuesses;
  return [
    { label: 'Nudges answered', value: `${k.engaged} of ${k.shown}`, detail: share(k.engaged, k.shown) },
    { label: 'Ignored', value: String(k.ignored), detail: share(k.ignored, k.shown) },
    { label: '"Not now"', value: String(k.snoozed), detail: share(k.snoozed, k.shown) },
    { label: 'Tips started', value: `${k.tipsStarted} of ${k.tipsShown}`, detail: share(k.tipsStarted, k.tipsShown) },
    { label: '"Not for me"', value: String(k.notForMe) },
    { label: 'Good outcomes', value: `${k.positiveOutcomes} of ${ctx.actionsCompleted}`, detail: share(k.positiveOutcomes, ctx.actionsCompleted) },
    { label: 'Stated guesses right', value: `${k.rightGuesses} of ${guesses}`, detail: share(k.rightGuesses, guesses) },
    { label: 'Logged by herself', value: String(k.selfLogs) },
    { label: 'Weekly patterns opened', value: String(k.weeklyOpens) },
    { label: 'Quiet notifications', value: String(k.notifications) },
  ];
}

/** Nudges shown in each week since install, oldest first. */
export function nudgesPerWeek(ctx: PersonalContext, upToDay: number): { week: number; shown: number; engaged: number }[] {
  const weeks = Math.floor(upToDay / 7) + 1;
  const out = Array.from({ length: weeks }, (_, week) => ({ week, shown: 0, engaged: 0 }));
  for (const d of ctx.daily) {
    if (d.day < 0 || d.day > upToDay) continue;
    const w = out[Math.floor(d.day / 7)];
    w.shown += d.shown; w.engaged += d.engaged;
  }
  return out;
}
