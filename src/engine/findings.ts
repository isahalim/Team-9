// Whiteboard box: Literature (~10 GB) -> monthly reasoning pass -> Findings pack (~10 MB, static).
// The real pack is built centrally from papers only and downloaded to the phone.
// THIS PACK IS A PLACEHOLDER: the entries are illustrative, not sourced and not clinically reviewed.

import type { Finding, Guess, Mode, PersonalContext, Profile, Tag } from './types';

export const FINDINGS_PACK = {
  version: '0.1-placeholder',
  month: 'December 2026',
  note: 'Illustrative entries. Not sourced, not clinically reviewed.',
};

export const FINDINGS: Finding[] = [
  { id: 'F01', when: ['shortSleep', 'lutealLate'], state: 'foggy', weight: 0.5, tips: ['daylight', 'water', 'earlyNight'], text: 'A short night late in the cycle tends to show up as fog.' },
  { id: 'F02', when: ['shortSleep'], state: 'lowEnergy', weight: 0.46, tips: ['daylight', 'walk', 'earlyNight'], text: 'A short night usually means lower energy the next day.' },
  { id: 'F03', when: ['lateScroll', 'shortSleep'], state: 'lowEnergy', weight: 0.5, tips: ['windDown', 'daylight', 'closeApp'], text: 'Late scrolling followed by short sleep drains the next day.' },
  { id: 'F04', when: ['lutealLate', 'heavyDay'], state: 'tense', weight: 0.5, tips: ['breathing', 'walk', 'note'], text: 'Packed days late in the cycle tend to feel tighter.' },
  { id: 'F05', when: ['menses'], state: 'achy', weight: 0.5, tips: ['warmth', 'stretch', 'breathing'], text: 'The first days of a cycle often come with aches.' },
  { id: 'F06', when: ['menses', 'shortSleep'], state: 'lowEnergy', weight: 0.5, tips: ['earlyNight', 'water', 'stretch'], text: 'Short sleep in the first days of a cycle lowers energy further.' },
  { id: 'F07', when: ['lowHrv', 'heavyDay'], state: 'tense', weight: 0.52, tips: ['breathing', 'walk', 'note'], text: 'Low HRV on a packed day points to strain.' },
  { id: 'F08', when: ['lowDaylight', 'lowMovement'], state: 'down', weight: 0.46, tips: ['daylight', 'walk', 'note'], text: 'Little daylight and little movement tend to flatten mood.' },
  { id: 'F09', when: ['lutealLate', 'lowMusic'], state: 'down', weight: 0.46, tips: ['walk', 'note', 'earlyNight'], text: 'Low-key listening late in the cycle often goes with lower mood.' },
  { id: 'F10', when: ['tempUp', 'lutealLate', 'evening'], state: 'restless', weight: 0.44, tips: ['coolRoom', 'windDown', 'breathing'], text: 'Higher temperature late in the cycle can make sleep lighter.' },
  { id: 'F11', when: ['warmContext'], mode: 'symptom', state: 'warm', weight: 0.5, tips: ['cooling', 'layers', 'breathing'], text: 'Warm surroundings make warm spells more likely.' },
  { id: 'F12', when: ['shortSleep', 'afternoon'], mode: 'symptom', state: 'warm', weight: 0.46, tips: ['cooling', 'breathing', 'coolRoom'], text: 'Warm spells tend to cluster in the afternoon after short nights.' },
  { id: 'F13', when: ['lateEats', 'shortSleep'], state: 'lowEnergy', weight: 0.48, tips: ['windDown', 'water', 'earlyNight'], text: 'Late food orders with short sleep go with slower days.' },
  { id: 'F14', when: ['heavyDay', 'lowDaylight'], state: 'foggy', weight: 0.48, tips: ['daylight', 'water', 'breathing'], text: 'A packed day indoors tends to cloud focus.' },
  { id: 'F15', when: ['lutealLate', 'lateScroll'], state: 'restless', weight: 0.44, tips: ['windDown', 'closeApp', 'coolRoom'], text: 'Late scrolling late in the cycle goes with restless nights.' },
];

const cycleIndexOf = (day: number, day1s: number[]) => day1s.filter((d) => d <= day).length;

