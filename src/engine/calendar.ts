// What Tend writes into Apple Calendar, in two calendars of its own beside hers:
// "Tend" holds how she felt on the days she said so and the reminders she asked for, "Tend ahead" holds her days ahead.
// Apple Calendar colours an entry by its calendar, never one by one. So a mood is told by its face in the title, not by a colour,
// and a day ahead is told by its paler calendar and the question mark in its title. She can hide either calendar there.
// A calendar is glanceable: other people see it. So every title and note here describes the day, never the body or the cycle.
// Her own events are made-up filler for the stand-in app. Tend reads only how full a day is, never what is in it.
// The month layout at the end is the stand-in's own grid.

import { APP_NAME, MOOD_LABEL, REMINDER_TEXT, findBanned } from '../copy';
import { MOOD, SEA } from '../mood';
import { DAY, at, dayOf, hourOf, minuteOfHour, weekdayOf } from './clock';
import { cycleLength, day1Window } from './cycle';
import { cycleClusters } from './patterns';
import { statesToday } from './personalContext';
import { moodToday } from './status';
import type { PersonalContext, StateId, World } from './types';

type Low = Exclude<StateId, 'fine'>;
type HerCalendar = 'Work' | 'Home';

/** Tend's second calendar: her days ahead, in a paler step of Tend's colour. */
export const AHEAD_CALENDAR = `${APP_NAME} ahead` as const;
export type CalendarName = typeof APP_NAME | typeof AHEAD_CALENDAR | HerCalendar;

/** Every calendar in the stand-in, in the order Apple Calendar lists them (by name), each with its one colour. */
export const CALENDARS: { name: CalendarName; hex: string }[] = [
  { name: 'Home', hex: '#a2845e' },
  { name: APP_NAME, hex: SEA.hex },
  { name: AHEAD_CALENDAR, hex: '#8ad0e4' },
  { name: 'Work', hex: '#34c759' },
];
const hexOf = (name: CalendarName) => CALENDARS.find((c) => c.name === name)!.hex;

export interface CalEntry {
  /** Day index, relative to install. */
  day: number;
  title: string;
  calendar: CalendarName;
  /** The entry's colour, which is its calendar's. */
  hex: string;
  allDay: boolean;
  /** Minutes from midnight. Set when the entry is timed. */
  start?: number;
  end?: number;
  /** `ahead` is not a fact yet: a day that may go the way it has gone before. */
  kind: 'felt' | 'ahead' | 'reminder' | 'hers';
  mood?: StateId;
  /** One short neutral line for the detail sheet. */
  note?: string;
}

/** How far ahead her days are written. */
export const AHEAD_DAYS = 21;
/** Past this many days over her usual length, her count has drifted and the coming days cannot be placed. */
const OVERDUE_DAYS = 7;
const REMINDER_MINUTES = 30;

/** A day ahead is titled by what would suit the day, as a question: it is a maybe, and Apple Calendar has no other way to show one. */
const AHEAD_TITLE: Record<Low, string> = {
  lowEnergy: 'Slower day?',
  foggy: 'One thing at a time?',
  tense: 'Leave some room?',
  achy: 'Softer day?',
  down: 'Go easy?',
  restless: 'Early night?',
  warm: 'Keep it cool?',
};
/** How she felt is titled by the mood's face and its label, as on the card she tapped. */
const feltTitle = (mood: StateId) => `${MOOD[mood].emoji} ${MOOD_LABEL[mood]}`;
/** How often it has been seen. Says nothing about what "it" is, or what "this time" is counted from. */
const seenAround = (cycles: number) => (cycles === 2 ? 'Seen twice around this time' : 'Seen several times around this time');
/** Stands in for a reminder label that would not pass the wording check. */
const REMINDER_TITLE = 'Reminder';

interface Recurring { title: string; calendar: HerCalendar; weekday: number; start: number; minutes: number; /** Every nth week, on the weeks numbered `phase`. */ every?: number; phase?: number }

const hm = (hour: number, minute = 0) => hour * 60 + minute;
const HERS: Recurring[] = [
  { title: 'Team meeting', calendar: 'Work', weekday: 1, start: hm(10), minutes: 45 },
  { title: 'Gym class', calendar: 'Home', weekday: 2, start: hm(18, 30), minutes: 60 },
  { title: 'Lunch with Sam', calendar: 'Home', weekday: 3, start: hm(12, 30), minutes: 60, every: 3 },
  { title: '1:1 with Priya', calendar: 'Work', weekday: 3, start: hm(14), minutes: 30 },
  { title: 'Project review', calendar: 'Work', weekday: 4, start: hm(11), minutes: 60, every: 2, phase: 1 },
  { title: 'Gym class', calendar: 'Home', weekday: 4, start: hm(18, 30), minutes: 60 },
  { title: 'Book club', calendar: 'Home', weekday: 4, start: hm(20), minutes: 90, every: 4, phase: 1 },
  { title: 'Dinner with Maya', calendar: 'Home', weekday: 5, start: hm(19, 30), minutes: 90, every: 2, phase: 1 },
  { title: 'Pottery class', calendar: 'Home', weekday: 6, start: hm(10), minutes: 120, every: 2 },
];

