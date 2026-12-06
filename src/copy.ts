// Every word the product shows, tagged by where it can appear.
// "glance" = island, lock screen, widgets, notifications: visible to someone glancing at her phone.
// "app"    = inside the Tend app only. Precise words are allowed here and nowhere else.

import type { StateId, Topic } from './engine/types';

export type Surface = 'glance' | 'app';

/** Stems that must never appear on a glanceable surface. Checked by a test. */
export const BANNED_ON_GLANCE = [
  'period', 'menstru', 'menses', 'cramp', 'pms', 'pmdd', 'hormon', 'luteal', 'follicular', 'ovulat',
  'fertil', 'cycle', 'hot flash', 'hot flush', 'menopaus', 'bleed', 'spotting', 'pregnan', 'contracept',
  'uterus', 'vagin', 'tampon', 'night sweat',
];

export const APP_NAME = 'Tend';

/** Check-in: asked when the companion is not sure. Three one-tap answers. */
export const CHECKIN: Record<Exclude<StateId, 'fine'>, { q: string; low: string; ok: string; good: string }> = {
  lowEnergy: { q: "How's your energy?", low: 'Low', ok: 'OK', good: 'Good' },
  foggy: { q: "How's your focus?", low: 'Foggy', ok: 'OK', good: 'Sharp' },
  tense: { q: 'How are you feeling?', low: 'Tense', ok: 'OK', good: 'Good' },
  down: { q: "How's your mood?", low: 'Low', ok: 'OK', good: 'Good' },
  achy: { q: "How's your body?", low: 'Achy', ok: 'OK', good: 'Good' },
  restless: { q: 'How did you sleep?', low: 'Badly', ok: 'OK', good: 'Well' },
  warm: { q: "How's your body?", low: 'Warm', ok: 'OK', good: 'Good' },
};

/** Baseline check-ins in the first week rotate through these topics. */
export const BASELINE: { topic: Topic; lowState: Exclude<StateId, 'fine'> }[] = [
  { topic: 'energy', lowState: 'lowEnergy' },
  { topic: 'mood', lowState: 'down' },
  { topic: 'body', lowState: 'achy' },
  { topic: 'focus', lowState: 'foggy' },
];

/** Symptom-led mode asks about a different set. */
export const BASELINE_SYMPTOM: { topic: Topic; lowState: Exclude<StateId, 'fine'> }[] = [
  { topic: 'body', lowState: 'warm' },
  { topic: 'sleep', lowState: 'restless' },
  { topic: 'mood', lowState: 'down' },
  { topic: 'focus', lowState: 'foggy' },
];

/** Confirm: asked when the companion is fairly sure. */
export const CONFIRM: Record<Exclude<StateId, 'fine'>, string> = {
  lowEnergy: 'Running low today?',
  foggy: 'Feeling foggy?',
  tense: 'Feeling tense?',
  down: 'Feeling a bit flat?',
  achy: 'Achy today?',
  restless: 'Rough night?',
  warm: 'Feeling warm?',
};
export const CONFIRM_YES = 'Yes';
export const CONFIRM_NO = 'Not really';

export const DAY1_Q = 'Day 1 today?';
export const DAY1_YES = 'Yes';
export const DAY1_NO = 'Not yet';
/** Asked instead when a day went by without an answer, so a start she did not report is not lost. */
export const DAY1_LATE_Q = 'Day 1 yet?';
export const DAY1_TODAY = 'Today';
export const DAY1_EARLIER = 'Earlier';
export const BACK_TO_USUAL_Q = 'Back to usual?';

export const LOOKAHEAD_Q = 'Might be a slower day tomorrow. Early night?';
/** Caption under a look-ahead: how often this has been seen. Says nothing about what "this" is. */
export const seenNote = (times: number) => (times <= 1 ? 'Seen once before' : times === 2 ? 'Twice now' : 'A regular one');
/** Reminders she asked for, shown as a quiet notification at the time she chose. */
export const REMINDER_TEXT: Record<string, string> = {
  windDown: 'Time to wind down',
  earlyNight: 'Early night, as planned',
  coolRoom: 'Cool the bedroom down',
};
export const DAY1_WIDGET = 'Mark Day 1';
export const DRIFT_Q = 'Still useful?';
export const NOT_NOW = 'Not now';
export const ANOTHER = 'Another';
export const NOT_FOR_ME = 'Not for me';
export const NOTED = 'Noted';
export const DONE = 'Done';
export const DID_IT_HELP = 'Did that help?';

