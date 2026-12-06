// Whiteboard box: Tips. Shown only after she engages. Each tip carries exactly one action.
// The wording appears on the island and widget, so it stays neutral.
// These tips are examples; real ones come from the findings pack once it is sourced and reviewed.

import type { PersonalContext, StateId, Tip } from './types';

const ALL: Exclude<StateId, 'fine'>[] = ['lowEnergy', 'foggy', 'tense', 'achy', 'down', 'restless', 'warm'];

export const TIPS: Record<string, Tip> = {
  daylight: { id: 'daylight', name: 'Daylight', text: 'Two minutes of daylight?', action: { kind: 'timer', label: 'Start 2 min', minutes: 2 }, states: ['lowEnergy', 'foggy', 'down'], hours: [7, 18] },
  breathing: { id: 'breathing', name: 'Slow breathing', text: 'One minute of slow breathing?', action: { kind: 'timer', label: 'Start 1 min', minutes: 1 }, states: ['tense', 'foggy', 'warm', 'restless', 'achy'] },
  stretch: { id: 'stretch', name: 'Stretching', text: 'Two minutes of gentle stretching?', action: { kind: 'timer', label: 'Start 2 min', minutes: 2 }, states: ['achy', 'lowEnergy', 'tense'] },
  warmth: { id: 'warmth', name: 'Warmth', text: 'Something warm and five slow minutes?', action: { kind: 'timer', label: 'Start 5 min', minutes: 5 }, states: ['achy'] },
  walk: { id: 'walk', name: 'Short walk', text: 'A five-minute walk?', action: { kind: 'timer', label: 'Start 5 min', minutes: 5 }, states: ['down', 'lowEnergy', 'tense'], hours: [7, 21] },
  water: { id: 'water', name: 'Water', text: 'A glass of water first?', action: { kind: 'done', label: 'Done' }, states: ['lowEnergy', 'foggy', 'warm'] },
  note: { id: 'note', name: 'Writing it out', text: 'Three lines to get it out of your head?', action: { kind: 'note', label: 'Write 3 lines' }, states: ['tense', 'down'] },
  windDown: { id: 'windDown', name: 'Wind-down', text: 'Wind down at 22:30 tonight?', action: { kind: 'reminder', label: 'Remind me', atHour: 22.5 }, states: ['lowEnergy', 'foggy', 'restless', 'tense'], hours: [16, 23] },
  earlyNight: { id: 'earlyNight', name: 'Early night', text: 'An early night, by 22:00?', action: { kind: 'reminder', label: 'Remind me', atHour: 22 }, states: ['lowEnergy', 'foggy', 'down'], hours: [16, 22] },
  closeApp: { id: 'closeApp', name: 'Closing the app', text: 'Close this for now?', action: { kind: 'closeApp', label: 'Close app' }, states: ALL, needsSession: true },
  cooling: { id: 'cooling', name: 'Cool water', text: 'Cool water on your wrists for a minute?', action: { kind: 'timer', label: 'Start 1 min', minutes: 1 }, states: ['warm'] },
  layers: { id: 'layers', name: 'Lighter layer', text: 'A lighter layer?', action: { kind: 'done', label: 'Done' }, states: ['warm'] },
  coolRoom: { id: 'coolRoom', name: 'Cool bedroom', text: 'Cool the bedroom from 21:00?', action: { kind: 'reminder', label: 'Remind me', atHour: 21 }, states: ['warm', 'restless'], hours: [12, 21] },
};

export interface RankOptions { hour: number; inSession: boolean }

/** How well a tip has worked for her so far. Unknown tips start in the middle. */
export function tipScore(ctx: PersonalContext, id: string): number {
  const s = ctx.tipStats[id];
  if (!s || !s.shown) return 0.5;
  return (s.helped + 0.5 * s.started + 1) / (s.shown + 2) - 0.25 * s.notForMe;
}

/**
 * Personal context ranks which tips she sees. Up to three, shown one at a time.
 * A tip she turned down twice, or vetoed in the weekly plan, is not offered again.
 */
export function rankTips(state: StateId, preferred: string[], ctx: PersonalContext, o: RankOptions): string[] {
  if (state === 'fine') return [];
  const pool: string[] = [];
  for (const id of [...preferred, ...Object.values(TIPS).filter((t) => t.states.includes(state)).map((t) => t.id)]) {
    if (!pool.includes(id)) pool.push(id);
  }
  const usable = pool.filter((id) => {
    const t = TIPS[id];
    if (!t) return false;
    if (t.hours && (o.hour < t.hours[0] || o.hour >= t.hours[1])) return false;
    if (t.needsSession && !o.inSession) return false;
    if ((ctx.tipStats[id]?.notForMe ?? 0) >= 2) return false;
    if (ctx.vetoed.includes(id)) return false;
    return true;
  });
  const score = (id: string) => {
    const p = preferred.indexOf(id);
    return tipScore(ctx, id) + (p >= 0 ? 0.1 - 0.02 * p : 0);
  };
  return usable
    .map((id, i) => ({ id, i, s: score(id) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 3)
    .map((x) => x.id);
}

export const allTipCopy = (): string[] => Object.values(TIPS).flatMap((t) => [t.name, t.text, t.action.label]);
