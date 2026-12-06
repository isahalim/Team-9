// Her responses, arranged for reading back: each question beside its answer, under the time it happened.
// Nothing is stored here. It only orders the lines personal context already keeps, for the Responses sheet in Profile.

import { HOUR, startOfDay } from './clock';
import type { ChatLine } from './types';

/** All of it, only what carries a mood, or only what she wrote. */
export type Filter = 'all' | 'moods' | 'notes';

/** The lines under one time stamp: the same day, less than an hour apart. A question is never parted from its answer. */
export interface Entry { t: number; lines: ChatLine[] }

const KEEP: Record<Filter, (l: ChatLine) => boolean> = {
  all: () => true,
  moods: (l) => l.mood !== undefined,
  notes: (l) => l.kind === 'words',
};

/** A question or a tip from Tend with her answer to it, or one line she said on her own. */
export function exchanges(lines: ChatLine[]): ChatLine[][] {
  const out: ChatLine[][] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i], next = lines[i + 1];
    const answered = line.from === 'tend' && next?.from === 'her' && next.kind === 'answer';
    out.push(answered ? [line, next] : [line]);
    i += answered ? 2 : 1;
  }
  return out;
}

/** The record, oldest first. A filter keeps an exchange whole, so a mood she answered with comes with its question. */
export function record(lines: ChatLine[], filter: Filter = 'all'): Entry[] {
  const out: Entry[] = [];
  let last: number | null = null;
  for (const x of exchanges(lines)) {
    if (!x.some(KEEP[filter])) continue;
    const t = x[0].t;
    if (last === null || startOfDay(t) !== startOfDay(last) || t - last >= HOUR) out.push({ t, lines: [] });
    out[out.length - 1].lines.push(...x);
    last = x[x.length - 1].t;
  }
  return out;
}

/** How many of the lines are hers. */
export const herLines = (lines: ChatLine[]) => lines.filter((l) => l.from === 'her').length;
