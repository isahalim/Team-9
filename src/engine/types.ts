// Shared types for the engine. One module per whiteboard box lives next to this file.

export type Mode = 'cycle' | 'symptom';
export type AppId = 'clips' | 'feed' | 'shop' | 'eats' | 'calendar' | 'tend';
export type Screen = 'lock' | 'home' | AppId;

/** The states the companion can guess or she can log. "fine" means: nothing to nudge about. */
export type StateId = 'lowEnergy' | 'foggy' | 'tense' | 'achy' | 'down' | 'restless' | 'warm' | 'fine';
export type Topic = 'energy' | 'focus' | 'mood' | 'body' | 'sleep';
export type NudgeKind = 'checkin' | 'confirm' | 'wayout' | 'day1' | 'lookahead';

/** A behavior-pattern tag the agent derives from raw signals. */
export type Tag =
  | 'shortSleep' | 'goodSleep' | 'lateScroll' | 'lateEats'
  | 'lowHrv' | 'tempUp'
  | 'heavyDay' | 'lowMovement' | 'lowDaylight'
  | 'warmContext' | 'lowMusic'
  | 'menses' | 'midCycle' | 'lutealLate'
  | 'afternoon' | 'evening';

/** Phone + sources. Everything here is passive: she never types any of it. */
export interface Signals {
  sleepHours: number;
  /** % against her baseline. Wearable only. */
  hrvDelta: number;
  /** °C against her baseline. Wearable only. */
  tempDelta: number;
  steps: number;
  daylightMin: number;
  calendarLoad: 'light' | 'normal' | 'heavy';
  weatherC: number;
  roomWarm: boolean;
  /** Minutes in watched apps after 23:00 last night. Rhythm only, never content. */
  lateScrollMin: number;
  lateEats: boolean;
  musicMood: 'calm' | 'neutral' | 'low' | 'upbeat';
}

export interface Profile {
  setupDone: boolean;
  mode: Mode;
  lifeStage: 'regular' | 'irregular' | 'peri' | 'unsure';
  ageBand: string;
  conditions: string[];
  contraception: 'none' | 'hormonal' | 'other';
  workPattern: string;
  hasWearable: boolean;
  hasIsland: boolean;
  sources: { health: boolean; calendar: boolean; weather: boolean; usage: boolean; music: boolean };
  watchedApps: AppId[];
  /** `calendar`: her days ahead, her reminders and how she felt, written into Apple Calendar in neutral words. */
  surfaces: { liveActivities: boolean; lockWidget: boolean; homeWidget: boolean; notifications: boolean; pinkClock: boolean; calendar: boolean };
  /** Her own cap on island nudges per day (0 to 2). */
  dailyBudget: number;
  mutedTopics: Topic[];
  anonymousLogs: boolean;
  /** Simulated time until which everything is paused. UNTIL_I_SAY (config.ts) means "until I say". */
  pausedUntil: number | null;
}

/** One stretch of time in one app. The idle detector reads only this. */
export interface Session {
  id: string;
  app: Screen;
  startedAt: number;
  scrolls: number;
  lastScrollAt: number | null;
  lastTypingAt: number | null;
  searchFocused: boolean;
}

export interface Reply { id: string; label: string }

export interface Nudge {
  id: string;
  kind: NudgeKind;
  topic: Topic;
  /** The state this nudge is about ("fine" for a baseline check-in). */
  state: StateId;
  /** The state a "low" answer to a check-in maps to. */
  lowState: StateId;
  text: string;
  replies: Reply[];
  /** For way-out and look-ahead nudges: the tip offered straight away. */
  tipId?: string;
  /** Day 1 nudges: the start ("Day 1 today?"), a late ask after an unanswered day ("Day 1 yet?"), and the end ("Back to usual?"). */
  variant?: 'start' | 'late' | 'end';
  /** The finding a check-in or stated guess came from, so her answer can be credited to it. */
  findingId?: string;
  /** True for a first-week check-in asked without any pattern, to learn her baseline. */
  baseline?: boolean;
  /** A short caption under the question, such as "Seen once before". Glanceable, so neutral. */
  note?: string;
  createdAt: number;
}

export interface LogEvent { t: number; day: number; type: string; detail: string }

export interface NudgeStat {
  shown: number; engaged: number; ignored: number; snoozed: number;
  ignoreStreak: number;
  /** 1 = normal. Halved after two ignores in a row. */
  factor: number;
  lastShownAt: number | null;
}

export interface TipStat { shown: number; started: number; notForMe: number; helped: number }

export interface StateDay {
  day: number;
  hour: number;
  state: StateId;
  cycleDay: number | null;
  source: 'checkin' | 'confirm' | 'self' | 'correct';
  tags: Tag[];
}

/**
 * One line of her responses over time: a question and what she answered, a mood she tapped, a tip she took, words she wrote.
 * Shown inside the app only (Profile, Responses), so her own words are safe here.
 */
export interface ChatLine {
  t: number;
  from: 'her' | 'tend';
  /** mood: a card she tapped. words: what she wrote. ask / answer: a question and her reply. tip: a tip she took. */
  kind: 'mood' | 'words' | 'ask' | 'answer' | 'tip';
  text: string;
  /** The state this line settled, when it did: a mood card, "Low" to a check-in, "Yes" to a stated guess. */
  mood?: StateId;
}

