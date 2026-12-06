// Simulated time. All times are milliseconds on a clock where a day starts at a multiple of DAY,
// so "hour of day" and "day index" are plain arithmetic and never depend on the viewer's time zone.

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** Monday 7 December 2026, 00:00. The prototype's install day. */
export const EPOCH = Date.UTC(2026, 11, 7);

export const startOfDay = (t: number) => Math.floor(t / DAY) * DAY;
/** Whole days since install. Install day is day 0. */
export const dayOf = (now: number, installedAt: number) => Math.floor((now - startOfDay(installedAt)) / DAY);
export const hourOf = (now: number) => Math.floor((now - startOfDay(now)) / HOUR);
export const minuteOfHour = (now: number) => Math.floor(((now - startOfDay(now)) % HOUR) / MIN);
/** 0 = Sunday. */
export const weekdayOf = (now: number) => new Date(now).getUTCDay();

/** A time on a given day index, relative to install. */
export const at = (day: number, hour: number, minute = 0, installedAt = EPOCH) =>
  startOfDay(installedAt) + day * DAY + hour * HOUR + minute * MIN;

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtTime = (now: number) => `${hourOf(now)}:${pad(minuteOfHour(now))}`;
export const fmtDate = (now: number) =>
  new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(now));
export const fmtShortDate = (now: number) =>
  new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(now));

/** With the year: for anything that leaves the phone, such as the history report. */
export const fmtFullDate = (now: number) =>
  new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(now));

export const fmtDuration = (ms: number) => {
  const m = Math.max(0, Math.round(ms / MIN));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
};

/** How long she has been using it, in the words the board uses. */
export const tenureLabel = (days: number) => {
  if (days <= 0) return 'Install day';
  if (days === 1) return 'After 1 day';
  if (days < 7) return `After ${days} days`;
  if (days < 30) { const w = Math.floor(days / 7); return w === 1 ? 'After 1 week' : `After ${w} weeks`; }
  const m = Math.floor(days / 30);
  return m === 1 ? 'After 1 month' : `After ${m} months`;
};
