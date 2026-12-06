import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TipArt, openness, tipArtFor, trail, wavePath, type TipArtProps } from './TipArt';

const draw = (props: TipArtProps) => renderToStaticMarkup(createElement(TipArt, props));

/** The turning points of a wave path: where it starts, then where each half-wave ends. */
function turns(d: string): [number, number][] {
  const n = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const points: [number, number][] = [[n[0], n[1]]];
  for (let i = 6; i < n.length; i += 4) points.push([n[i], n[i + 1]]);
  return points;
}

describe('which picture a tip gets', () => {
  it('gives the walk footprints, daylight a sunflower, and everything else the wave', () => {
    expect(tipArtFor('walk')).toBe('steps');
    expect(tipArtFor('daylight')).toBe('sun');
    for (const id of ['breathing', 'stretch', 'warmth', 'cooling', 'something new']) expect(tipArtFor(id)).toBe('wave');
  });
});

describe('the wave', () => {
  it('starts on a crest and reaches the far end', () => {
    const points = turns(wavePath(124, 13, -124, 604));
    expect(points[0]).toEqual([-124, -13]);
    expect(points[points.length - 1][0]).toBeGreaterThanOrEqual(604);
  });

  it('turns every half wavelength, crest then trough, about the middle it is given', () => {
    const points = turns(wavePath(100, 10, 0, 400, 40));
    expect(points.length).toBeGreaterThanOrEqual(9);
    points.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(i * 50);
      expect(y).toBe(i % 2 === 0 ? 30 : 50);
    });
  });

  it('lands on itself when slid one wavelength sideways, so the drift has no seam', () => {
    for (const length of [118, 124, 188, 252]) {
      const points = turns(wavePath(length, 9, -1.5 * length, 480 + length));
      const end = points[points.length - 1][0];
      const has = (x: number, y: number) => points.some(([px, py]) => Math.abs(px - x) < 0.02 && py === y);
      for (const [x, y] of points) if (x + length <= end) expect(has(x + length, y), `${length}: ${x}`).toBe(true);
    }
  });

  it('still spans the widest phone at both ends of its drift, whichever way each wave runs', () => {
    const svg = draw({ tipId: 'breathing', progress: 0.5 }) + draw({ tipId: 'breathing', progress: 0.5, size: 'compact' });
    // Full: two waves behind, then the front wave's water and its line. Compact: the line alone.
    const drifting = svg.split('class="tipart-drift"').slice(1);
    expect(drifting).toHaveLength(5);
    for (const piece of drifting) {
      const shift = Number(/--tipart-shift:(-?[\d.]+)px/.exec(piece)?.[1]);
      const points = turns((/ d="([^"]+)"/.exec(piece)?.[1] ?? '').split('V')[0]);
      // At rest, and slid by its one wavelength, the wave must cover 0 to 440: the widest iPhone.
      for (const slid of [0, shift]) {
        expect(points[0][0] + slid).toBeLessThanOrEqual(0);
        expect(points[points.length - 1][0] + slid).toBeGreaterThanOrEqual(440);
      }
    }
  });
});

