// The living plant. It grows when she engages and with time. It never wilts and never goes back a stage.
// Each stage is a system emoji, not a drawing. Nothing is stored for it: it is worked out from what she has already done.

import { PLANT_NAME } from '../copy';
import { dayOf } from './clock';
import { RULES } from './config';
import { quietDays } from './personalContext';
import type { PersonalContext } from './types';

export interface PlantStage {
  id: string;
  glyph: string;
  name: string;
  /** Both must be reached: things she did, and days since planting. */
  points: number;
  day: number;
}

const STAGE = (id: string, glyph: string, index: number, points: number, day: number): PlantStage => ({ id, glyph, name: PLANT_NAME[index], points, day });

export const PLANT_STAGES: PlantStage[] = [
  STAGE('seed', '🌰', 0, 0, 0),
  STAGE('leaf', '🌱', 1, 3, 2),
  STAGE('leaves', '🌿', 2, 7, 6),
  STAGE('growing', '🪴', 3, 12, 12),
  STAGE('bud', '🌷', 4, 20, 26),
  STAGE('bloom', '🌻', 5, 32, 55),
  STAGE('established', '🌳', 6, 60, 170),
];

/** Shown beside the plant during days 1 to 5. Glanceable, so it is only a glyph. */
export const PINK_BLOOM = '🌸';

export interface Plant {
  index: number;
  stage: PlantStage;
  next: PlantStage | null;
  /** 0 to 1 towards the next stage. */
  progress: number;
  /** She has been away for a while. The plant rests; it does not wilt. */
  resting: boolean;
  points: number;
}

/**
 * One point for each answer, each tip she took, each weekly summary she opened, and each day she said how she was.
 * Tapping five moods in a row is still one day, so the plant cannot be farmed.
 */
export function plantPoints(ctx: PersonalContext): number {
  const saidDays = new Set(ctx.stateDays.filter((s) => s.source === 'self').map((s) => s.day)).size;
  return ctx.kpi.engaged + ctx.kpi.tipsStarted + ctx.kpi.weeklyOpens + saidDays;
}

export function plantOf(ctx: PersonalContext, now: number): Plant {
  const day = dayOf(now, ctx.installedAt);
  const points = plantPoints(ctx);
  let index = 0;
  for (let i = 0; i < PLANT_STAGES.length; i++) {
    if (points >= PLANT_STAGES[i].points && day >= PLANT_STAGES[i].day) index = i; else break;
  }
  const stage = PLANT_STAGES[index];
  const next = PLANT_STAGES[index + 1] ?? null;
  let progress = 1;
  if (next) {
    const byPoints = (points - stage.points) / Math.max(1, next.points - stage.points);
    const byDays = (day - stage.day) / Math.max(1, next.day - stage.day);
    progress = Math.max(0, Math.min(1, Math.min(byPoints, byDays)));
  }
  return { index, stage, next, progress, resting: quietDays(ctx, now) >= RULES.quietSilentDays, points };
}
