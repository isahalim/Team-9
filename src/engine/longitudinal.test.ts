import { describe, expect, it } from 'vitest';
import { dayOf } from './clock';
import { evaluate } from './engine';
import { STOPS, simulate, simulateQuiet, stageSummary } from './longitudinal';
import { weekly } from './patterns';
import { THREAD_MAX, kindCount, quietDays } from './personalContext';
import { TIPS } from './tips';
import { allowNudge, slowedKinds } from './rules';
import type { World } from './types';
import { scrollSession } from './world';

const worlds = new Map<number, World>();
const at = (day: number) => { if (!worlds.has(day)) worlds.set(day, simulate(day)); return worlds.get(day)!; };
const shownBetween = (w: World, from: number, to: number) => w.ctx.daily.filter((d) => d.day >= from && d.day <= to).reduce((a, d) => a + d.shown, 0);
const perWeek = (w: World, from: number, to: number) => (shownBetween(w, from, to) / (to - from + 1)) * 7;

describe('longitudinal usage, simulated with the real engine', () => {
  it('prints the timeline', () => {
    for (const stop of STOPS) {
      const w = at(stop.day);
      const s = stageSummary(w);
      console.log(`\n== ${stop.label} (${stop.after}) ==\nKNOWS  ${s.knows.join(' | ')}\nDOES   ${s.does.join(' | ')}\nSEES   ${s.sees.join(' | ')}\nGUARD  ${s.guard.join(' | ')}\nKPI    ${s.kpi.join(' | ')}\nWEEKS  ${s.weeks.map((x) => `${x.engaged}/${x.shown}`).join(' ')}`);
    }
  });

  it('is the same history every time, and each stop continues the one before', () => {
    const a = simulate(14), b = simulate(14);
    expect(a.ctx.kpi).toEqual(b.ctx.kpi);
    const week1 = at(7).ctx.daily.filter((d) => d.day < 7);
    expect(at(14).ctx.daily.filter((d) => d.day < 7)).toEqual(week1);
  });

  it('Day 1: check-ins only, never a stated guess', () => {
    const w = at(1);
    expect(w.ctx.kpi.shown).toBeGreaterThanOrEqual(1);
    expect(kindCount(w.ctx, 'confirm', 0, 0)).toBe(0);
    expect(kindCount(w.ctx, 'lookahead', 0, 0)).toBe(0);
    expect(kindCount(w.ctx, 'checkin', 0, 0)).toBeGreaterThanOrEqual(1);
  });

  it('never exceeds two nudges a day, and one a day once she is past the first month', () => {
    const w = at(180);
    for (const d of w.ctx.daily) expect(d.shown, `day ${d.day}`).toBeLessThanOrEqual(d.day >= 30 ? 1 : 2);
  });

  it('Week 1: the first weekly patterns are ready', () => {
    expect(at(7).ctx.weekly.readyDay).toBe(6);
  });

  it('states its guess more often as it learns her', () => {
    const w = at(60);
    const share = (from: number, to: number) => {
      const c = kindCount(w.ctx, 'confirm', from, to), q = kindCount(w.ctx, 'checkin', from, to);
      return c / Math.max(1, c + q);
    };
    // Nothing stated in the first two days; over the long run it states its guess at least as often as it asks.
    expect(share(0, 1)).toBe(0);
    const long = at(180);
    const c = kindCount(long.ctx, 'confirm', 30, 179), q = kindCount(long.ctx, 'checkin', 30, 179);
    expect(c).toBeGreaterThanOrEqual(q);
    const k = long.ctx.kpi;
    expect(k.rightGuesses / (k.rightGuesses + k.wrongGuesses)).toBeGreaterThan(0.7);
  });

  it('Month 1 and 2: Day 1 was asked and confirmed each cycle', () => {
    const truth = [8, 37, 66, 94, 124, 153];
    expect(at(30).ctx.day1s.filter((d) => d >= 0)).toHaveLength(1);
    expect(at(60).ctx.day1s.filter((d) => d >= 0)).toHaveLength(2);
    const recorded = at(180).ctx.day1s.filter((d) => d >= 0);
    expect(recorded).toHaveLength(6);
    // An answer can come a day late; the recorded start must still be within a day of the real one.
    recorded.forEach((d, i) => expect(Math.abs(d - truth[i]), `cycle ${i + 1}`).toBeLessThanOrEqual(1));
  });

  it('gives a heads-up only once a cycle has repeated', () => {
    // The same point of the cycle first comes round again four weeks in.
    expect(kindCount(at(30).ctx, 'lookahead', 0, 26)).toBe(0);
    expect(kindCount(at(180).ctx, 'lookahead', 0, 179)).toBeGreaterThan(0);
  });

  it('asks less and less: first week, second month, sixth month', () => {
    const w = at(180);
    const first = perWeek(w, 0, 6), second = perWeek(w, 30, 59), sixth = perWeek(w, 150, 179);
    expect(first).toBeGreaterThan(second);
    expect(second).toBeGreaterThan(sixth);
    expect(second).toBeLessThanOrEqual(5);
    expect(sixth).toBeLessThanOrEqual(3);
    expect(sixth).toBeGreaterThan(0);
  });

  it('her responses fill from the first answer, stay in order, and are kept for months', () => {
    expect(at(1).ctx.thread.length).toBeGreaterThanOrEqual(2);
    for (const stop of STOPS) {
      const lines = at(stop.day).ctx.thread;
      expect(lines.length, stop.label).toBeLessThanOrEqual(THREAD_MAX);
      for (let i = 1; i < lines.length; i++) expect(lines[i].t, stop.label).toBeGreaterThanOrEqual(lines[i - 1].t);
      // Nothing in it that she did not see or say: every question is followed by her answer.
      lines.forEach((l, i) => { if (l.from === 'tend' && i + 1 < lines.length) expect(lines[i + 1].from, `${stop.label}: ${l.text}`).toBe('her'); });
    }
    // Two months in, nothing has been dropped yet: the first answer is still there.
    expect(at(60).ctx.thread[0].t).toBe(at(1).ctx.thread[0].t);
  });

  it('late scrolling comes down once she starts taking wind-downs', () => {
    const w = at(180);
    const late = (from: number, to: number) => {
      const rows = w.ctx.daily.filter((d) => d.day >= from && d.day <= to && d.lateScrollMin !== null);
      return rows.reduce((a, d) => a + d.lateScrollMin!, 0) / rows.length;
    };
    expect(late(120, 179)).toBeLessThan(late(0, 29));
  });

  it('the weekly insight and the plan speak about the same tip', () => {
    for (const stop of STOPS) {
      const wk = weekly(at(stop.day));
      const insight = wk.insights.find((i) => i.id === 'tip');
      const plan = wk.plan.find((p) => p.id === 'tip');
      if (!insight) continue;
      const text = /"([^"]+)"/.exec(insight.title)![1];
      const tip = Object.values(TIPS).find((t) => t.text === text)!;
      expect(plan?.text, stop.label).toContain(tip.name);
      expect(plan?.veto, stop.label).not.toBeNull();
    }
    // Six months in there is a tip that has earned its place, and the plan says so.
    expect(weekly(at(180)).plan.find((p) => p.id === 'tip')?.text).toMatch(/^Keep offering /);
    // On day 1 nothing is proven yet, so it only offers again what she took once.
    expect(weekly(at(1)).plan.find((p) => p.id === 'tip')?.text).toMatch(/^Offer .+ again$/);
  });

  it('Day 1 questions are never among the kinds that get rarer', () => {
    const w = simulateQuiet(30);
    expect(w.ctx.nudgeStats.day1.factor).toBeLessThan(1);
    expect(slowedKinds(w.ctx)).not.toContain('Day 1 questions');
    expect(slowedKinds(w.ctx).length).toBeGreaterThan(0);
  });

  it('when she goes quiet it never asks more, then stops', () => {
    const before = at(30);
    const w = simulateQuiet(30);
    const day = dayOf(w.now, w.ctx.installedAt);
    expect(quietDays(w.ctx, w.now)).toBeGreaterThanOrEqual(14);
    expect(w.ctx.kpi.engaged).toBe(before.ctx.kpi.engaged);
    // Frequency never rises: each quiet week has no more nudges than the one before, and the last has almost none.
    const first = shownBetween(w, 30, 36), second = shownBetween(w, 37, 43), last = shownBetween(w, day - 7, day - 1);
    expect(first).toBeLessThanOrEqual(5);
    expect(second).toBeLessThanOrEqual(first);
    expect(last).toBeLessThanOrEqual(Math.max(1, second));
    expect(last).toBeLessThanOrEqual(3);
    w.session = scrollSession('clips', w.now, 8);
    expect(evaluate(w).show).toBe(false);
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', w.session.id).rule).toBe('quiet');
    // Nothing is written into the log while she is away.
    expect(w.ctx.thread).toEqual(before.ctx.thread);
    expect(day).toBeGreaterThanOrEqual(44);
    expect(day).toBeLessThanOrEqual(54);
  });
});
