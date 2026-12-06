// What Tend writes into Apple Calendar, checked against the Calendar scene, the simulated history and a few hand-made worlds.
// And the month the stand-in lays it out in.

import { describe, expect, it } from 'vitest';
import { APP_NAME, MOOD_LABEL, REMINDER_TEXT, findBanned } from '../copy';
import { MOOD } from '../mood';
import { AHEAD_CALENDAR, AHEAD_DAYS, CALENDARS, calendarCopy, calendarEntries, monthOf, type CalEntry } from './calendar';
import { DAY, EPOCH, HOUR, at, dayOf, weekdayOf } from './clock';
import { cycleDayOn, cycleLength, lastDay1 } from './cycle';
import { beginTip } from './engine';
import { simulate } from './longitudinal';
import { cycleClusters } from './patterns';
import { SCENARIOS } from './scenarios';
import { TIPS } from './tips';
import type { StateDay, StateId, World } from './types';
import { completeSetup, freshWorld } from './world';

const todayOf = (w: World) => dayOf(w.now, w.ctx.installedAt);
const of = (entries: CalEntry[], kind: CalEntry['kind']) => entries.filter((e) => e.kind === kind);
const tends = (entries: CalEntry[]) => entries.filter((e) => e.kind !== 'hers');

/** The world the Calendar scene opens with: two months in, a mood named this afternoon and a reminder set for tonight. */
const CAL = SCENARIOS.find((s) => s.id === 'calendar')!.build().world;
/** The same day at lunch, before she has said anything: what most tests start from. Each test gets its own copy. */
const SCENE = SCENARIOS.find((s) => s.id === 'mood')!.build().world;
const scene = () => structuredClone(SCENE);
const today = todayOf(SCENE);
const hexOf = (name: string) => CALENDARS.find((c) => c.name === name)!.hex;
const face = (mood: StateId) => `${MOOD[mood].emoji} ${MOOD_LABEL[mood]}`;

/** She says how she is, as personal context records it. */
function say(w: World, day: number, state: StateId, source: StateDay['source'] = 'self', hour = 13) {
  w.ctx.stateDays.push({ day, hour, state, cycleDay: cycleDayOn(day, w.ctx.day1s), source, tags: [] });
}

/** Cycle-led, with a start every 29 days: on days 8, 37 and so on. */
function steady(starts: number[], nowDay: number): World {
  const w = completeSetup(freshWorld(), { imported: [-50, -21] });
  w.ctx.day1s.push(...starts);
  w.now = at(nowDay, 9);
  return w;
}

describe('Apple Calendar as a surface', () => {
  it('the scene has everything Tend writes, among her own events', () => {
    expect(todayOf(CAL)).toBe(today);
    const month = calendarEntries(CAL, today - 60, today + 30);
    expect(of(month, 'felt').length).toBeGreaterThan(5);
    expect(of(month, 'ahead').length).toBeGreaterThan(0);
    expect(of(month, 'reminder')).toHaveLength(1);
    expect(of(month, 'hers').length).toBeGreaterThan(30);
    // The month on screen shows both sides of today: what she said on the days just gone, and the days ahead from tomorrow.
    const { from, weeks } = monthOf(today, CAL.ctx.installedAt);
    const onScreen = calendarEntries(CAL, from, from + weeks * 7 - 1);
    expect(of(onScreen, 'felt').map((e) => e.day)).toEqual([55, 56, 57, 58, 59]);
    expect(of(onScreen, 'ahead').every((e) => e.day > today)).toBe(true);
    expect(calendarEntries(CAL, today, today).map((e) => [e.kind, e.title])).toEqual([
      ['felt', face('foggy')], ['hers', 'Project review'], ['hers', 'Gym class'], ['reminder', REMINDER_TEXT.windDown],
    ]);
  });

  it('Tend keeps two calendars of its own, each with one colour: an entry is coloured by its calendar, never by its mood', () => {
    const month = calendarEntries(CAL, today - 60, today + 30);
    for (const e of month) expect(e.hex, e.title).toBe(hexOf(e.calendar));
    for (const e of tends(month)) expect(e.calendar, e.title).toBe(e.kind === 'ahead' ? AHEAD_CALENDAR : APP_NAME);
    for (const e of of(month, 'hers')) expect([APP_NAME, AHEAD_CALENDAR]).not.toContain(e.calendar);
    expect(new Set(of(month, 'felt').map((e) => e.mood)).size).toBeGreaterThan(2);
    expect(new Set(tends(month).map((e) => e.hex)).size).toBe(2);
    expect(new Set(CALENDARS.map((c) => c.hex)).size).toBe(CALENDARS.length);
  });

  it('switched off: nothing from Tend, and her own events stay exactly as they were', () => {
    const on = calendarEntries(SCENE, today - 60, today + 30);
    const w = scene();
    w.profile.surfaces.calendar = false;
    w.ctx.reminders.push({ at: at(today, 22), label: REMINDER_TEXT.earlyNight });
    expect(calendarEntries(w, today - 60, today + 30)).toEqual(of(on, 'hers'));
  });

  it('before setup is finished: nothing from Tend', () => {
    const w = freshWorld();
    say(w, 0, 'down');
    expect(tends(calendarEntries(w, -7, 30))).toEqual([]);
  });
});

