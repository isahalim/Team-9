// Whiteboard box: Agent -> Behavior pattern.
// Transparent rules, no model calls. Each tag is one plain threshold.

import type { Mode, Profile, Signals, Tag } from './types';

export interface PatternInput {
  cycleDay: number | null;
  cycleLength: number;
  mode: Mode;
  hour: number;
  profile: Profile;
}

export interface BehaviorPattern {
  tags: Tag[];
  summary: string;
}

const LABEL: Record<Tag, string> = {
  shortSleep: 'short sleep',
  goodSleep: 'good sleep',
  lateScroll: 'long late scroll',
  lateEats: 'late food order',
  lowHrv: 'low HRV',
  tempUp: 'temperature up',
  heavyDay: 'packed calendar',
  lowMovement: 'little movement',
  lowDaylight: 'little daylight',
  warmContext: 'warm surroundings',
  lowMusic: 'low-key music',
  menses: 'day 1 to 5',
  midCycle: 'mid-cycle',
  lutealLate: 'last week of the cycle',
  afternoon: 'afternoon',
  evening: 'evening',
};

export const tagLabel = (t: Tag) => LABEL[t];

export function derivePattern(s: Signals, i: PatternInput): BehaviorPattern {
  const tags: Tag[] = [];
  const src = i.profile.sources;
  const wearable = i.profile.hasWearable && src.health;

  if (s.sleepHours < 6.2) tags.push('shortSleep');
  else if (s.sleepHours >= 7.2) tags.push('goodSleep');

  if (src.usage) {
    if (s.lateScrollMin >= 30) tags.push('lateScroll');
    if (s.lateEats) tags.push('lateEats');
  }
  if (wearable) {
    if (s.hrvDelta <= -10) tags.push('lowHrv');
    if (s.tempDelta >= 0.3) tags.push('tempUp');
  }
  if (src.calendar && s.calendarLoad === 'heavy') tags.push('heavyDay');
  if (src.health) {
    if (i.hour >= 14 && s.steps < 2500) tags.push('lowMovement');
    if (i.hour >= 13 && s.daylightMin < 15) tags.push('lowDaylight');
  }
  if ((src.weather && s.weatherC >= 28) || s.roomWarm) tags.push('warmContext');
  if (src.music && s.musicMood === 'low') tags.push('lowMusic');

  if (i.mode === 'cycle' && i.cycleDay !== null) {
    if (i.cycleDay <= 5) tags.push('menses');
    else if (i.cycleDay >= i.cycleLength - 6) tags.push('lutealLate');
    else if (i.cycleDay >= 8 && i.cycleDay <= i.cycleLength - 10) tags.push('midCycle');
  }
  if (i.hour >= 13 && i.hour < 18) tags.push('afternoon');
  if (i.hour >= 20 || i.hour < 4) tags.push('evening');

  const shown = tags.filter((t) => t !== 'afternoon' && t !== 'evening' && t !== 'goodSleep' && t !== 'midCycle');
  const parts = shown.map((t) => (t === 'lutealLate' || t === 'menses') && i.cycleDay !== null ? `day ${i.cycleDay}` : LABEL[t]);
  return { tags, summary: parts.length ? parts.join(' + ') : 'nothing unusual' };
}
