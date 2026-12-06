// Cycle arithmetic. Used only in cycle-led mode. Nothing here is ever shown on a glanceable surface.

/** Cycle day on a given day index, or null when no start is known. */
export function cycleDayOn(day: number, day1s: number[]): number | null {
  let last: number | null = null;
  for (const d of day1s) if (d <= day && (last === null || d > last)) last = d;
  if (last === null) return null;
  const cd = day - last + 1;
  return cd > 90 ? null : cd;
}

export function cycleLengths(day1s: number[]): number[] {
  const s = [...day1s].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 1; i < s.length; i++) out.push(s[i] - s[i - 1]);
  return out;
}

/** Average of the last six cycle lengths. 28 until two starts are known. */
export function cycleLength(day1s: number[]): number {
  const l = cycleLengths(day1s).slice(-6).filter((n) => n >= 15 && n <= 60);
  if (!l.length) return 28;
  return Math.round(l.reduce((a, b) => a + b, 0) / l.length);
}

export function lastDay1(day: number, day1s: number[]): number | null {
  let last: number | null = null;
  for (const d of day1s) if (d <= day && (last === null || d > last)) last = d;
  return last;
}

/** Which cycle a day belongs to: the number of known starts on or before it. */
export const cycleIndexOf = (day: number, day1s: number[]) => day1s.filter((d) => d <= day).length;

export interface Day1Window {
  /** True from one day before the predicted start until seven days after it. */
  open: boolean;
  predicted: number | null;
  /** Days past the predicted start (negative before it). */
  daysPast: number;
}

export function day1Window(day: number, day1s: number[]): Day1Window {
  const last = lastDay1(day, day1s);
  if (last === null) return { open: false, predicted: null, daysPast: 0 };
  const predicted = last + cycleLength(day1s);
  const daysPast = day - predicted;
  return { open: daysPast >= -1 && daysPast <= 7, predicted, daysPast };
}

export type Phase = 'menses' | 'follicular' | 'ovulation' | 'luteal';

export function phaseOf(cycleDay: number, length: number): Phase {
  if (cycleDay <= 5) return 'menses';
  const ov = length - 14;
  if (cycleDay < ov - 1) return 'follicular';
  if (cycleDay <= ov + 1) return 'ovulation';
  return 'luteal';
}

/** True when the last four cycle lengths vary a lot. Used to offer symptom-led mode. */
export function isIrregular(day1s: number[]): boolean {
  const l = cycleLengths(day1s).slice(-4);
  if (l.length < 3) return false;
  const mean = l.reduce((a, b) => a + b, 0) / l.length;
  const sd = Math.sqrt(l.reduce((a, b) => a + (b - mean) ** 2, 0) / l.length);
  return sd > 7;
}

/** The stretches the in-app cycle view is grouped by. */
export function stretches(length: number): { label: string; from: number; to: number }[] {
  const ov = length - 14;
  return [
    { label: 'Days 1 to 5', from: 1, to: 5 },
    { label: `Days 6 to ${ov - 2}`, from: 6, to: ov - 2 },
    { label: `Days ${ov - 1} to ${ov + 1}`, from: ov - 1, to: ov + 1 },
    { label: `Days ${ov + 2} to ${length - 7}`, from: ov + 2, to: length - 7 },
    { label: `Days ${length - 6} to ${length}`, from: length - 6, to: length + 30 },
  ];
}