describe('how she felt', () => {
  const w = simulate(60);
  const day = todayOf(w);
  const felt = of(calendarEntries(w, -7, day + 30), 'felt');

  it('one all-day entry on each day she named a mood: that day\'s last one, under its face and label', () => {
    let days = 0;
    for (let d = -7; d <= day; d++) {
      const last = w.ctx.stateDays.filter((s) => s.day === d).at(-1);
      const mood = last && (last.state !== 'fine' || last.source === 'self') ? last.state : null;
      const got = felt.filter((e) => e.day === d);
      if (mood) { days++; expect(got).toEqual([{ day: d, title: face(mood), calendar: APP_NAME, hex: hexOf(APP_NAME), allDay: true, kind: 'felt', mood }]); }
      else expect(got, `day ${d}`).toEqual([]);
    }
    expect(days).toBeGreaterThan(8);
    expect(felt).toHaveLength(days);
  });

  it('an "OK" to a question is not a mood and writes nothing; "Good" she tapped herself does; the last thing she said that day stands', () => {
    const hand = steady([], 6);
    say(hand, 1, 'fine', 'checkin');
    say(hand, 2, 'fine', 'correct');
    say(hand, 3, 'fine', 'self');
    say(hand, 4, 'down', 'self', 9);
    say(hand, 4, 'tense', 'self', 18);
    // As in the app, an "OK" later in the day clears the mood she named earlier.
    say(hand, 5, 'down', 'self', 9);
    say(hand, 5, 'fine', 'checkin', 15);
    const got = of(calendarEntries(hand, 0, 6), 'felt');
    expect(got.map((e) => [e.day, e.title, e.mood])).toEqual([[3, face('fine'), 'fine'], [4, face('tense'), 'tense']]);
  });

  it('is never written on a day that has not come', () => {
    for (const e of felt) expect(e.day).toBeLessThanOrEqual(day);
  });
});

