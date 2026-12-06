// Lists the setup flow and the Profile screen share. Notes are a few words at most: what is read, never a paragraph.

import type { Profile, Topic } from '../../engine/types';
import { BRIGHT_BUTTON, type Look } from '../../mood';

export const TOPICS: { id: Topic; title: string }[] = [
  { id: 'energy', title: 'Energy' },
  { id: 'focus', title: 'Focus' },
  { id: 'mood', title: 'Mood' },
  { id: 'body', title: 'Body' },
  { id: 'sleep', title: 'Sleep' },
];

export const SURFACES: { id: keyof Profile['surfaces']; title: string; note?: string }[] = [
  { id: 'liveActivities', title: 'Dynamic Island' },
  { id: 'lockWidget', title: 'Lock-screen widget' },
  { id: 'homeWidget', title: 'Home-screen widget' },
  { id: 'notifications', title: 'Quiet notifications', note: 'One a day at most' },
  { id: 'pinkClock', title: 'Pink clock on days 1 to 5', note: 'Only you know what it means' },
  { id: 'calendar', title: 'Apple Calendar', note: 'Days ahead, reminders, how you felt' },
];

export const SOURCES: { id: keyof Profile['sources']; title: string; note?: string }[] = [
  { id: 'health', title: 'Apple Health', note: 'Sleep, steps, cycle history' },
  { id: 'calendar', title: 'Calendar', note: 'How full the day is, never what is in it' },
  { id: 'weather', title: 'Weather' },
  { id: 'usage', title: 'Screen Time', note: 'When and how long, never what' },
  { id: 'music', title: 'Music', note: 'The mood, never the songs' },
];

export const flip = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export const DAYS_AGO = ['Today', 'Yesterday', '2 days ago', '3 days ago'];

/**
 * A quiet button on the glass: a pane of frosted white with dark words, so it reads on every mood's colour.
 * A filled button keeps the mood's colour. The mood cards and the home-screen widget are made of these panes.
 */
export const PANE = { tonalBgIos: 'bg-white/65 active:bg-white/90 shadow-sm', tonalTextIos: 'text-black/80', textIos: 'text-black/70' };
/** The panes for one look. Where that look fills brightly, the filled pane does too. */
export const paneOf = (look: Look) => (look.bright ? { ...PANE, ...BRIGHT_BUTTON } : PANE);

/** The library's navigation bar is see-through; inside the app it fades into the top of the sea, so titles stay readable over scrolled content. */
export const NAV = { bgIos: 'bg-linear-to-b from-(--sea-a) from-70% to-transparent' };
/** The same at the bottom, for the tab bar and the setup flow's bottom bar. */
export const BAR = { bgIos: 'bg-linear-to-t from-(--sea-c) from-45% to-transparent' };
