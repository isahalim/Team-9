// Did it help? The phone watches what happens next and rarely asks.
// Short actions: did she leave the app, did steps or daylight go up. Reminders: how the night went.

import { MIN, at, dayOf } from './clock';
import { RULES } from './config';
import { APP_LABEL } from './idle';
import { recordOutcome } from './personalContext';
import { TIPS } from './tips';
import type { OutcomeWatch, StateId, World } from './types';

/** Called when an action finishes. Remembers what to compare against. */
export function startWatch(w: World, tipId: string, state: StateId, finishedAt: number): OutcomeWatch {
  const overnight = TIPS[tipId]?.action.kind === 'reminder';
  const day = dayOf(finishedAt, w.ctx.installedAt);
  const watch: OutcomeWatch = {
    tipId, state,
    kind: overnight ? 'overnight' : 'short',
    finishedAt,
    due: overnight ? at(day + 1, 9, 0, w.ctx.installedAt) : finishedAt + RULES.outcomeWindowMin * MIN,
    sessionId: w.session?.id ?? null,
    app: w.session?.app ?? null,
    steps: w.signals.steps,
    daylightMin: w.signals.daylightMin,
    sleepBefore: w.signals.sleepHours,
    lateBefore: w.signals.lateScrollMin,
  };
  w.ctx.watches.push(watch);
  return watch;
}

export function resolveWatch(w: World, watch: OutcomeWatch): { positive: boolean; summary: string } {
  const s = w.signals;
  if (watch.kind === 'overnight') {
    const sleptMore = s.sleepHours - watch.sleepBefore >= 0.4;
    const scrolledLess = watch.lateBefore - s.lateScrollMin >= 15 || (watch.lateBefore >= 30 && s.lateScrollMin < 30);
    if (sleptMore) return { positive: true, summary: `slept ${s.sleepHours.toFixed(1)} h after it (${watch.sleepBefore.toFixed(1)} h the night before)` };
    if (scrolledLess) return { positive: true, summary: `late scrolling fell from ${Math.round(watch.lateBefore)} to ${Math.round(s.lateScrollMin)} min` };
    return { positive: false, summary: 'the night looked the same as before' };
  }
  const app = watch.app ? APP_LABEL[watch.app] : 'the app';
  const left = watch.sessionId !== null && w.session?.id !== watch.sessionId;
  const moved = s.steps - watch.steps >= 200 || s.daylightMin - watch.daylightMin >= 2;
  if (left) return { positive: true, summary: `she left ${app} within ${RULES.outcomeWindowMin} minutes` };
  if (moved) return { positive: true, summary: 'steps or daylight went up afterwards' };
  if (watch.sessionId !== null) return { positive: false, summary: `still in ${app} ${RULES.outcomeWindowMin} minutes later` };
  return { positive: false, summary: 'nothing the phone could see changed' };
}

/** Settles every watch that has come due. Returns how many were settled. */
export function settleWatches(w: World): number {
  const due = w.ctx.watches.filter((x) => x.due <= w.now);
  if (!due.length) return 0;
  for (const watch of due) {
    const r = resolveWatch(w, watch);
    // "Close this for now?" always ends with the app closed, so that outcome says nothing about whether it helped.
    recordOutcome(w.ctx, watch.tipId, r.positive, r.summary, w.now, TIPS[watch.tipId]?.action.kind !== 'closeApp');
  }
  w.ctx.watches = w.ctx.watches.filter((x) => x.due > w.now);
  return due.length;
}