describe('her days ahead', () => {
  it('in the scene: all-day entries in the paler calendar, asked as a question, within three weeks, one a day, each where its mood has come back in two cycles or more', () => {
    const { ctx } = SCENE;
    const ahead = of(calendarEntries(SCENE, today - 30, today + 60), 'ahead');
    const repeats = cycleClusters(ctx).filter((c) => c.cycles >= 2);
    const predicted = lastDay1(today, ctx.day1s)! + cycleLength(ctx.day1s);
    expect(ahead.length).toBeGreaterThan(0);
    expect(new Set(ahead.map((e) => e.day)).size).toBe(ahead.length);
    for (const e of ahead) {
      expect(e).toMatchObject({ calendar: AHEAD_CALENDAR, allDay: true, hex: hexOf(AHEAD_CALENDAR) });
      expect(e.title.endsWith('?'), e.title).toBe(true);
      expect(e.day).toBeGreaterThanOrEqual(today);
      expect(e.day).toBeLessThanOrEqual(today + AHEAD_DAYS);
      // Before the next start the engine's own count applies; from it on, the count starts over.
      const cycleDay = e.day < predicted ? cycleDayOn(e.day, ctx.day1s)! : e.day - predicted + 1;
      const c = repeats.find((x) => x.state === e.mood);
      expect(c, `${e.title} on day ${e.day}`).toBeDefined();
      expect(cycleDay).toBeGreaterThanOrEqual(c!.from);
      expect(cycleDay).toBeLessThanOrEqual(c!.to);
      expect(e.note).toBe('Seen twice around this time');
    }
    // Both sides of the next start are covered: the rest of this cycle, and the first days of the one after.
    expect(ahead.some((e) => e.day < predicted)).toBe(true);
    expect(ahead.some((e) => e.day >= predicted)).toBe(true);
  });

  it('a mood seen in one cycle writes nothing; seen in a second, it lands on the same cycle day of the days ahead', () => {
    // Tense on cycle day 13 of the cycle that started on day 8.
    const once = steady([8, 37], 45);
    say(once, 20, 'tense');
    expect(of(calendarEntries(once, 45, 45 + AHEAD_DAYS), 'ahead')).toEqual([]);

    // And again on cycle day 13 of the next. Cycle day 13 comes round on day 78, after a start that is still only predicted (day 66).
    const twice = steady([8, 37], 60);
    say(twice, 20, 'tense');
    say(twice, 49, 'tense');
    const want = [{ day: 78, title: 'Leave some room?', calendar: AHEAD_CALENDAR, hex: hexOf(AHEAD_CALENDAR), allDay: true, kind: 'ahead', mood: 'tense', note: 'Seen twice around this time' }];
    expect(of(calendarEntries(twice, 60, 60 + AHEAD_DAYS), 'ahead')).toEqual(want);

    // The same date once that start is on record.
    const started = steady([8, 37, 66], 70);
    say(started, 20, 'tense');
    say(started, 49, 'tense');
    expect(of(calendarEntries(started, 70, 70 + AHEAD_DAYS), 'ahead')).toEqual(want);
  });

  it('today is written ahead only until she says how the day is', () => {
    const before = scene();
    expect(of(calendarEntries(before, today, today), 'ahead')).toHaveLength(1);

    const ok = scene();
    say(ok, today, 'fine', 'checkin');
    expect(tends(calendarEntries(ok, today, today))).toEqual([]);

    const said = scene();
    say(said, today, 'foggy', 'confirm');
    expect(tends(calendarEntries(said, today, today)).map((e) => [e.kind, e.title])).toEqual([['felt', face('foggy')]]);
    // The days after today are still ahead.
    expect(of(calendarEntries(said, today + 1, today + AHEAD_DAYS), 'ahead').length).toBeGreaterThan(0);
  });

  it('never in symptom-led mode, and never with hormonal contraception', () => {
    const symptom = scene();
    symptom.profile.mode = 'symptom';
    const hormonal = scene();
    hormonal.profile.contraception = 'hormonal';
    for (const w of [symptom, hormonal]) {
      const got = calendarEntries(w, today - 60, today + 30);
      expect(of(got, 'ahead')).toEqual([]);
      // What she said is still hers to see.
      expect(of(got, 'felt').length).toBeGreaterThan(5);
    }
  });

  it('nothing is placed once her next start is more than a week overdue', () => {
    const { ctx } = SCENE;
    const predicted = lastDay1(today, ctx.day1s)! + cycleLength(ctx.day1s);
    const late = scene();
    late.now = at(predicted + 7, 12);
    expect(of(calendarEntries(late, predicted, predicted + 40), 'ahead').length).toBeGreaterThan(0);
    late.now += DAY;
    expect(of(calendarEntries(late, predicted, predicted + 40), 'ahead')).toEqual([]);
  });
});

describe('reminders she asked for', () => {
  it('a reminder is a half-hour entry at the time she chose, under the words she saw', () => {
    const w = scene();
    beginTip(w, 'windDown');
    expect(of(calendarEntries(w, today, today + 1), 'reminder')).toEqual([
      { day: today, title: REMINDER_TEXT.windDown, calendar: APP_NAME, hex: expect.any(String), allDay: false, start: 22 * 60 + 30, end: 23 * 60, kind: 'reminder' },
    ]);
  });

  it('every reminder she can ask for arrives under words from the fixed list', () => {
    const copy = calendarCopy();
    const asked = Object.values(TIPS).filter((t) => t.action.kind === 'reminder');
    expect(asked.length).toBeGreaterThan(0);
    for (const tip of asked) {
      const w = scene();
      beginTip(w, tip.id);
      const got = of(calendarEntries(w, today, today + 1), 'reminder');
      expect(got, tip.id).toHaveLength(1);
      expect(copy, tip.id).toContain(got[0].title);
    }
  });

  it('a label that would name the body never reaches the calendar', () => {
    const w = scene();
    w.ctx.reminders.push({ at: at(today + 1, 8), label: 'Period due' });
    expect(of(calendarEntries(w, today, today + 1), 'reminder').map((e) => e.title)).toEqual(['Reminder']);
  });
});