describe('the trail of footprints', () => {
  it('alternates feet, left foot first', () => {
    for (const compact of [true, false]) {
      const prints = trail(compact ? 8 : 11, compact);
      expect(prints).toHaveLength(compact ? 8 : 11);
      prints.forEach((print, i) => expect(print.left).toBe(i % 2 === 0));
    }
  });

  it('runs left to right in even steps, with the same room at both ends', () => {
    for (const compact of [true, false]) {
      const prints = trail(compact ? 8 : 11, compact);
      const step = prints[1].at - prints[0].at;
      expect(prints[0].at).toBeGreaterThan(0);
      expect(prints[0].at + prints[prints.length - 1].at).toBeCloseTo(1);
      for (let i = 1; i < prints.length; i++) expect(prints[i].at - prints[i - 1].at).toBeCloseTo(step);
    }
  });

  it('keeps the left foot above the path and the right foot below, each toed outward', () => {
    for (const print of trail(8, true)) {
      expect(print.y).toBe(print.left ? 10 : 20);
      expect(print.turn).toBe(print.left ? 78 : 102);
    }
    const prints = trail(11, false);
    for (let i = 1; i < prints.length; i++) {
      const [left, right] = prints[i].left ? [prints[i], prints[i - 1]] : [prints[i - 1], prints[i]];
      expect(left.y).toBeLessThan(right.y);
      expect(left.turn).toBeLessThan(right.turn);
    }
  });

  it('stays inside the picture, and clear of the edges of a narrow panel', () => {
    // A footprint is 24 long in the full picture and 14 in the compact strip, lying nearly on its side.
    for (const print of trail(11, false)) {
      expect(print.y).toBeGreaterThan(13);
      expect(print.y).toBeLessThan(107);
      expect(print.at * 250).toBeGreaterThan(13);
      expect((1 - print.at) * 250).toBeGreaterThan(13);
    }
    for (const print of trail(8, true)) {
      expect(print.at * 250).toBeGreaterThan(8);
      expect((1 - print.at) * 250).toBeGreaterThan(8);
    }
  });

  it('bends in the full picture and runs straight in the compact strip', () => {
    const spread = (compact: boolean) => {
      const ys = trail(compact ? 8 : 11, compact).filter((print) => print.left).map((print) => print.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(spread(true)).toBe(0);
    expect(spread(false)).toBeGreaterThan(12);
  });
});

describe('the sunflower opening', () => {
  const steps = Array.from({ length: 101 }, (_, i) => i / 100);

  it('has no petals out at the start and all of them out at the end', () => {
    for (const count of [12, 32]) {
      for (let i = 0; i < count; i++) {
        expect(openness(0, i, count)).toBe(0);
        expect(openness(1, i, count)).toBe(1);
      }
    }
  });

  it('opens them in order and never closes one', () => {
    for (const count of [12, 32]) {
      for (const p of steps) {
        for (let i = 1; i < count; i++) expect(openness(p, i, count)).toBeLessThanOrEqual(openness(p, i - 1, count));
        if (p > 0) for (let i = 0; i < count; i++) expect(openness(p, i, count)).toBeGreaterThanOrEqual(openness(p - 0.01, i, count));
      }
    }
  });

  it('always has a petal on its way out while the timer runs, and never more than two', () => {
    for (const count of [12, 32]) {
      for (const p of steps.slice(1, -1)) {
        const moving = Array.from({ length: count }, (_, i) => openness(p, i, count)).filter((open) => open > 0 && open < 1);
        expect(moving.length, `${count} at ${p}`).toBeGreaterThanOrEqual(1);
        expect(moving.length).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('the picture as drawn', () => {
  it('says what it is and how far along', () => {
    const svg = draw({ tipId: 'breathing', progress: 0.4 });
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Slow breathing, 40% done"');
    expect(draw({ tipId: 'walk', progress: 0.25 })).toContain('aria-label="Walk, 25% done"');
    expect(draw({ tipId: 'daylight', progress: 1 })).toContain('aria-label="Daylight, 100% done"');
  });

  it('does not call a borrowed wave breathing', () => {
    expect(draw({ tipId: 'stretch', progress: 0.5 })).toContain('aria-label="Timer, 50% done"');
  });

  it('holds progress between nothing and all of it', () => {
    expect(draw({ tipId: 'walk', progress: 7 })).toContain('100% done');
    expect(draw({ tipId: 'walk', progress: -3 })).toContain('0% done');
    expect(draw({ tipId: 'walk', progress: Number.NaN })).toContain('0% done');
    for (const tipId of ['breathing', 'walk', 'daylight']) {
      for (const size of ['full', 'compact'] as const) expect(draw({ tipId, size, progress: Number.NaN })).not.toContain('NaN');
    }
  });

  it('is 120 tall in full, 30 tall in compact, and takes the caller’s classes', () => {
    expect(draw({ tipId: 'walk', progress: 0 })).toContain('h-[120px]');
    const strip = draw({ tipId: 'walk', progress: 0, size: 'compact', className: 'text-primary' });
    expect(strip).toContain('h-[30px]');
    expect(strip).toContain('text-primary');
  });

  it('fills in a footprint each time the timer reaches one', () => {
    // A footprint that is not down yet is drawn faint.
    const faint = (svg: string) => svg.split('opacity="0.2"').length - 1;
    for (const [size, count] of [['compact', 8], ['full', 11]] as const) {
      expect(faint(draw({ tipId: 'walk', size, progress: 0 }))).toBe(count);
      expect(faint(draw({ tipId: 'walk', size, progress: 0.5 }))).toBe(count - trail(count, size === 'compact').filter((print) => print.at <= 0.5).length);
      expect(faint(draw({ tipId: 'walk', size, progress: 1 }))).toBe(0);
    }
  });

  it('keeps its gradients and masks apart when it is on screen more than once', () => {
    for (const tipId of ['breathing', 'walk', 'daylight']) {
      const both = renderToStaticMarkup(createElement('div', null, createElement(TipArt, { tipId, progress: 0.3 }), createElement(TipArt, { tipId, progress: 0.8, size: 'compact' }), createElement(TipArt, { tipId, progress: 0.8 })));
      const ids = [...both.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size, tipId).toBe(ids.length);
      // Every reference points at something that was defined.
      for (const [, ref] of both.matchAll(/(?:url\(|href=")#([^)"]+)/g)) expect(ids, ref).toContain(ref);
    }
  });
});
