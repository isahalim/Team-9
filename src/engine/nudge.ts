// Whiteboard box: Nudge. Picks what to ask, or decides to say nothing.
// Low confidence asks ("How's your energy?"). Confident states its guess ("Feeling foggy?").
// State known and a long session offers a way out. Doing fine: no nudge at all.

import {
  BACK_TO_USUAL_Q, BASELINE, BASELINE_SYMPTOM, CHECKIN, CONFIRM, CONFIRM_NO, CONFIRM_YES,
  DAY1_EARLIER, DAY1_LATE_Q, DAY1_NO, DAY1_Q, DAY1_TODAY, DAY1_YES, LOOKAHEAD_Q, seenNote, wayOutText,
} from '../copy';
import { MIN } from './clock';
import { RULES } from './config';
import { day1Window } from './cycle';
import { CONFIRM_AT, cyclesSeen } from './findings';
import type { IdleCheck } from './idle';
import { statesToday } from './personalContext';
import { TIPS, rankTips } from './tips';
import type { Guess, Nudge, PersonalContext, Profile, Session, StateId, Topic } from './types';

export const TOPIC_OF: Record<StateId, Topic> = {
  lowEnergy: 'energy', foggy: 'focus', tense: 'mood', down: 'mood', achy: 'body', warm: 'body', restless: 'sleep', fine: 'energy',
};

/** Above this, with a long session, it skips the question and offers the way out. */
export const WAY_OUT_AT = 0.8;

type Low = Exclude<StateId, 'fine'>;
const LOW_STATES: Low[] = ['lowEnergy', 'foggy', 'tense', 'achy', 'down', 'restless', 'warm'];

export interface NudgeInput {
  now: number;
  day: number;
  hour: number;
  cycleDay: number | null;
  profile: Profile;
  ctx: PersonalContext;
  session: Session | null;
  guess: Guess;
  /** Tips already ranked for the guessed state. */
  tips: string[];
  idle: IdleCheck;
}

export interface Pick { nudge: Nudge | null; why: string }

const none = (why: string): Pick => ({ nudge: null, why });

const tipUsable = (ctx: PersonalContext, id: string, hour: number) => {
  const t = TIPS[id];
  if (!t || ctx.vetoed.includes(id) || (ctx.tipStats[id]?.notForMe ?? 0) >= 2) return false;
  return !t.hours || (hour >= t.hours[0] && hour < t.hours[1]);
};

/** The state she has shown at tomorrow's point of an earlier cycle, if any. */
export function lookAhead(ctx: PersonalContext, day: number, cycleDay: number): { state: Low; cycles: number } | null {
  let best: { state: Low; cycles: number } | null = null;
  for (const state of LOW_STATES) {
    const cycles = cyclesSeen(ctx, state, day + 1, cycleDay + 1);
    if (cycles > 0 && (!best || cycles > best.cycles)) best = { state, cycles };
  }
  return best;
}