describe('her whole calendar', () => {
  it('is sorted by day, all-day entries first, then by start, and stays inside the days asked for', () => {
    const w = scene();
    beginTip(w, 'earlyNight');
    const got = calendarEntries(w, today - 30, today + 30);
    const rank = (e: CalEntry) => [e.day, e.allDay ? 0 : 1, e.start ?? 0];
    for (let i = 1; i < got.length; i++) {
      const a = rank(got[i - 1]), b = rank(got[i]);
      const order = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
      expect(order, `${got[i - 1].title} before ${got[i].title}`).toBeLessThanOrEqual(0);
    }
    for (const e of got) { expect(e.day).toBeGreaterThanOrEqual(today - 30); expect(e.day).toBeLessThanOrEqual(today + 30); }
    // An all-day entry carries no times. A timed one ends after it starts.
    for (const e of got.filter((x) => x.allDay)) expect([e.start, e.end], e.title).toEqual([undefined, undefined]);
    for (const e of got.filter((x) => !x.allDay)) expect(e.end!, e.title).toBeGreaterThan(e.start!);
  });

  it('her own events hang on the date alone: 0 to 3 a day, most days at least one, the same whenever she installed', () => {
    const a = completeSetup(freshWorld());
    const later = freshWorld();
    later.now += 10 * DAY;
    const b = completeSetup(later);
    const year = calendarEntries(a, 10, 374);
    expect(calendarEntries(b, 0, 364).map((e) => ({ ...e, day: e.day + 10 }))).toEqual(year);
    expect(year.every((e) => e.kind === 'hers')).toBe(true);
    const perDay = new Map<number, number>();
    for (const e of year) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(3);
    expect(perDay.size).toBeGreaterThan(365 / 2);
    expect(perDay.size).toBeLessThan(365);
  });
});

describe('the month on screen', () => {
  it('the scene opens on February 2027: five weeks, from Sunday 31 January', () => {
    expect(monthOf(today, SCENE.ctx.installedAt)).toEqual({ label: 'February 2027', first: 56, days: 28, from: 55, weeks: 5 });
  });

  it('turns back and forward a month at a time, across the year', () => {
    const { installedAt } = SCENE.ctx;
    expect(monthOf(today, installedAt, -1)).toEqual({ label: 'January 2027', first: 25, days: 31, from: 20, weeks: 6 });
    expect(monthOf(today, installedAt, -2)).toEqual({ label: 'December 2026', first: -6, days: 31, from: -8, weeks: 5 });
    expect(monthOf(today, installedAt, 11).label).toBe('January 2028');
  });

  it('every month is whole weeks from a Sunday, holds all of its days, and follows the one before, whenever she installed', () => {
    for (const installedAt of [EPOCH, EPOCH + 10 * DAY + 9 * HOUR]) {
      const weeks = new Set<number>();
      let m = monthOf(0, installedAt, -14);
      for (let i = 0; i < 60; i++) {
        expect(weekdayOf(at(m.from, 0, 0, installedAt)), m.label).toBe(0);
        expect(new Date(at(m.first, 0, 0, installedAt)).getUTCDate(), m.label).toBe(1);
        expect(m.first - m.from, m.label).toBeGreaterThanOrEqual(0);
        expect(m.first - m.from, m.label).toBeLessThan(7);
        // The last week is the one that holds the month's last day.
        const last = m.first + m.days - 1;
        expect(Math.floor((last - m.from) / 7), m.label).toBe(m.weeks - 1);
        // Any day of the month gives the same month, and the next month starts the day after.
        expect(monthOf(last, installedAt)).toEqual(m);
        const next = monthOf(m.first, installedAt, 1);
        expect(next.first, next.label).toBe(m.first + m.days);
        weeks.add(m.weeks);
        m = next;
      }
      expect([...weeks].sort()).toEqual([4, 5, 6]);
    }
  });
});

describe('nothing in the calendar names her cycle', () => {
  it('holds for every fixed title and note', () => {
    const copy = calendarCopy();
    expect(copy.length).toBeGreaterThan(15);
    for (const text of copy) expect(findBanned(text), text).toBeNull();
  });

  it('holds for everything written over six simulated months, all of it from the fixed list', () => {
    const copy = calendarCopy();
    const written = new Set<string>();
    const note = (w: World) => {
      const day = todayOf(w);
      for (const e of tends(calendarEntries(w, day - 35, day + 35))) { written.add(e.title); if (e.note) written.add(e.note); }
    };
    // Every morning of the half year, and where it lands.
    note(simulate(180, { onDay: (_day, _state, w) => note(w) }));
    expect(written.size).toBeGreaterThan(5);
    for (const text of written) {
      expect(findBanned(text), text).toBeNull();
      expect(copy, text).toContain(text);
    }
  });
});