/** Her own events on a day. They hang on the date alone, so the same date always shows the same ones. */
function hers(ctx: PersonalContext, day: number): CalEntry[] {
  const t = at(day, 0, 0, ctx.installedAt);
  // Weeks are counted from a Sunday (1 January 1970 was a Thursday).
  const week = Math.floor((t / DAY + 4) / 7);
  return HERS.filter((r) => r.weekday === weekdayOf(t) && week % (r.every ?? 1) === (r.phase ?? 0))
    .map((r) => ({ day, title: r.title, calendar: r.calendar, hex: hexOf(r.calendar), allDay: false, start: r.start, end: r.start + r.minutes, kind: 'hers' }));
}

/**
 * How she felt: the mood the app took its colour from that day, which is the last one she said.
 * An "OK" to a question is not a mood: it writes nothing and, as in the app, clears what she said earlier that day.
 */
function felt(ctx: PersonalContext, day: number): CalEntry[] {
  const mood = moodToday(ctx, at(day, 12, 0, ctx.installedAt));
  return mood ? [{ day, title: feltTitle(mood), calendar: APP_NAME, hex: hexOf(APP_NAME), allDay: true, kind: 'felt', mood }] : [];
}

/**
 * Her days ahead: the coming days that fall where a mood has come back in at least two cycles, assuming her usual length.
 * One entry a day, the steadiest pattern first. Today counts as ahead until she says how it is.
 */
function daysAhead(w: World, today: number): CalEntry[] {
  const { ctx, profile } = w;
  // No cycle to count from, or hormonal contraception: nothing is predicted, so nothing is written ahead.
  if (profile.mode !== 'cycle' || profile.contraception === 'hormonal') return [];
  const repeats = cycleClusters(ctx).filter((c) => c.cycles >= 2);
  const win = day1Window(today, ctx.day1s);
  if (!repeats.length || win.predicted === null || win.daysPast > OVERDUE_DAYS) return [];
  const length = cycleLength(ctx.day1s);
  const lastStart = win.predicted - length;
  const out: CalEntry[] = [];
  for (let day = statesToday(ctx, today).length ? today + 1 : today; day <= today + AHEAD_DAYS; day++) {
    const cycleDay = ((day - lastStart) % length) + 1;
    const c = repeats.find((x) => cycleDay >= x.from && cycleDay <= x.to);
    if (c) out.push({ day, title: AHEAD_TITLE[c.state], calendar: AHEAD_CALENDAR, hex: hexOf(AHEAD_CALENDAR), allDay: true, kind: 'ahead', mood: c.state, note: seenAround(c.cycles) });
  }
  return out;
}

/** Reminders she asked for, half an hour each. The label is the one free text that reaches the calendar, so it is checked on the way in. */
function reminders(ctx: PersonalContext): CalEntry[] {
  return ctx.reminders.map((r) => {
    const start = hm(hourOf(r.at), minuteOfHour(r.at));
    return {
      day: dayOf(r.at, ctx.installedAt), title: findBanned(r.label) ? REMINDER_TITLE : r.label, calendar: APP_NAME, hex: hexOf(APP_NAME),
      allDay: false, start, end: Math.min(start + REMINDER_MINUTES, hm(24)), kind: 'reminder',
    };
  });
}

/**
 * Everything in her calendar from `fromDay` to `toDay`: by day, all-day entries first, then by start.
 * Her own events always show. Tend's show once setup is done and only while Apple Calendar is switched on as a surface.
 */
export function calendarEntries(w: World, fromDay: number, toDay: number): CalEntry[] {
  const { ctx, profile, now } = w;
  const today = dayOf(now, ctx.installedAt);
  const out: CalEntry[] = [];
  if (profile.setupDone && profile.surfaces.calendar) {
    for (let day = fromDay; day <= Math.min(toDay, today); day++) out.push(...felt(ctx, day));
    out.push(...daysAhead(w, today), ...reminders(ctx));
  }
  for (let day = fromDay; day <= toDay; day++) out.push(...hers(ctx, day));
  return out
    .filter((e) => e.day >= fromDay && e.day <= toDay)
    .sort((a, b) => a.day - b.day || Number(b.allDay) - Number(a.allDay) || (a.start ?? 0) - (b.start ?? 0));
}

/** Every fixed title and note Tend can write into her calendar, and the names of its two calendars. For the wording test. */
export function calendarCopy(): string[] {
  const moods = Object.keys(MOOD_LABEL) as StateId[];
  return [APP_NAME, AHEAD_CALENDAR, ...moods.map(feltTitle), ...Object.values(AHEAD_TITLE), seenAround(2), seenAround(3), REMINDER_TITLE, ...Object.values(REMINDER_TEXT)];
}

/** A month as Apple Calendar lays it out: whole weeks from Sunday, so the first and last weeks may hold days of the months beside it. */
export interface CalMonth {
  /** "February 2027". */
  label: string;
  /** Day index of the 1st. */
  first: number;
  /** How many days the month has. */
  days: number;
  /** Day index of the first cell: the Sunday on or before the 1st. */
  from: number;
  weeks: number;
}

const MONTH_YEAR = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The month a day falls in, or the one `shift` months from it. */
export function monthOf(day: number, installedAt: number, shift = 0): CalMonth {
  const date = new Date(at(day, 0, 0, installedAt));
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + shift;
  const start = Date.UTC(year, month, 1);
  const first = dayOf(start, installedAt);
  const lead = weekdayOf(start);
  const days = dayOf(Date.UTC(year, month + 1, 1), installedAt) - first;
  return { label: MONTH_YEAR.format(start), first, days, from: first - lead, weeks: Math.ceil((lead + days) / 7) };
}