export interface DaySummary {
  day: number;
  cycleDay: number | null;
  shown: number;
  engaged: number;
  kinds: Partial<Record<NudgeKind, number>>;
  /** States she was asked about today, so the same question is not repeated. */
  asked: StateId[];
  /** Tip actions she started today. */
  actions: number;
  sleepHours: number | null;
  lateScrollMin: number | null;
}

export interface Kpi {
  shown: number; engaged: number; ignored: number; snoozed: number;
  tipsShown: number; tipsStarted: number; notForMe: number;
  positiveOutcomes: number; selfLogs: number; weeklyOpens: number;
  notifications: number; rightGuesses: number; wrongGuesses: number;
}

/** Personal context. Lives on the phone. Both branches of "engaged?" write here. */
export interface PersonalContext {
  installedAt: number;
  log: LogEvent[];
  kpi: Kpi;
  nudgeStats: Record<NudgeKind, NudgeStat>;
  /** Engagement by hour of day: where and when she answers. */
  hourStats: Record<string, { shown: number; engaged: number }>;
  stateDays: StateDay[];
  /** Per finding: how often its pattern really meant that state for her. "Not really" to a stated guess counts double. */
  guess: Record<string, { yes: number; no: number }>;
  tipStats: Record<string, TipStat>;
  lastNudgeAt: number | null;
  snoozedUntil: number | null;
  /** Times of recent nudges, for the daily and weekly caps. */
  nudgeTimes: number[];
  nudgedSessions: string[];
  /** Day indexes (relative to install) on which a cycle started. May be negative (imported history). */
  day1s: number[];
  day1Ask: { lastAskedDay: number | null; lastNoDay: number | null; stoppedFor: number | null; irregularCount: number };
  pinkOn: boolean;
  pinkAskedDay: number | null;
  /** She answered "Not yet" to "Back to usual?", which earns one more ask the next day. */
  pinkAskAgain: boolean;
  actionsCompleted: number;
  /** Tip id waiting for a rare "Did that help?" in the widget or app. */
  askHelped: string | null;
  vetoed: string[];
  weekly: { readyDay: number | null; openedDay: number | null };
  lastEngagedAt: number | null;
  /** Nudges in a row she has not reacted to, and when the first of them was shown. */
  unanswered: number;
  unansweredSince: number | null;
  drift: { asked: boolean; choice: 'quieter' | 'pause' | 'keep' | null };
  daily: DaySummary[];
  /** A question the widget is carrying because no idle moment came. */
  pending: Nudge | null;
  notifiedDay: number | null;
  reminders: { at: number; label: string }[];
  severePain: number;
  /** Her responses over time. The last few hundred lines are kept. */
  thread: ChatLine[];
  lookaheadDay: number | null;
  /** Actions she finished whose outcome is still being watched. */
  watches: OutcomeWatch[];
}

/** After an action: what the phone compares against, and when it looks. */
export interface OutcomeWatch {
  tipId: string;
  state: StateId;
  kind: 'short' | 'overnight';
  finishedAt: number;
  due: number;
  sessionId: string | null;
  app: Screen | null;
  steps: number;
  daylightMin: number;
  sleepBefore: number;
  lateBefore: number;
}

export interface World {
  now: number;
  signals: Signals;
  profile: Profile;
  ctx: PersonalContext;
  session: Session | null;
}

export interface Finding {
  id: string;
  /** Every tag must be present in the behavior pattern. */
  when: Tag[];
  mode?: Mode;
  state: StateId;
  /** How strongly the pattern points at the state, before anything personal is known. */
  weight: number;
  tips: string[];
  text: string;
}

export interface Guess {
  state: StateId;
  confidence: number;
  why: string[];
  finding: Finding | null;
}

export type TipAction =
  | { kind: 'timer'; label: string; minutes: number }
  | { kind: 'reminder'; label: string; atHour: number }
  | { kind: 'done'; label: string }
  | { kind: 'note'; label: string }
  | { kind: 'closeApp'; label: string };

export interface Tip {
  id: string;
  /** Two words for charts and lists. */
  name: string;
  /** Shown on the island and widget, so it must stay neutral. */
  text: string;
  action: TipAction;
  states: StateId[];
  /** Hours of the day in which the tip makes sense: [from, to). */
  hours?: [number, number];
  needsSession?: boolean;
}

export interface Evaluation {
  now: number;
  day: number;
  hour: number;
  cycleDay: number | null;
  cycleLength: number;
  tags: Tag[];
  patternSummary: string;
  guess: Guess;
  tips: string[];
  rule: { allowed: boolean; reason: string };
  /** Today's allowance and why, in plain words. */
  budget: { perDay: number; perWeek: number | null; usedToday: number; usedWeek: number; why: string };
  idle: { idle: boolean; reason: string };
  nudge: Nudge | null;
  /** Why this kind of nudge was picked, or why none was. */
  nudgeWhy: string;
  /** True when the nudge should appear right now. */
  show: boolean;
  /** Why nothing is shown, in plain words. */
  hold: string | null;
}
