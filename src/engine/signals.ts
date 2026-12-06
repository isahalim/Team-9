// Whiteboard box: Phone + sources. All passive.

import type { Profile, Signals } from './types';

export const defaultSignals = (): Signals => ({
  sleepHours: 7.3,
  hrvDelta: 0,
  tempDelta: 0,
  steps: 4200,
  daylightMin: 30,
  calendarLoad: 'normal',
  weatherC: 18,
  roomWarm: false,
  lateScrollMin: 10,
  lateEats: false,
  musicMood: 'neutral',
});

export const defaultProfile = (): Profile => ({
  setupDone: false,
  mode: 'cycle',
  lifeStage: 'regular',
  ageBand: '25 to 34',
  conditions: [],
  contraception: 'none',
  workPattern: 'Weekdays, daytime',
  hasWearable: true,
  hasIsland: true,
  sources: { health: true, calendar: true, weather: true, usage: true, music: true },
  watchedApps: ['clips', 'feed', 'shop', 'eats'],
  surfaces: { liveActivities: true, lockWidget: true, homeWidget: true, notifications: true, pinkClock: true, calendar: true },
  dailyBudget: 2,
  mutedTopics: [],
  anonymousLogs: false,
  pausedUntil: null,
});

/** What the phone is currently reporting, in plain words. Shown under the hood only. */
export function describeSignals(s: Signals, p: Profile): string[] {
  const out: string[] = [];
  out.push(`Sleep ${s.sleepHours.toFixed(1)} h${p.hasWearable ? '' : ' (estimated from phone use)'}`);
  if (p.hasWearable && p.sources.health) {
    out.push(`HRV ${s.hrvDelta >= 0 ? '+' : ''}${Math.round(s.hrvDelta)}%`);
    out.push(`Wrist temp ${s.tempDelta >= 0 ? '+' : ''}${s.tempDelta.toFixed(1)}°`);
  }
  out.push(`${s.steps.toLocaleString('en-US')} steps`, `${Math.round(s.daylightMin)} min daylight`);
  if (p.sources.calendar) out.push(`Calendar ${s.calendarLoad}`);
  if (p.sources.weather) out.push(`${Math.round(s.weatherC)}° outside${s.roomWarm ? ', warm room' : ''}`);
  if (p.sources.usage) out.push(`${Math.round(s.lateScrollMin)} min late scroll${s.lateEats ? ', late food order' : ''}`);
  if (p.sources.music) out.push(`Music ${s.musicMood}`);
  return out;
}

/**
 * What the phone would measure if she really did the action.
 * In the prototype this stands in for real sensors, so the outcome watcher has something to see.
 */
export function applyAction(s: Signals, tipId: string) {
  if (tipId === 'daylight') { s.daylightMin += 2; s.steps += 220; }
  if (tipId === 'walk') { s.daylightMin += 5; s.steps += 550; }
  if (tipId === 'stretch') s.steps += 40;
}
