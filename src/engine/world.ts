// Builds the world the engine runs in: a clock, the phone's signals, her profile, personal context, and the app she is in.

import { MIN, at } from './clock';
import { logEvent, newContext } from './personalContext';
import { defaultProfile, defaultSignals } from './signals';
import type { AppId, Mode, Profile, Session, World } from './types';

/** A scroll session that has been going for a while: what "idle" looks like to the detector. */
export function scrollSession(app: AppId, now: number, minutes: number, scrolls = 6): Session {
  const startedAt = now - minutes * MIN;
  return { id: `s${startedAt}`, app, startedAt, scrolls, lastScrollAt: now, lastTypingAt: null, searchFocused: false };
}

/** A phone on which the app was just installed and not yet set up. Monday, 08:00. */
export function freshWorld(): World {
  const now = at(0, 8, 0);
  return { now, signals: defaultSignals(), profile: defaultProfile(), ctx: newContext(now), session: null };
}

export interface SetupAnswers {
  profile?: Partial<Profile>;
  /** Cycle starts found in Apple Health, as day indexes relative to install (negative = before). */
  imported?: number[];
  /** Days ago her last one started, when she typed it in herself. */
  lastStartDaysAgo?: number | null;
}

export const modeFor = (lifeStage: Profile['lifeStage'], knowsLastStart: boolean): Mode =>
  lifeStage === 'regular' || (lifeStage === 'unsure' && knowsLastStart) ? 'cycle' : 'symptom';

/** Finishes setup. Used by the setup screens, the scenarios, the simulation and the tests. */
export function completeSetup(w: World, a: SetupAnswers = {}): World {
  Object.assign(w.profile, a.profile ?? {});
  const p = w.profile;
  const imported = p.sources.health ? a.imported ?? [] : [];
  const typed = a.lastStartDaysAgo !== undefined && a.lastStartDaysAgo !== null ? [-Math.abs(a.lastStartDaysAgo)] : [];
  const starts = imported.length ? imported : typed;
  if (!a.profile?.mode) p.mode = modeFor(p.lifeStage, starts.length > 0);
  w.ctx.day1s = p.mode === 'cycle' || starts.length ? [...starts].sort((x, y) => x - y) : [];
  p.setupDone = true;
  w.ctx.installedAt = w.now;
  const how = imported.length ? `${imported.length} cycle starts imported from Apple Health` : typed.length ? 'last start typed in once' : 'no cycle dates';
  logEvent(w.ctx, w.now, 'setup', `Setup finished: ${p.mode === 'cycle' ? 'cycle-led' : 'symptom-led'}, ${p.hasWearable ? 'wearable' : 'phone only'}, ${how}`);
  return w;
}
