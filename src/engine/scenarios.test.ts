import { describe, expect, it } from 'vitest';
import { findBanned } from '../copy';
import { evaluate } from './engine';
import { heavyStretch, recordIgnored } from './personalContext';
import { SCENARIOS, type Built } from './scenarios';
import { moodToday } from './status';
import { MIN } from './clock';
import type { Evaluation } from './types';

const build = (id: string): Built => SCENARIOS.find((s) => s.id === id)!.build();

/** One more flick, a moment later: what "Scroll for her" does. */
function flick(b: Built): Evaluation {
  const w = b.world;
  w.now += MIN / 2;
  if (w.session) { w.session.scrolls++; w.session.lastScrollAt = w.now; }
  return evaluate(w);
}

describe('Director scenarios', () => {
  it('every scenario builds, and nothing it would show on a glanceable surface is a banned word', () => {
    for (const s of SCENARIOS) {
      const b = s.build();
      const ev = evaluate(b.world);
      for (const text of [ev.nudge?.text, ev.nudge?.note, b.world.ctx.pending?.text, ...(ev.nudge?.replies.map((r) => r.label) ?? [])]) {
        if (text) expect(findBanned(text), `${s.id}: ${text}`).toBeNull();
      }
    }
  });

  it('setup: nothing runs before setup is finished', () => {
    const b = build('setup');
    expect(b.world.profile.setupDone).toBe(false);
    expect(evaluate(b.world).hold).toBe('Setup is not finished');
  });

  it('slump: one more flick and the island states its guess', () => {
    const b = build('slump');
    expect(evaluate(b.world).show).toBe(false);
    const ev = flick(b);
    console.log('slump', ev.patternSummary, '|', ev.guess.state, ev.guess.confidence, '|', ev.nudge?.text, '|', ev.nudgeWhy, '|', ev.rule.reason, '|', ev.tips.join(','));
    expect(ev.show).toBe(true);
    expect(ev.nudge?.kind).toBe('confirm');
    expect(ev.nudge?.text).toBe('Feeling foggy?');
    expect(ev.tips.length).toBeGreaterThan(0);
  });

  it('search: the nudge is held while the search field is active', () => {
    const b = build('search');
    const ev = flick(b);
    console.log('search', ev.hold);
    expect(ev.nudge).not.toBeNull();
    expect(ev.show).toBe(false);
    expect(ev.hold).toContain('Search field active in Shop');
  });

  it('ignore: this ignore is the second in a row, so the kind is halved', () => {
    const b = build('ignore');
    const ev = flick(b);
    expect(ev.show).toBe(true);
    expect(ev.nudge?.kind).toBe('confirm');
    expect(recordIgnored(b.world.ctx, ev.nudge!, b.world.now, 'Clips').halved).toBe(true);
  });

  it('day1: asks "Day 1 today?" on the predicted day', () => {
    const b = build('day1');
    const ev = flick(b);
    console.log('day1', ev.nudge?.text, '|', ev.nudgeWhy, '|', ev.rule.reason, '| pink', b.world.ctx.pinkOn, '| day1s', b.world.ctx.day1s.join(','));
    expect(ev.show).toBe(true);
    expect(ev.nudge?.kind).toBe('day1');
    expect(ev.nudge?.variant).toBe('start');
    expect(b.world.ctx.pinkOn).toBe(false);
  });

  it('peri: symptom-led, and it asks about warmth', () => {
    const b = build('peri');
    expect(b.world.profile.mode).toBe('symptom');
    const ev = flick(b);
    console.log('peri', ev.patternSummary, '|', ev.guess.state, ev.guess.confidence, '|', ev.nudge?.text, '|', ev.nudgeWhy, '|', ev.rule.reason, '|', ev.tips.join(','), '| kpi', JSON.stringify(b.world.ctx.kpi));
    expect(ev.cycleDay).toBeNull();
    expect(ev.show).toBe(true);
    expect(ev.nudge?.text).toBe('Feeling warm?');
  });

  it('phoneOnly: asks instead of guessing', () => {
    const b = build('phoneOnly');
    const ev = flick(b);
    console.log('phoneOnly', ev.patternSummary, '|', ev.guess.state, ev.guess.confidence, '|', ev.nudge?.text, '|', ev.nudgeWhy, '|', ev.guess.why.join(' / '));
    expect(ev.show).toBe(true);
    expect(ev.nudge?.kind).toBe('checkin');
    expect(ev.nudge?.baseline).toBeFalsy();
    expect(ev.guess.confidence).toBeLessThan(0.6);
  });

  it('noIdle: the widget carries the question', () => {
    const b = build('noIdle');
    console.log('noIdle', b.world.ctx.pending?.text);
    expect(b.screen).toBe('home');
    expect(b.world.ctx.pending?.kind).toBe('confirm');
  });

  it('fine: idle scrolling, and nothing to ask', () => {
    const b = build('fine');
    const ev = flick(b);
    console.log('fine', ev.patternSummary, '|', ev.guess.state, '|', ev.hold);
    expect(ev.idle.idle).toBe(true);
    expect(ev.nudge).toBeNull();
    expect(ev.show).toBe(false);
  });

  it('heavy: the line is due, in the app only, and her responses show the evenings she said so', () => {
    const b = build('heavy');
    expect(heavyStretch(b.world.ctx, b.world.now)).toBe(true);
    expect(b.screen).toBe('tend');
    expect(b.tendTab).toBe('today');
    const lines = b.world.ctx.thread;
    expect(lines.filter((l) => l.mood === 'down').length).toBeGreaterThanOrEqual(9);
    for (let i = 1; i < lines.length; i++) expect(lines[i].t).toBeGreaterThanOrEqual(lines[i - 1].t);
  });

  it('mood: opens on the mood cards, with nothing said yet today and two months of responses behind her', () => {
    const b = build('mood');
    expect(b.screen).toBe('tend');
    expect(b.tendTab).toBe('today');
    expect(moodToday(b.world.ctx, b.world.now)).toBeNull();
    expect(b.world.ctx.thread.length).toBeGreaterThan(20);
    // Her own app is not a watched one: nothing is asked while she is in it.
    expect(evaluate(b.world).show).toBe(false);
  });

  it('calendar: opens in Calendar, which is never watched for idle scrolling', () => {
    const b = build('calendar');
    expect(b.screen).toBe('calendar');
    expect(b.world.profile.surfaces.calendar).toBe(true);
    expect(b.world.profile.watchedApps).not.toContain('calendar');
    expect(evaluate(b.world).show).toBe(false);
    // That afternoon she said "Foggy" and asked to be reminded to wind down: both went through the engine, so the app agrees.
    expect(moodToday(b.world.ctx, b.world.now)).toBe('foggy');
    expect(b.world.ctx.reminders.map((r) => r.label)).toEqual(['Time to wind down']);
    expect(b.world.ctx.thread.slice(-3).map((l) => `${l.from}: ${l.text}`)).toEqual(['her: Foggy', 'tend: Wind down at 22:30 tonight?', 'her: Remind me']);
  });
});
