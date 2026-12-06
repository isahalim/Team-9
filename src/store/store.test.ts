// The simulated clock, as the phone and the Director drive it, and the mood cards as the app and the widget drive them.
// The store saves itself to localStorage; under test it gets a plain in-memory one.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STOPS } from '../engine/longitudinal';
import { SCENARIOS } from '../engine/scenarios';
import { moodToday } from '../engine/status';

const saved = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => saved.get(k) ?? null,
  setItem: (k: string, v: string) => { saved.set(k, v); },
  removeItem: (k: string) => { saved.delete(k); },
});

const { useStore } = await import('./store');
const st = () => useStore.getState();

describe('the simulated clock', () => {
  beforeEach(() => st().loadScenario('slump'));

  it('stands still while it is stopped', () => {
    st().setSpeed(0);
    const before = st().world.now;
    st().tick(1000);
    expect(st().world.now).toBe(before);
  });

  it('starts again, in real time, when she touches the phone', () => {
    st().setSpeed(0);
    const before = st().world.now;
    st().wake();
    expect(st().speed).toBe(1);
    st().tick(1000);
    expect(st().world.now).toBe(before + 1000);
  });

  it('is left alone by a touch when it is already running', () => {
    for (const speed of [1, 60, 600]) {
      st().setSpeed(speed);
      st().wake();
      expect(st().speed).toBe(speed);
    }
  });

  it('lets a tip she starts on a stopped clock count down and finish', () => {
    st().setSpeed(0);
    // She taps the island herself, says how she feels and starts the first tip.
    st().wake();
    st().islandToggle();
    st().log('island', 'foggy');
    st().tipStart('island');
    const run = st().action;
    expect(run).not.toBeNull();
    const length = run!.endsAt - run!.startedAt;
    expect(length).toBeGreaterThan(0);
    st().tick(1000);
    expect(st().world.now - run!.startedAt).toBe(1000);
    // Ticks are capped at one second each, as in the app.
    for (let i = 0; i < Math.ceil(length / 1000); i++) st().tick(1000);
    expect(st().action).toBeNull();
  });

  it('opens every scene at its own pace: real time, or 60× where the moment is about waiting', () => {
    for (const sc of SCENARIOS) {
      st().setSpeed(0);
      st().loadScenario(sc.id);
      expect(st().speed, sc.id).toBe(sc.id === 'ignore' || sc.id === 'search' ? 60 : 1);
    }
  });

  it('opens every time stop in real time, whatever the clock was doing', () => {
    for (const from of [0, 600]) {
      for (const stop of [STOPS[0], STOPS[STOPS.length - 1]]) {
        st().setSpeed(from);
        st().travel(stop.id, false);
        expect(st().speed).toBe(1);
      }
    }
  });
});

describe('mood cards, from the app and the widget', () => {
  beforeEach(() => st().loadScenario('mood'));
  const last = (n: number) => st().world.ctx.thread.slice(-n).map((l) => `${l.from}: ${l.text}`);

  it('a card in the app says the feeling, colours the day, and offers one tip', () => {
    st().log('app', 'tense');
    expect(last(1)).toEqual(['her: Tense']);
    expect(moodToday(st().world.ctx, st().world.now)).toBe('tense');
    expect(st().tend.flow).not.toBeNull();
    st().tipStart('app');
    expect(st().tend.flow).toBeNull();
    expect(last(2)[0]).toMatch(/^tend: /);
    expect(last(2)[1]).toMatch(/^her: /);
  });

  it('another card replaces the tip with one for the new mood', () => {
    st().log('app', 'tense');
    st().log('app', 'down');
    expect(st().tend.flow?.state).toBe('down');
    expect(moodToday(st().world.ctx, st().world.now)).toBe('down');
  });

  it('"Good" is a card too: it is kept, it colours the day, and no tip follows', () => {
    st().log('app', 'fine');
    expect(last(1)).toEqual(['her: Good']);
    expect(moodToday(st().world.ctx, st().world.now)).toBe('fine');
    expect(st().tend.flow).toBeNull();
    st().home();
    st().log('widget', 'fine');
    expect(st().widget.flow).toBeNull();
    expect(st().widget.message).toBe('Noted');
  });

  it('a "write it out" tip opens the app with a writing sheet, and her words finish it', () => {
    st().home();
    st().log('widget', 'down');
    // Step to the writing tip, whichever place it has in the list.
    expect(st().widget.flow?.tips).toContain('note');
    while (st().widget.flow!.tips[st().widget.flow!.index] !== 'note') st().tipAnother('widget');
    const done = st().world.ctx.actionsCompleted;
    st().tipStart('widget');
    expect(st().screen).toBe('tend');
    expect(st().tend).toMatchObject({ tab: 'today', note: { tipId: 'note' } });
    st().saveNote('   ');
    expect(st().tend.note).not.toBeNull();
    st().saveNote('three lines');
    expect(st().tend.note).toBeNull();
    expect(st().world.ctx.actionsCompleted).toBe(done + 1);
    expect(last(1)).toEqual(['her: three lines']);
    // Her words stay in her responses: the event log only notes that she wrote.
    expect(st().world.ctx.log.some((e) => e.detail.includes('three lines'))).toBe(false);
  });

  it('closing the writing sheet lets the tip go, and nothing is written', () => {
    st().log('app', 'down');
    while (st().tend.flow!.tips[st().tend.flow!.index] !== 'note') st().tipAnother('app');
    st().tipStart('app');
    const lines = st().world.ctx.thread.length;
    st().cancelNote();
    expect(st().tend.note).toBeNull();
    expect(st().world.ctx.thread).toHaveLength(lines);
    expect(st().world.ctx.log.at(-1)).toMatchObject({ type: 'tip_passed' });
  });

  it('a tip left open in the app is let go when she leaves', () => {
    st().log('app', 'foggy');
    expect(st().tend.flow).not.toBeNull();
    st().home();
    expect(st().tend.flow).toBeNull();
    expect(st().world.ctx.log.at(-1)).toMatchObject({ type: 'tip_passed' });
  });

  it('opens Calendar as an app of its own, and never counts it as idle scrolling', () => {
    st().home();
    st().open('calendar');
    expect(st().screen).toBe('calendar');
    expect(st().world.session?.app).toBe('calendar');
    expect(st().ev.idle.idle).toBe(false);
  });

  it('reads a save from an older build: no responses kept yet, no Calendar switch', async () => {
    const old = JSON.parse(saved.get('tend-prototype-v1')!);
    delete old.state.world.ctx.thread;
    delete old.state.world.profile.surfaces.calendar;
    old.state.world.ctx.plantPoints = 12;
    saved.set('tend-prototype-v1', JSON.stringify(old));
    await useStore.persist.rehydrate();
    expect(st().world.ctx.thread).toEqual([]);
    expect(st().world.profile.surfaces.calendar).toBe(true);
    st().log('app', 'down');
    expect(last(1)).toEqual(['her: Sad']);
  });
});