/** At or above this the companion states its guess ("Feeling foggy?"). Below it, it asks. */
export const CONFIRM_AT = 0.6;
/** Below this a pattern has stopped meaning anything for her, so it is not worth a question. */
export const ASK_AT = 0.35;
/** How many of her own answers it takes to outweigh what the literature says. */
const PRIOR_WEIGHT = 4;

/** Findings whose tags are all present, most specific and heaviest first. */
export function matchFindings(tags: Tag[], mode: Mode): Finding[] {
  const score = (f: Finding) => f.weight + 0.03 * (f.when.length - 1);
  return FINDINGS.filter((f) => (!f.mode || f.mode === mode) && f.when.every((t) => tags.includes(t))).sort((a, b) => score(b) - score(a));
}

/**
 * How sure the phone is that this finding applies to her today.
 * It starts from the finding and moves towards her own record: how often this pattern really meant this state.
 */
function confidenceFor(f: Finding, ctx: PersonalContext, profile: Profile, day: number, cycleDay: number | null): { c: number; why: string[] } {
  const why: string[] = [`${f.id}: ${f.text}`];
  const base = f.weight + 0.03 * (f.when.length - 1);
  const g = ctx.guess[f.id];
  let c = base;
  if (g && g.yes + g.no > 0) {
    c = (base * PRIOR_WEIGHT + g.yes) / (PRIOR_WEIGHT + g.yes + g.no);
    why.push(g.no ? `For her this held ${g.yes} time${g.yes === 1 ? '' : 's'} and missed ${g.no} ("Not really" counts double)` : `For her this has held ${g.yes} time${g.yes === 1 ? '' : 's'}`);
  }

  if (cycleDay !== null) {
    const cycles = cyclesSeen(ctx, f.state, day, cycleDay);
    if (cycles) {
      c += Math.min(0.2, 0.1 * cycles);
      why.push(cycles === 1 ? 'Seen once at this point of an earlier cycle' : `Seen at this point of ${cycles} earlier cycles`);
    }
  }
  if (!profile.hasWearable || !profile.sources.health) {
    c -= 0.12;
    why.push('No wearable: less sure');
  }
  const known = ctx.stateDays.filter((s) => s.state !== 'fine').length;
  if (known < 2 && c > 0.55) {
    c = 0.55;
    why.push('Too little history to state a guess, so it asks');
  }
  c = Math.max(0.05, Math.min(0.95, c));
  return { c: Math.round(c * 100) / 100, why };
}

/**
 * Match pattern x findings x personal context -> likely state and confidence.
 * Every matching finding is weighed against her own record; the one that has held best for her wins.
 */
export function guessState(tags: Tag[], ctx: PersonalContext, profile: Profile, day: number, cycleDay: number | null): Guess {
  const matches = matchFindings(tags, profile.mode);
  if (!matches.length) return { state: 'fine', confidence: 0.7, why: ['No finding matches this pattern'], finding: null };
  let best: { f: Finding; c: number; why: string[] } | null = null;
  for (const f of matches) {
    const r = confidenceFor(f, ctx, profile, day, cycleDay);
    if (!best || r.c > best.c) best = { f, ...r };
  }
  if (best!.c < ASK_AT) {
    return { state: 'fine', confidence: Math.round((1 - best!.c) * 100) / 100, why: [`${best!.f.id} matched, but it has not held for her (${Math.round(best!.c * 100)}%): stays quiet`], finding: null };
  }
  return { state: best!.f.state, confidence: best!.c, why: best!.why, finding: best!.f };
}

/** How many earlier cycles showed a state within a day of this cycle day. Drives "seen once" and "twice now". */
export function cyclesSeen(ctx: PersonalContext, state: string, day: number, cycleDay: number | null): number {
  if (cycleDay === null) return 0;
  const thisCycle = cycleIndexOf(day, ctx.day1s);
  const near = ctx.stateDays.filter((s) => s.state === state && s.cycleDay !== null && Math.abs(s.cycleDay - cycleDay) <= 1);
  return new Set(near.map((s) => cycleIndexOf(s.day, ctx.day1s)).filter((n) => n !== thisCycle)).size;
}