export function pickNudge(i: NudgeInput): Pick {
  const { ctx, profile, day, hour, cycleDay, session, now } = i;
  const row = ctx.daily.find((d) => d.day === day);
  const asked = row?.asked ?? [];
  const today = statesToday(ctx, day);
  const cycleMode = profile.mode === 'cycle';

  const checkin = (state: Low, baseline: boolean, findingId?: string): Nudge => {
    const c = CHECKIN[state];
    return {
      id: `checkin:${state}:${day}`, kind: 'checkin', topic: TOPIC_OF[state], state: baseline ? 'fine' : state, lowState: state,
      text: c.q, replies: [{ id: 'low', label: c.low }, { id: 'ok', label: c.ok }, { id: 'good', label: c.good }], baseline, findingId, createdAt: now,
    };
  };

  // 1. Day 1 cannot wait for a better moment, so it goes first.
  if (cycleMode && profile.contraception !== 'hormonal') {
    const w = day1Window(day, ctx.day1s);
    if (w.open && ctx.day1Ask.lastAskedDay !== day && ctx.day1Ask.stoppedFor !== w.predicted) {
      // Past the predicted day with no "Not yet" yesterday: it may have started on a day she did not answer.
      const late = w.daysPast >= 1 && ctx.day1Ask.lastNoDay !== day - 1;
      const nudge: Nudge = late
        ? {
          id: `day1:late:${day}`, kind: 'day1', topic: 'body', state: 'fine', lowState: 'fine', variant: 'late', text: DAY1_LATE_Q,
          replies: [{ id: 'yes', label: DAY1_TODAY }, { id: 'earlier', label: DAY1_EARLIER }, { id: 'no', label: DAY1_NO }], createdAt: now,
        }
        : {
          id: `day1:start:${day}`, kind: 'day1', topic: 'body', state: 'fine', lowState: 'fine', variant: 'start', text: DAY1_Q,
          replies: [{ id: 'yes', label: DAY1_YES }, { id: 'no', label: DAY1_NO }], createdAt: now,
        };
      return {
        nudge,
        why: w.daysPast < 0 ? 'The predicted window opens: expected tomorrow' : w.daysPast === 0 ? 'Predicted for today' : `${w.daysPast} day${w.daysPast > 1 ? 's' : ''} past the predicted day: asks once a day`,
      };
    }
  }
  // Asked once. Only a "Not yet" earns a second ask; if she lets it go, the pink comes off by itself after day 7.
  const pinkDue = ctx.pinkAskedDay === null || (ctx.pinkAskAgain && ctx.pinkAskedDay !== day);
  if (cycleMode && ctx.pinkOn && cycleDay !== null && cycleDay >= 5 && cycleDay <= 7 && pinkDue) {
    return {
      nudge: {
        id: `day1:end:${day}`, kind: 'day1', topic: 'body', state: 'fine', lowState: 'fine', variant: 'end', text: BACK_TO_USUAL_Q,
        replies: [{ id: 'yes', label: DAY1_YES }, { id: 'no', label: DAY1_NO }], createdAt: now,
      },
      why: `Day ${cycleDay}: checks whether the pink can come off`,
    };
  }

  const minutesIn = session ? Math.floor((now - session.startedAt) / MIN) : 0;
  const long = !!session && i.idle.idle && minutesIn >= RULES.wayOutSessionMin;
  const wayOutShown = (row?.kinds.wayout ?? 0) > 0;
  const wayOut = (state: StateId, tipId: string, why: string): Pick => ({
    nudge: {
      id: `wayout:${tipId}:${day}`, kind: 'wayout', topic: TOPIC_OF[state], state, lowState: state, tipId,
      text: wayOutText(minutesIn, TIPS[tipId].text), replies: [{ id: 'start', label: TIPS[tipId].action.label }], createdAt: now,
    },
    why,
  });

  // 2. She already said how today is: no more questions, only a way out of a long scroll.
  const known = [...today].reverse().find((s) => s.state !== 'fine');
  if (known) {
    // Only when no tip landed today. If she already took one, a second push would be nagging.
    if (long && !wayOutShown && (row?.actions ?? 0) === 0) {
      const tip = rankTips(known.state, [], ctx, { hour, inSession: true })[0];
      if (tip) return wayOut(known.state, tip, `She said how today is, took no tip, and is ${minutesIn} min into a scroll: offers a way out`);
    }
    return none('She already said how today is: no more questions');
  }

  // 3. A long scroll late at night, for the third time this week.
  if (long && !wayOutShown && (hour >= 22 || hour < 4) && tipUsable(ctx, 'closeApp', hour)) {
    const lateNights = ctx.daily.filter((d) => d.day < day && d.day >= day - 7 && (d.lateScrollMin ?? 0) >= 30).length;
    if (lateNights >= 2) return wayOut('restless', 'closeApp', `${lateNights} long late scrolls this week, and ${minutesIn} min in tonight: offers a way out`);
  }

  // 4. Today's pattern points at a state.
  const g = i.guess;
  if (g.state !== 'fine') {
    if (asked.includes(g.state)) return none('Already asked about this today');
    const pct = Math.round(g.confidence * 100);
    if (g.confidence >= WAY_OUT_AT && long && !wayOutShown && i.tips[0]) {
      return wayOut(g.state, i.tips[0], `${pct}% sure and ${minutesIn} min into a scroll: skips the question, offers a way out`);
    }
    if (g.confidence >= CONFIRM_AT) {
      return {
        nudge: {
          id: `confirm:${g.state}:${day}`, kind: 'confirm', topic: TOPIC_OF[g.state], state: g.state, lowState: g.state, text: CONFIRM[g.state],
          replies: [{ id: 'yes', label: CONFIRM_YES }, { id: 'no', label: CONFIRM_NO }], findingId: g.finding?.id, createdAt: now,
        },
        why: `${pct}% sure: states its guess and asks her to confirm`,
      };
    }
    return { nudge: checkin(g.state, false, g.finding?.id), why: `Only ${pct}% sure: asks instead of guessing` };
  }

  // 5. Nothing looks off today. Is tomorrow a day she has had before?
  if (cycleMode && cycleDay !== null && hour >= 19 && hour < 22 && !today.length && !ctx.vetoed.includes('lookahead')
    && (ctx.lookaheadDay === null || day - ctx.lookaheadDay >= 5)) {
    const ahead = lookAhead(ctx, day, cycleDay);
    const tipId = ['earlyNight', 'windDown'].find((id) => tipUsable(ctx, id, hour));
    if (ahead && tipId) {
      return {
        nudge: {
          id: `lookahead:${ahead.state}:${day}`, kind: 'lookahead', topic: 'sleep', state: ahead.state, lowState: ahead.state, tipId,
          text: LOOKAHEAD_Q, note: seenNote(ahead.cycles), replies: [{ id: 'start', label: TIPS[tipId].action.label }], createdAt: now,
        },
        why: `Tomorrow matched "${ahead.state}" in ${ahead.cycles} earlier cycle${ahead.cycles > 1 ? 's' : ''}: a heads-up tonight`,
      };
    }
  }

  // 6. First days: one check-in a day, to learn what her normal looks like.
  const phoneOnly = !profile.hasWearable || !profile.sources.health;
  const baselineDays = phoneOnly ? RULES.baselineDaysPhoneOnly : RULES.baselineDays;
  if (day < baselineDays) {
    if ((row?.kinds.checkin ?? 0) > 0 || today.length) return none('Baseline check-in already done today');
    const options = (cycleMode ? BASELINE : BASELINE_SYMPTOM).filter((b) => !profile.mutedTopics.includes(b.topic));
    if (!options.length) return none('Every topic is muted');
    return {
      nudge: checkin(options[day % options.length].lowState, true),
      why: phoneOnly ? 'No wearable: a check-in a day for two weeks to learn her baseline' : 'First week: a check-in a day to learn her baseline',
    };
  }
  return none('Doing fine: nothing to ask');
}
