// Whiteboard box: Static rules. Fixed parameters, not learned.
// Kept in one place so every number the companion obeys can be read at a glance.

/** "Pause until I say". A plain number so it survives being saved. */
export const UNTIL_I_SAY = Number.MAX_SAFE_INTEGER;

export const RULES = {
  /** Island nudges a day, at most. Her own setting can only lower it. */
  maxPerDay: 2,
  /** Hours between any two island nudges. */
  minGapHours: 3,
  /** Ignores in a row before that kind of nudge is shown half as often. */
  ignoresToHalve: 2,
  /** "Not now" keeps the island quiet for this long. */
  snoozeHours: 3,
  /** Quiet notifications are held between these hours. The island is not. */
  notifQuietFrom: 22,
  notifQuietTo: 8,
  /** Tips per engagement, shown one at a time. */
  maxTips: 3,
  /** Real seconds the island stays expanded before it rests. */
  expandSeconds: 6,
  /** Simulated minutes the island rests as a glyph before the nudge counts as ignored. */
  restingMinutes: 10,
  /** "Did that help?" is asked after every Nth finished action, in the widget or app only. */
  askHelpedEvery: 10,
  heavyWindowDays: 14,
  heavyLowMoodDays: 8,
  heavySeverePain: 3,
  /** Idle: in a watched app this long, with this many scrolls, the last one recent, no typing. */
  idleMinSessionMin: 3,
  idleMinScrolls: 3,
  idleRecentScrollMin: 5,
  typingCooldownMin: 5,
  /** A session this long, with her state known, earns a "way out". */
  wayOutSessionMin: 20,
  /** Days of baseline check-ins on days when nothing looks off. */
  baselineDays: 7,
  baselineDaysPhoneOnly: 14,
  /** Days without any answer before it asks less, and before the island goes silent. */
  quietSlowDays: 7,
  quietSilentDays: 14,
  /** Unanswered nudges in a row before those days start to count. */
  quietMinUnanswered: 3,
  /** Minutes after an action in which leaving the app counts as a good outcome. */
  outcomeWindowMin: 5,
  /** Weekly patterns: Sunday evening. */
  weeklyWeekday: 0,
  weeklyHour: 19,
  /** With no idle moment by this hour, the widget carries the question. */
  carryHour: 19,
} as const;