export const wayOutText = (minutes: number, tipText: string) => `${minutes} min in. ${tipText}`;

export const NOTIFICATION_QUESTION = 'A quick question when you have a second';
export const NOTIFICATION_WEEK = 'Your week is ready';

/** What a mood is called on its card and in her responses. Neutral words, because the same cards sit on the home-screen widget. */
export const MOOD_LABEL: Record<StateId, string> = {
  fine: 'Good', lowEnergy: 'Low energy', foggy: 'Foggy', tense: 'Tense', achy: 'Achy', down: 'Sad', restless: 'Restless', warm: 'Warm',
};

/** The mood cards, in the app and on the widget. One tap says how she is. Six, or seven with "Warm". */
export const MOOD_CARDS: { state: StateId; warmOnly?: boolean }[] = [
  { state: 'fine' }, { state: 'lowEnergy' }, { state: 'foggy' }, { state: 'tense' }, { state: 'achy' }, { state: 'down' }, { state: 'warm', warmOnly: true },
];
/** "Warm" is offered in symptom-led mode and from 45 on. */
export const moodCards = (mode: 'cycle' | 'symptom', ageBand: string) => MOOD_CARDS.filter((c) => !c.warmOnly || mode === 'symptom' || /^(45|55)/.test(ageBand));

/** What the living plant is called at each stage. Glanceable, so it only ever names the plant. */
export const PLANT_NAME = ['Seed', 'First leaf', 'Leaves', 'Growing', 'First bud', 'In bloom', 'Established'];
/** Lines her responses record when she marks something from a menu. Inside the app only. */
export const DAY1_LINE = (daysAgo: number) => `Day 1, ${daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : `${daysAgo} days ago`}`;
export const SEVERE_LINE = 'Achy, severe';

/** The one line the widgets show. Describes the day, never the body. */
export const STATUS_LINE: Record<StateId, string> = {
  fine: 'Steady day',
  lowEnergy: 'Take it gently today',
  foggy: 'One thing at a time',
  tense: 'Leave some room today',
  achy: 'A softer day',
  down: 'Be easy on yourself',
  restless: 'An early night would help',
  warm: 'Keep things cool',
};
export const partOfDay = (hour: number) => (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening');
export const easyLine = (hour: number) => `Easy ${partOfDay(hour)}`;

/** Inside the app only: the precise names. */
export const STATE_NAME_APP: Record<StateId, string> = {
  fine: 'Doing fine',
  lowEnergy: 'Low energy',
  foggy: 'Brain fog',
  tense: 'Tense',
  achy: 'Cramps and aches',
  down: 'Low mood',
  restless: 'Restless sleep',
  warm: 'Hot flash',
};
/** Phases are worked out from her usual cycle length, not measured, so the middle one is worded as an estimate. */
export const PHASE_NAME_APP = { menses: 'Period', follicular: 'Follicular phase', ovulation: 'Around ovulation', luteal: 'Luteal phase' } as const;

/** Shown inside the app only, after a long low stretch. Not a diagnosis, and it does not say it is one. */
export const HEAVY_LINE = 'This has been heavy for a while. It may be worth talking to someone you trust, or a doctor.';

export const PROMISES = ['It stays quiet', 'It stays private', 'It never names your cycle on screen'];

/** Every glanceable string, for the banned-word test. */
export function allGlanceCopy(): string[] {
  const out: string[] = [DAY1_Q, DAY1_YES, DAY1_NO, DAY1_LATE_Q, DAY1_TODAY, DAY1_EARLIER, BACK_TO_USUAL_Q, LOOKAHEAD_Q, NOT_NOW, ANOTHER, NOT_FOR_ME, NOTED, DONE,
    DID_IT_HELP, NOTIFICATION_QUESTION, NOTIFICATION_WEEK, CONFIRM_YES, CONFIRM_NO, APP_NAME, ...PLANT_NAME];
  for (const c of Object.values(CHECKIN)) out.push(c.q, c.low, c.ok, c.good);
  out.push(...Object.values(CONFIRM), ...Object.values(STATUS_LINE));
  out.push(...Object.values(MOOD_LABEL));
  for (const h of [9, 14, 21]) out.push(easyLine(h));
  out.push(seenNote(1), seenNote(2), seenNote(3), ...Object.values(REMINDER_TEXT), DAY1_WIDGET, wayOutText(25, 'Two minutes of daylight?'));
  return out;
}

export function findBanned(text: string): string | null {
  const t = text.toLowerCase();
  for (const stem of BANNED_ON_GLANCE) if (t.includes(stem)) return stem;
  return null;
}
