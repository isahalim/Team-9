// Every mood has a face, an accent the library knows, and its own sea in the stylesheet.
// If one of the three is missing, picking that mood would leave the app in the wrong colour.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOOD_CARDS, MOOD_LABEL } from './copy';
import type { StateId } from './engine/types';
import { MOOD, SEA, brightVars, lookOf } from './mood';

// Read from disk: the test runner replaces stylesheet imports with nothing.
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const states = Object.keys(MOOD) as StateId[];

/** `k-color-brand-blue` is made by the library from the token `--color-brand-blue`. */
const tokenOf = (theme: string) => {
  const name = theme.replace(/^k-color-/, '');
  const found = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css);
  return found ? found[1].toLowerCase() : null;
};

/** WCAG contrast between two colours: 4.5 to 1 is the floor for small text. */
const channel = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

describe('how a mood looks', () => {
  it('covers every state the engine can settle on, and every card she can tap', () => {
    expect(states.sort()).toEqual((Object.keys(MOOD_LABEL) as StateId[]).sort());
    for (const card of MOOD_CARDS) expect(MOOD[card.state]).toBeDefined();
  });

  it('gives each mood a face of its own', () => {
    const faces = states.map((s) => MOOD[s].emoji);
    expect(new Set(faces).size).toBe(faces.length);
  });

  it('gives each mood an accent of its own, declared once for the library and once for drawn marks', () => {
    const themes = states.map((s) => MOOD[s].theme);
    expect(new Set(themes).size).toBe(themes.length);
    for (const s of states) expect(tokenOf(MOOD[s].theme), s).toBe(MOOD[s].hex.toLowerCase());
    expect(tokenOf(SEA.theme)).toBe(SEA.hex.toLowerCase());
  });

  it('has a sea for each mood in the stylesheet, with all three stops', () => {
    for (const s of states) {
      const block = new RegExp(`\\.tend-sea\\[data-mood='${s}'\\]\\s*\\{([^}]*)\\}`).exec(css);
      expect(block, s).not.toBeNull();
      for (const stop of ['--sea-a', '--sea-b', '--sea-c']) expect(block![1], `${s} ${stop}`).toContain(`${stop}:`);
    }
  });

  it('makes every accent dark enough for the white label on a filled card or button', () => {
    for (const s of states) expect(contrast(MOOD[s].hex, '#ffffff'), s).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SEA.hex, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('fills the yellows brightly, under a label dark enough to read', () => {
    // A yellow dark enough for white is brown. Those two fill with a bright step, and the label turns dark.
    expect(states.filter((s) => MOOD[s].bright).sort()).toEqual(['fine', 'warm']);
    for (const s of states) {
      const { bright } = MOOD[s];
      if (!bright) continue;
      expect(contrast(bright.ink, bright.fill), s).toBeGreaterThanOrEqual(7);
      // Brighter than the accent it stands in for: that is the point of it.
      expect(contrast(bright.fill, '#ffffff'), s).toBeLessThan(contrast(MOOD[s].hex, '#ffffff'));
    }
    expect(brightVars(MOOD.fine)).toEqual({ '--mood-fill': MOOD.fine.bright!.fill, '--mood-ink': MOOD.fine.bright!.ink });
    expect(brightVars(MOOD.down)).toBeUndefined();
    expect(brightVars(SEA)).toBeUndefined();
  });

  it('is the open sea when she has said nothing today', () => {
    expect(lookOf(null)).toBe(SEA);
    expect(lookOf('down')).toBe(MOOD.down);
    expect(MOOD.down.theme).toBe('k-color-brand-blue');
  });
});
