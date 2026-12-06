// Her responses read back: the grouping, checked against two months of simulated history and a few hand-made lines.

import { describe, expect, it } from 'vitest';
import { HOUR, MIN, at, startOfDay } from './clock';
import { writeWords } from './engine';
import { simulate } from './longitudinal';
import { exchanges, herLines, record, type Entry } from './responses';
import type { ChatLine } from './types';

const twoMonths = simulate(60);
const thread = twoMonths.ctx.thread;
const flat = (entries: Entry[]) => entries.flatMap((e) => e.lines);
const her = (t: number, kind: ChatLine['kind'], text: string): ChatLine => ({ t, from: 'her', kind, text });
const tend = (t: number, kind: ChatLine['kind'], text: string): ChatLine => ({ t, from: 'tend', kind, text });

describe('exchanges', () => {
  it('keep every line once, in order', () => {
    expect(thread.length).toBeGreaterThan(40);
    expect(exchanges(thread).flat()).toEqual(thread);
  });

  it('keep every question and every tip with her answer, and leave what she said on her own alone', () => {
    const all = exchanges(thread);
    for (const x of all) {
      if (x[0].from === 'tend') {
        expect(['ask', 'tip']).toContain(x[0].kind);
        expect(x).toHaveLength(2);
        expect(x[1]).toMatchObject({ from: 'her', kind: 'answer' });
      } else {
        expect(x).toHaveLength(1);
        expect(['mood', 'words']).toContain(x[0].kind);
      }
    }
    expect(all.filter((x) => x.length === 2)).toHaveLength(thread.filter((l) => l.from === 'tend').length);
  });

  it('let a line stand alone when its other half is missing', () => {
    // New lines are trimmed in pairs, but an older save can still open on an answer whose question is gone.
    const cut = thread.slice(1);
    expect(cut[0].kind).toBe('answer');
    expect(exchanges(cut)[0]).toEqual([cut[0]]);
    expect(exchanges(cut).flat()).toEqual(cut);
    // A question followed by something that is not an answer is not paired with it.
    const odd = [tend(at(1, 9), 'ask', "How's your focus?"), her(at(1, 9), 'mood', 'Tense'), her(at(1, 9), 'answer', 'Sharp')];
    expect(exchanges(odd)).toEqual([[odd[0]], [odd[1]], [odd[2]]]);
  });
});

describe('the record', () => {
  it('is the whole thread, oldest first, under the time of the first line of each entry', () => {
    const entries = record(thread);
    expect(flat(entries)).toEqual(thread);
    for (const e of entries) expect(e.t).toBe(e.lines[0].t);
    for (let i = 1; i < entries.length; i++) expect(entries[i].t).toBeGreaterThan(entries[i - 1].t);
  });

  it('starts a new entry with a new day or after an hour, and never between a question and its answer', () => {
    const entries = record(thread);
    expect(entries.length).toBeGreaterThan(20);
    for (const [i, e] of entries.entries()) {
      // Every answer in the simulated history has its question, so no entry can open on an answer.
      expect(e.lines[0].kind).not.toBe('answer');
      expect(e.lines.at(-1)!.from).toBe('her');
      for (let j = 1; j < e.lines.length; j++) {
        expect(startOfDay(e.lines[j].t)).toBe(startOfDay(e.t));
        expect(e.lines[j].t - e.lines[j - 1].t).toBeLessThan(HOUR);
      }
      if (i === 0) continue;
      const before = entries[i - 1].lines.at(-1)!.t;
      expect(startOfDay(e.t) !== startOfDay(before) || e.t - before >= HOUR).toBe(true);
    }
  });

  it('measures the hour from the line before, and midnight always starts a new entry', () => {
    const lines = [
      her(at(3, 9, 0), 'mood', 'Tense'),
      tend(at(3, 9, 59), 'ask', "How's your focus?"), her(at(3, 9, 59), 'answer', 'Sharp'),
      her(at(3, 10, 59), 'mood', 'Good'),
      her(at(3, 23, 50), 'words', 'Long day.'),
      her(at(4, 0, 10), 'mood', 'Sad'),
    ];
    const entries = record(lines);
    expect(entries.map((e) => e.t)).toEqual([at(3, 9, 0), at(3, 10, 59), at(3, 23, 50), at(4, 0, 10)]);
    expect(entries.map((e) => e.lines.length)).toEqual([3, 1, 1, 1]);
    expect(at(4, 0, 10) - at(3, 23, 50)).toBe(20 * MIN);
  });

  it('"Moods" keeps only the lines that carry a mood, each with the question it answered', () => {
    const lines = flat(record(thread, 'moods'));
    const moods = thread.filter((l) => l.mood);
    expect(moods.length).toBeGreaterThan(5);
    expect(lines.filter((l) => l.from === 'her')).toEqual(moods);
    expect(lines.filter((l) => l.from === 'tend')).toHaveLength(moods.filter((l) => l.kind === 'answer').length);
    for (const [i, l] of lines.entries()) {
      if (l.from === 'tend') expect(lines[i + 1]).toMatchObject({ from: 'her', kind: 'answer', t: l.t });
      else expect(l.mood).toBeDefined();
    }
    // What is left is still in the order it happened.
    const kept = thread.filter((l) => lines.includes(l));
    expect(lines).toEqual(kept);
    // A tip she took after saying how she was is not a mood, so it stays out.
    expect(lines.some((l) => l.kind === 'tip')).toBe(false);
  });

  it('"Notes" keeps only what she wrote, word for word', () => {
    expect(record(thread, 'notes')).toEqual([]);
    const w = structuredClone(twoMonths);
    writeWords(w, 'Long day.\nSlept badly.');
    w.now += 3 * HOUR;
    writeWords(w, 'Better now.');
    const notes = record(w.ctx.thread, 'notes');
    expect(flat(notes)).toMatchObject([
      { from: 'her', kind: 'words', text: 'Long day.\nSlept badly.' },
      { from: 'her', kind: 'words', text: 'Better now.' },
    ]);
    expect(notes).toHaveLength(2);
    // Her words are part of everything, and no part of the moods.
    expect(flat(record(w.ctx.thread))).toEqual(w.ctx.thread);
    expect(flat(record(w.ctx.thread, 'moods'))).toEqual(flat(record(thread, 'moods')));
  });

  it('is empty when there is nothing yet', () => {
    expect(record([])).toEqual([]);
    expect(record([], 'moods')).toEqual([]);
    expect(record([tend(at(0, 9), 'ask', "How's your energy?"), her(at(0, 9), 'answer', 'OK')], 'moods')).toEqual([]);
  });
});

describe('her lines', () => {
  it('counts what she said, not what she was asked', () => {
    expect(herLines(thread)).toBe(thread.length - thread.filter((l) => l.from === 'tend').length);
    expect(herLines(thread)).toBe(exchanges(thread).length);
    expect(herLines([])).toBe(0);
  });
});
