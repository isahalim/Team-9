// The series behind the Patterns charts, checked against the simulated history and two hand-made worlds.

import { describe, expect, it } from 'vitest';
import { dayOf } from './clock';
import { cycleDayOn, cycleLength } from './cycle';
import { simulate } from './longitudinal';
import { cycleClusters, cycleMap, cycleStats, lanes, nightly, tipBars } from './patterns';
import { SCENARIOS } from './scenarios';
import { completeSetup, freshWorld } from './world';

const twoMonths = simulate(60);
const day = dayOf(twoMonths.now, twoMonths.ctx.installedAt);

describe('nightly bars', () => {
  it('a week is seven nights ending today, labelled by weekday', () => {
    const s = nightly(twoMonths, 'sleepHours');
    expect(s.nights).toHaveLength(7);
    expect(s.nights.at(-1)).toMatchObject({ day, today: true });
    expect(s.nights.filter((n) => n.today)).toHaveLength(1);
    for (const n of s.nights) expect(n.label).toMatch(/^[SMTWF]$/);
  });

  it('the average is the plain mean of what was measured, and "before" is the stretch of the same length before it', () => {
    const s = nightly(twoMonths, 'lateScrollMin');
    const measured = s.nights.filter((n) => n.value !== null).map((n) => n.value!);
    expect(s.mean).toBeCloseTo(measured.reduce((a, b) => a + b, 0) / measured.length, 6);
    const rows = twoMonths.ctx.daily.filter((d) => d.day > day - 14 && d.day <= day - 7 && d.lateScrollMin !== null);
    expect(s.before).toBeCloseTo(rows.reduce((a, d) => a + d.lateScrollMin!, 0) / rows.length, 6);
  });

  it('a month is 28 nights, labelled only on Mondays', () => {
    const s = nightly(twoMonths, 'sleepHours', 28);
    expect(s.nights).toHaveLength(28);
    expect(s.nights.filter((n) => n.label !== '')).toHaveLength(4);
  });

  it('nights before she installed it are empty, not zero, and do not count', () => {
    const early = simulate(3);
    const s = nightly(early, 'sleepHours');
    expect(s.nights.filter((n) => n.day < 0).every((n) => n.value === null)).toBe(true);
    expect(s.mean).not.toBeNull();
    expect(s.before).toBeNull();
  });
});

describe('cycle map', () => {
  const map = cycleMap(twoMonths);

  it('has one column per cycle day, today marked, most frequent state first', () => {
    expect(map.length).toBe(cycleLength(twoMonths.ctx.day1s));
    expect(map.today).toBe(cycleDayOn(day, twoMonths.ctx.day1s));
    expect(map.rows.length).toBeGreaterThan(0);
    expect(map.rows.length).toBeLessThanOrEqual(5);
    for (const r of map.rows) expect(r.cells).toHaveLength(map.length);
    for (let i = 1; i < map.rows.length; i++) expect(map.rows[i].total).toBeLessThanOrEqual(map.rows[i - 1].total);
  });

  it('a cell counts cycles, never more than there are on record', () => {
    for (const r of map.rows) for (const n of r.cells) expect(n).toBeLessThanOrEqual(twoMonths.ctx.day1s.length);
    // Every confirmed state with a cycle day is somewhere on the map.
    const top = map.rows[0];
    const days = new Set(twoMonths.ctx.stateDays.filter((s) => s.state === top.state && s.cycleDay !== null).map((s) => Math.min(map.length, s.cycleDay!)));
    expect(top.cells.filter((n) => n > 0)).toHaveLength(days.size);
  });

  it('says the one thing worth saying: the state that repeats at the same point', () => {
    const repeat = cycleClusters(twoMonths.ctx).find((c) => c.cycles >= 2);
    expect(repeat).toBeDefined();
    expect(map.finding).toEqual(repeat);
  });

  it('is empty, with nothing to say, before anything is confirmed', () => {
    const w = completeSetup(freshWorld(), { imported: [-50, -21] });
    const empty = cycleMap(w);
    expect(empty.rows).toEqual([]);
    expect(empty.finding).toBeNull();
    expect(empty.today).toBe(22);
  });
});

describe('symptom-led lanes', () => {
  it('lays the states over the last 14 days instead of a cycle', () => {
    const peri = SCENARIOS.find((s) => s.id === 'peri')!.build().world;
    const l = lanes(peri);
    expect(l.days).toHaveLength(14);
    expect(l.days.at(-1)!.today).toBe(true);
    const warm = l.rows.find((r) => r.state === 'warm');
    expect(warm).toBeDefined();
    expect(warm!.cells).toHaveLength(14);
    for (const n of warm!.cells) expect([0, 1]).toContain(n);
    expect(warm!.total).toBe(warm!.cells.filter(Boolean).length);
  });
});

describe('what helps', () => {
  it('lists the tips she has taken, best first, and never claims more than she started', () => {
    const bars = tipBars(simulate(180).ctx);
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.length).toBeLessThanOrEqual(4);
    for (const b of bars) { expect(b.started).toBeGreaterThanOrEqual(1); expect(b.helped).toBeLessThanOrEqual(b.started); expect(b.name).toBeTruthy(); }
    for (let i = 1; i < bars.length; i++) expect(bars[i].helped).toBeLessThanOrEqual(bars[i - 1].helped);
  });

  it('leaves out a tip she turned down twice', () => {
    const w = simulate(60);
    const first = tipBars(w.ctx)[0];
    w.ctx.tipStats[first.id].notForMe = 2;
    expect(tipBars(w.ctx).map((b) => b.id)).not.toContain(first.id);
  });
});

describe('cycle stats', () => {
  it('counts down to the next predicted start and names the phase', () => {
    const cs = cycleStats(twoMonths);
    expect(cs.cycleDay).toBe(cycleDayOn(day, twoMonths.ctx.day1s));
    expect(cs.nextIn).toBe(cs.length - cs.cycleDay! + 1);
    expect(cs.phase).toBeTruthy();
    expect(cs.starts).toBe(twoMonths.ctx.day1s.length);
  });

  it('does not call a cycle regular until there are enough of them', () => {
    const w = completeSetup(freshWorld(), { imported: [-50, -21] });
    expect(cycleStats(w).regular).toBeNull();
    expect(cycleStats(simulate(180)).regular).toBe(true);
  });

  it('with hormonal contraception: no prediction and no phase', () => {
    const w = simulate(60);
    w.profile.contraception = 'hormonal';
    expect(cycleStats(w)).toMatchObject({ nextIn: null, phase: null });
  });
});
