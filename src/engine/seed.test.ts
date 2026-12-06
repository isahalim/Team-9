import { it } from 'vitest';
import { simulate } from './longitudinal';
import { kindCount } from './personalContext';

// Casting: which seeded "her" gives the most representative six months?
// Not part of the suite. Change `it.skip` to `it` and run with --silent=false to re-cast after changing the engine.
it.skip('cast', () => {
  const rows: string[] = [];
  for (let seed = 1; seed <= 150; seed++) {
    const d1 = simulate(1, { seed }), d3 = simulate(3, { seed }), w1 = simulate(7, { seed }), w2 = simulate(14, { seed }), m2 = simulate(60, { seed }), m6 = simulate(180, { seed });
    const k = (w: typeof d1) => w.ctx.kpi;
    const share = (w: typeof d1, a: number, b: number) => { const c = kindCount(w.ctx, 'confirm', a, b), q = kindCount(w.ctx, 'checkin', a, b); return c / Math.max(1, c + q); };
    const wk = (w: typeof d1, a: number, b: number) => (w.ctx.daily.filter((d) => d.day >= a && d.day <= b).reduce((x, d) => x + d.shown, 0) / (b - a + 1)) * 7;
    const late = (w: typeof d1, a: number, b: number) => { const r = w.ctx.daily.filter((d) => d.day >= a && d.day <= b && d.lateScrollMin !== null); return r.reduce((x, d) => x + d.lateScrollMin!, 0) / Math.max(1, r.length); };
    const truth = [8, 37, 66, 94, 124, 153];
    const rec = m6.ctx.day1s.filter((d) => d >= 0);
    const checks = [
      k(d1).tipsStarted >= 1,
      k(d3).ignored >= 1 && d3.ctx.stateDays.filter((s) => s.state !== 'fine').length >= 2,
      kindCount(w1.ctx, 'confirm', 0, 6) >= 1 && kindCount(w1.ctx, 'wayout', 0, 6) >= 1 && k(w1).weeklyOpens >= 1,
      share(w2, 7, 13) >= 0.5 && k(w2).wrongGuesses >= 1,
      m2.ctx.day1s.includes(8) && m2.ctx.day1s.includes(37),
      kindCount(m2.ctx, 'lookahead', 30, 59) >= 1,
      rec.length === 6 && rec.every((d, i) => Math.abs(d - truth[i]) <= 1),
      k(m6).rightGuesses / Math.max(1, k(m6).rightGuesses + k(m6).wrongGuesses) >= 0.65,
      wk(m6, 0, 6) > wk(m6, 30, 59) && wk(m6, 30, 59) > wk(m6, 150, 179) && wk(m6, 150, 179) > 0.9,
      late(m6, 120, 179) < late(m6, 0, 29) - 3,
      share(m6, 30, 179) > 0.5,
      Object.values(m6.ctx.nudgeStats).some((s) => s.ignored >= 2),
    ];
    rows.push(`${String(seed).padStart(3)} ${checks.map((c) => (c ? '1' : '.')).join('')} ${checks.filter(Boolean).length}  right ${k(m6).rightGuesses}/${k(m6).rightGuesses + k(m6).wrongGuesses} shown ${k(m6).shown} share ${share(m6, 30, 179).toFixed(2)}`);
  }
  rows.sort((a, b) => Number(b.split(' ').filter(Boolean)[2]) - Number(a.split(' ').filter(Boolean)[2]));
  console.log(rows.slice(0, 25).join('\n'));
});
