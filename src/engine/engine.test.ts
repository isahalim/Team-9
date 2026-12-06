import { describe, expect, it } from 'vitest';
import { HOUR, MIN, at } from './clock';
import { RULES, UNTIL_I_SAY } from './config';
import { cycleDayOn } from './cycle';
import { answerDrift, beginTip, evaluate, finishAction, housekeeping, markDay1, reply, selfLog, showNudge, writeWords } from './engine';
import { isIdle } from './idle';
import { simulate } from './longitudinal';
import { settleWatches } from './outcome';
import { THREAD_MAX, heavyStretch, maintain, moveDay1, recordIgnored, recordTipNotForMe } from './personalContext';
import { plantOf, plantPoints } from './plant';
import { allowNotification, allowNudge, budget } from './rules';
import { moodToday, severeToday } from './status';
import { TIPS } from './tips';
import type { Nudge, StateDay, World } from './types';
import { completeSetup, freshWorld, scrollSession } from './world';

/** Set up, install day is day 22 of a 29-day cycle, and she is scrolling Clips. */
function world(day = 0, hour = 13, minute = 0): World {
  const w = completeSetup(freshWorld(), { imported: [-50, -21] });
  w.now = at(day, hour, minute);
  w.session = scrollSession('clips', w.now, 6);
  return w;
}

const shortNight = (w: World) => { w.signals.sleepHours = 5.4; w.signals.lateScrollMin = 50; };

const said = (w: World, day: number, state: StateDay['state'], tags: StateDay['tags']): StateDay =>
  ({ day, hour: 13, state, cycleDay: cycleDayOn(day, w.ctx.day1s), source: 'confirm', tags });

/** Shows whatever the engine wants to show right now and returns it. */
function shown(w: World): Nudge {
  const ev = evaluate(w);
  expect(ev.show, ev.hold ?? '').toBe(true);
  showNudge(w, ev.nudge!);
  return ev.nudge!;
}

describe('idle or looking for something', () => {
  it('calls a steady scroll in a watched app idle', () => {
    const w = world();
    expect(isIdle(w.session, w.profile, w.now).idle).toBe(true);
    expect(evaluate(w).show).toBe(true);
  });

  it('holds while the search field is active', () => {
    const w = world();
    w.session = { ...scrollSession('shop', w.now, 6), searchFocused: true };
    const ev = evaluate(w);
    expect(ev.show).toBe(false);
    expect(ev.hold).toMatch(/looking for something/);
  });

  it('holds just after she typed, then lets go once she is only scrolling', () => {
    const w = world();
    w.session = { ...scrollSession('shop', w.now, 6), lastTypingAt: w.now - MIN };
    expect(isIdle(w.session, w.profile, w.now).idle).toBe(false);
    w.session.lastTypingAt = w.now - (RULES.typingCooldownMin + 1) * MIN;
    expect(isIdle(w.session, w.profile, w.now).idle).toBe(true);
  });

  it('holds when the session is young, still, or in an app she did not pick', () => {
    const w = world();
    expect(isIdle(scrollSession('clips', w.now, 1), w.profile, w.now).idle).toBe(false);
    expect(isIdle(scrollSession('clips', w.now, 6, 1), w.profile, w.now).idle).toBe(false);
    expect(isIdle({ ...scrollSession('clips', w.now, 12), lastScrollAt: w.now - 8 * MIN }, w.profile, w.now).idle).toBe(false);
    w.profile.watchedApps = ['feed'];
    expect(isIdle(scrollSession('clips', w.now, 6), w.profile, w.now).idle).toBe(false);
    expect(isIdle(null, w.profile, w.now).idle).toBe(false);
  });
});

describe('static rules', () => {
  it('allows two a day in the first week, three hours apart, one per scroll session', () => {
    const w = world(0, 9);
    const first = shown(w);
    expect(first.kind).toBe('checkin');

    // Same session, later: one per session.
    w.now += 4 * HOUR;
    w.session!.lastScrollAt = w.now;
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', w.session!.id).rule).toBe('session');

    // New session too soon: the gap.
    w.now = at(0, 11);
    w.session = scrollSession('clips', w.now, 6);
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'mood', w.session.id).rule).toBe('gap');

    // New session after three hours: allowed.
    w.now = at(0, 12, 30);
    w.session = scrollSession('feed', w.now, 6);
    const second = allowNudge(w.ctx, w.profile, w.now, 'checkin', 'mood', w.session.id);
    expect(second.allowed).toBe(true);
    showNudge(w, { ...first, id: 'second', lowState: 'down', topic: 'mood' });

    // Third of the day: the budget.
    w.now = at(0, 19);
    w.session = scrollSession('clips', w.now, 6);
    const third = allowNudge(w.ctx, w.profile, w.now, 'checkin', 'body', w.session.id);
    expect(third.rule).toBe('budget');
    expect(third.reason).toMatch(/2 of 2/);
  });

  it('halves a kind of nudge after two ignores in a row, and restores it when she answers', () => {
    const w = world(0, 9);
    shortNight(w);
    const a = shown(w);
    expect(recordIgnored(w.ctx, a, w.now, 'Clips').halved).toBe(false);
    w.now = at(0, 13);
    w.session = scrollSession('feed', w.now, 6);
    const b: Nudge = { ...a, id: 'b', lowState: 'down', topic: 'mood' };
    showNudge(w, b);
    expect(recordIgnored(w.ctx, b, w.now, 'Feed').halved).toBe(true);
    expect(w.ctx.nudgeStats.checkin.factor).toBe(0.5);

    // Next morning: normally fine (20 h later), but check-ins now wait twice as long.
    w.now = at(1, 9);
    w.session = scrollSession('clips', w.now, 6);
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', w.session.id).rule).toBe('halved');
    expect(allowNudge(w.ctx, w.profile, w.now, 'confirm', 'energy', w.session.id).allowed).toBe(true);
    w.now = at(1, 13, 30);
    w.session = scrollSession('clips', w.now, 6);
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', w.session.id).allowed).toBe(true);

    const c = shown(w);
    reply(w, c, 'ok');
    expect(w.ctx.nudgeStats.checkin.factor).toBe(1);
  });

  it('stays silent while paused, for a muted topic, and after "Not now"', () => {
    const w = world(0, 13);
    w.profile.pausedUntil = UNTIL_I_SAY;
    expect(evaluate(w).hold).toMatch(/Paused/);
    w.profile.pausedUntil = null;

    shortNight(w);
    const topic = evaluate(w).nudge!.topic;
    w.profile.mutedTopics = [topic];
    expect(evaluate(w).rule.allowed).toBe(false);
    expect(evaluate(w).hold).toMatch(/muted/);
    w.profile.mutedTopics = [];

    const n = shown(w);
    const out = reply(w, n, 'notnow');
    expect(out.result.snoozed).toBe(true);
    expect(out.tips).toEqual([]);
    w.now += 2 * HOUR;
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', null).rule).toBe('snooze');
    w.now += 2 * HOUR;
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', null).rule).not.toBe('snooze');
  });

  it('asks less as the weeks go by', () => {
    const w = world(3, 13);
    expect(budget(w.ctx, w.profile, w.now).perDay).toBe(2);
    w.now = at(10, 13);
    expect(budget(w.ctx, w.profile, w.now).perDay).toBe(1);
    w.now = at(40, 13);
    expect(budget(w.ctx, w.profile, w.now)).toMatchObject({ perDay: 1, perWeek: 5 });
    w.now = at(120, 13);
    expect(budget(w.ctx, w.profile, w.now)).toMatchObject({ perDay: 1, perWeek: 3 });
    w.profile.dailyBudget = 0;
    expect(budget(w.ctx, w.profile, w.now).perDay).toBe(0);
  });

  it('holds once the week is used up', () => {
    const w = world(40, 13);
    w.ctx.lastEngagedAt = w.now - HOUR;
    for (let d = 35; d < 40; d++) w.ctx.nudgeTimes.push(at(d, 13));
    w.ctx.lastNudgeAt = at(39, 13);
    expect(allowNudge(w.ctx, w.profile, w.now, 'confirm', 'energy', w.session!.id).rule).toBe('week');
    // Day 1 cannot wait for next week.
    expect(allowNudge(w.ctx, w.profile, w.now, 'day1', 'body', w.session!.id).allowed).toBe(true);
  });

  it('goes silent after 14 days without an answer', () => {
    const w = world(20, 13);
    w.ctx.unanswered = 4;
    w.ctx.unansweredSince = at(5, 13);
    expect(allowNudge(w.ctx, w.profile, w.now, 'checkin', 'energy', w.session!.id).rule).toBe('quiet');
  });

  it('holds quiet notifications at night and keeps them to one a day', () => {
    const w = world(2, 23);
    expect(allowNotification(w.ctx, w.profile, w.now).rule).toBe('night');
    w.now = at(3, 10);
    expect(allowNotification(w.ctx, w.profile, w.now).allowed).toBe(true);
    w.ctx.notifiedDay = 3;
    expect(allowNotification(w.ctx, w.profile, w.now).rule).toBe('one');
  });
});

describe('engaged?', () => {
  it('No: nothing more is shown, and the silence is written to personal context', () => {
    const w = world(0, 13);
    shortNight(w);
    const n = shown(w);
    recordIgnored(w.ctx, n, w.now + RULES.restingMinutes * MIN, 'Clips');
    expect(w.ctx.kpi).toMatchObject({ shown: 1, engaged: 0, ignored: 1, tipsShown: 0 });
    expect(w.ctx.stateDays).toHaveLength(0);
    expect(w.ctx.log.at(-1)).toMatchObject({ type: 'nudge_ignored' });
    expect(w.ctx.log.at(-1)!.detail).toMatch(/No tips shown/);
  });

  it('Yes: her state is confirmed and tips follow, each with one action', () => {
    const w = world(0, 13);
    shortNight(w);
    const n = shown(w);
    expect(n.text).toBe("How's your energy?");
    const out = reply(w, n, 'low');
    expect(out.state).toBe('lowEnergy');
    expect(out.tips.length).toBeGreaterThan(0);
    expect(out.tips.length).toBeLessThanOrEqual(RULES.maxTips);
    for (const id of out.tips) expect(TIPS[id].action.label).toBeTruthy();
    expect(w.ctx.kpi).toMatchObject({ shown: 1, engaged: 1, ignored: 0 });
    expect(w.ctx.stateDays.at(-1)).toMatchObject({ state: 'lowEnergy', source: 'checkin' });
    // The log holds what was asked and what she said, in the island's own words.
    expect(w.ctx.thread).toMatchObject([{ from: 'tend', kind: 'ask', text: "How's your energy?" }, { from: 'her', kind: 'answer', text: 'Low' }]);
  });

  it('an "OK" answer is still an answer, but there is nothing to offer', () => {
    const w = world(0, 13);
    const n = shown(w);
    const out = reply(w, n, 'ok');
    expect(out.result.engaged).toBe(true);
    expect(out.tips).toEqual([]);
    expect(evaluate(w).nudge).toBeNull();
  });

  it('asks while it has no history, states its guess once it does, and "Not really" counts double', () => {
    const w = world(1, 13);
    w.signals.sleepHours = 5.4;
    let ev = evaluate(w);
    expect(ev.guess.state).toBe('foggy');
    expect(ev.nudge!.kind).toBe('checkin');

    // Two earlier days on which this pattern really did mean fog for her.
    w.ctx.stateDays.push(said(w, -3, 'foggy', ['shortSleep', 'lutealLate']), said(w, -2, 'foggy', ['shortSleep', 'lutealLate']));
    w.ctx.guess.F01 = { yes: 2, no: 0 };
    ev = evaluate(w);
    expect(ev.guess.confidence).toBeGreaterThanOrEqual(0.6);
    expect(ev.nudge).toMatchObject({ kind: 'confirm', text: 'Feeling foggy?', findingId: 'F01' });

    const sure = ev.guess.confidence;
    const n = shown(w);
    const out = reply(w, n, 'no');
    expect(out.result.wrong).toBe(true);
    expect(out.tips).toEqual([]);
    expect(w.ctx.guess.F01).toEqual({ yes: 2, no: 2 });

    w.now = at(2, 13);
    w.session = scrollSession('clips', w.now, 6);
    ev = evaluate(w);
    expect(ev.guess.state).toBe('foggy');
    expect(ev.guess.confidence).toBeLessThan(sure - 0.1);
    expect(ev.nudge!.kind).toBe('checkin');
  });

  it('stops asking about a pattern that keeps not meaning anything for her', () => {
    const w = world(20, 13);
    w.ctx.day1s.push(8);
    shortNight(w);
    for (let d = 20; d < 24; d++) {
      w.now = at(d, 13);
      w.session = scrollSession('clips', w.now, 6);
      const ev = evaluate(w);
      if (!ev.nudge) break;
      expect(ev.nudge.kind).toBe('checkin');
      showNudge(w, ev.nudge);
      reply(w, ev.nudge, 'ok');
    }
    const ev = evaluate(w);
    expect(ev.guess.state).toBe('fine');
    expect(ev.guess.why[0]).toMatch(/has not held for her/);
    expect(ev.nudge).toBeNull();
    expect(w.ctx.kpi.shown).toBeLessThanOrEqual(4);
  });

  it('without a wearable it is less sure, so it asks', () => {
    const w = world(1, 13);
    shortNight(w);
    w.ctx.stateDays.push(said(w, -3, 'foggy', ['shortSleep', 'lutealLate']), said(w, -2, 'foggy', ['shortSleep', 'lutealLate']));
    w.ctx.guess.F01 = { yes: 2, no: 0 };
    expect(evaluate(w).nudge!.kind).toBe('confirm');
    w.profile.hasWearable = false;
    expect(evaluate(w).nudge!.kind).toBe('checkin');
  });

  it('a tip she turned down twice is not offered again', () => {
    const w = world(0, 13);
    shortNight(w);
    const first = reply(w, shown(w), 'low').tips[0];
    recordTipNotForMe(w.ctx, first, w.now);
    recordTipNotForMe(w.ctx, first, w.now);
    expect(selfLog(w, 'lowEnergy', 'the widget')).not.toContain(first);
  });

  it('doing fine: no nudge at all once the baseline week is over', () => {
    const w = world(20, 13);
    w.ctx.day1s.push(8);
    const ev = evaluate(w);
    expect(ev.cycleDay).toBe(13);
    expect(ev.guess.state).toBe('fine');
    expect(ev.nudge).toBeNull();
    expect(ev.hold).toMatch(/Doing fine/);
  });

  it('with her state known and a long scroll it offers a way out, once', () => {
    const w = world(0, 13);
    shortNight(w);
    reply(w, shown(w), 'low');
    w.now = at(0, 17);
    w.session = scrollSession('clips', w.now, 25);
    const n = shown(w);
    expect(n.kind).toBe('wayout');
    expect(n.text).toMatch(/^25 min in\. /);
    const out = reply(w, n, 'start');
    expect(out.startTip).toBe(n.tipId);
    expect(evaluate(w).nudge).toBeNull();
  });
});

describe('outcome', () => {
  it('counts leaving the app within five minutes as a good outcome', () => {
    const w = world(0, 13);
    beginTip(w, 'breathing');
    finishAction(w, 'breathing', 'tense');
    w.session = null;
    w.now += 6 * MIN;
    expect(settleWatches(w)).toBe(1);
    expect(w.ctx.kpi.positiveOutcomes).toBe(1);
    expect(w.ctx.tipStats.breathing.helped).toBe(1);
  });

  it('does not when she is still scrolling', () => {
    const w = world(0, 13);
    beginTip(w, 'breathing');
    finishAction(w, 'breathing', 'tense');
    w.now += 6 * MIN;
    settleWatches(w);
    expect(w.ctx.kpi.positiveOutcomes).toBe(0);
    expect(w.ctx.log.at(-1)!.detail).toMatch(/still in Clips/);
  });

  it('judges a wind-down reminder by the night that follows', () => {
    const w = world(0, 20);
    shortNight(w);
    beginTip(w, 'windDown');
    expect(w.ctx.reminders).toHaveLength(1);
    finishAction(w, 'windDown', 'lowEnergy');
    w.now = at(1, 9, 30);
    w.signals.sleepHours = 7.1;
    w.signals.lateScrollMin = 10;
    housekeeping(w);
    expect(w.ctx.kpi.positiveOutcomes).toBe(1);
  });
});

describe('Day 1', () => {
  it('asks when the window opens, once a day, and resets the cycle on "Yes"', () => {
    const w = world(6, 13);
    expect(evaluate(w).nudge?.kind).not.toBe('day1');

    w.now = at(7, 13);
    w.session = scrollSession('feed', w.now, 6);
    let n = shown(w);
    expect(n).toMatchObject({ kind: 'day1', variant: 'start', text: 'Day 1 today?' });
    reply(w, n, 'no');
    expect(evaluate(w).nudge?.kind).not.toBe('day1');
    expect(w.ctx.pinkOn).toBe(false);

    w.now = at(8, 13);
    w.session = scrollSession('feed', w.now, 6);
    n = shown(w);
    expect(n.kind).toBe('day1');
    expect(reply(w, n, 'yes').result.day1).toBe(true);
    expect(w.ctx.day1s).toEqual([-50, -21, 8]);
    expect(w.ctx.pinkOn).toBe(true);
    expect(evaluate(w).cycleDay).toBe(1);
    expect(evaluate(w).tags).toContain('menses');
  });

  it('asks "Day 1 yet?" after an unanswered day, and "Earlier" does not shift her cycle', () => {
    const w = world(7, 13);
    w.session = scrollSession('feed', w.now, 6);
    reply(w, shown(w), 'no');
    // Day 8 goes by without an answer. On day 9 it cannot assume "today".
    w.now = at(9, 13);
    w.session = scrollSession('feed', w.now, 6);
    const n = shown(w);
    expect(n).toMatchObject({ kind: 'day1', variant: 'late', text: 'Day 1 yet?' });
    expect(n.replies.map((r) => r.label)).toEqual(['Today', 'Earlier', 'Not yet']);
    reply(w, n, 'earlier');
    expect(w.ctx.day1s).toEqual([-50, -21, 8]);
    expect(evaluate(w).cycleDay).toBe(2);
    expect(w.ctx.pinkOn).toBe(true);
  });

  it('asks "Back to usual?" around day 5, and turns the pink off', () => {
    const w = world(8, 13);
    reply(w, shown(w), 'yes');
    w.now = at(12, 13);
    w.session = scrollSession('feed', w.now, 6);
    const n = shown(w);
    expect(n).toMatchObject({ kind: 'day1', variant: 'end', text: 'Back to usual?' });
    reply(w, n, 'yes');
    expect(w.ctx.pinkOn).toBe(false);
  });

  it('turns the pink off on its own after day 7', () => {
    const w = world(8, 13);
    reply(w, shown(w), 'yes');
    w.now = at(16, 9);
    maintain(w.ctx, w.now, true);
    expect(w.ctx.pinkOn).toBe(false);
  });

  it('stops asking seven days past the window and notes it', () => {
    const w = world(15, 13);
    housekeeping(w);
    expect(evaluate(w).nudge?.kind).toBe('day1');
    w.now = at(16, 13);
    w.session = scrollSession('feed', w.now, 6);
    housekeeping(w);
    expect(w.ctx.day1Ask).toMatchObject({ stoppedFor: 8, irregularCount: 1 });
    expect(evaluate(w).nudge?.kind).not.toBe('day1');
  });

  it('does not predict anything in symptom-led mode, but a start can still be marked', () => {
    const w = world(8, 13);
    w.profile.mode = 'symptom';
    const ev = evaluate(w);
    expect(ev.cycleDay).toBeNull();
    expect(ev.nudge?.kind).not.toBe('day1');
    expect(ev.tags).not.toContain('lutealLate');
  });

  it('lets her correct a recent start in the app, and what she logged follows the new count', () => {
    const w = world(7, 13);
    w.session = scrollSession('feed', w.now, 6);
    reply(w, shown(w), 'no');
    w.now = at(9, 13);
    w.session = scrollSession('feed', w.now, 6);
    reply(w, shown(w), 'earlier');
    expect(w.ctx.day1s).toEqual([-50, -21, 8]);
    selfLog(w, 'achy', 'the app');
    expect(w.ctx.stateDays[w.ctx.stateDays.length - 1].cycleDay).toBe(2);

    // The guess was a day out: it really started today.
    expect(moveDay1(w.ctx, w.now, 9)).toBe(true);
    expect(w.ctx.day1s).toEqual([-50, -21, 9]);
    expect(evaluate(w).cycleDay).toBe(1);
    expect(w.ctx.stateDays[w.ctx.stateDays.length - 1].cycleDay).toBe(1);
    expect(w.ctx.pinkOn).toBe(true);

    // Not to the same day, and not into the future.
    expect(moveDay1(w.ctx, w.now, 9)).toBe(false);
    expect(moveDay1(w.ctx, w.now, 10)).toBe(false);
    // Ten days on the start is settled.
    w.now = at(19, 13);
    expect(moveDay1(w.ctx, w.now, 12)).toBe(false);
    expect(w.ctx.day1s).toEqual([-50, -21, 9]);
  });

  it('a correction moves the pink with it, but not against her own "back to usual"', () => {
    // Marked late, eight days after the fact: too old for the pink. Corrected to two days ago: the pink is due.
    const late = world(20, 13);
    markDay1(late, 'the app', 12);
    expect(late.ctx.pinkOn).toBe(false);
    expect(moveDay1(late.ctx, late.now, 18)).toBe(true);
    expect(late.ctx.pinkOn).toBe(true);

    // She already said she is back to usual. Moving the start by two days does not bring the pink back.
    const w = world(8, 13);
    reply(w, shown(w), 'yes');
    w.now = at(12, 13);
    w.session = scrollSession('feed', w.now, 6);
    reply(w, shown(w), 'yes');
    expect(w.ctx.pinkOn).toBe(false);
    expect(moveDay1(w.ctx, w.now, 10)).toBe(true);
    expect(w.ctx.pinkOn).toBe(false);
  });

  it('with no idle moment the widget carries the question and one quiet notification goes out', () => {
    const w = world(8, 12, 30);
    w.session = null;
    const fx = housekeeping(w);
    expect(w.ctx.pending?.kind).toBe('day1');
    expect(fx.notification).toBe('A quick question when you have a second');
    expect(housekeeping(w).notification).toBeNull();
  });
});

describe('no idle moment', () => {
  it('lets the widget carry an ordinary question from the evening, without a notification', () => {
    const w = world(1, 15);
    shortNight(w);
    w.session = null;
    expect(housekeeping(w).notification).toBeNull();
    expect(w.ctx.pending).toBeNull();
    w.now = at(1, 19, 10);
    const fx = housekeeping(w);
    expect(w.ctx.pending?.kind).toBe('checkin');
    expect(fx.notification).toBeNull();
    // Unanswered by the next day: dropped, with no penalty.
    w.now = at(2, 9);
    housekeeping(w);
    expect(w.ctx.pending).toBeNull();
    expect(w.ctx.kpi.ignored).toBe(0);
  });
});

describe('heavy stretch', () => {
  it('shows after low mood on 8 of the last 14 days, not on 7', () => {
    const w = world(20, 13);
    for (let d = 8; d < 15; d++) w.ctx.stateDays.push(said(w, d, 'down', []));
    expect(heavyStretch(w.ctx, w.now)).toBe(false);
    w.ctx.stateDays.push(said(w, 16, 'down', []));
    expect(heavyStretch(w.ctx, w.now)).toBe(true);
  });

  it('shows after severe pain was marked three times', () => {
    const w = world(20, 13);
    selfLog(w, 'achy', 'the app', true);
    selfLog(w, 'achy', 'the app', true);
    expect(heavyStretch(w.ctx, w.now)).toBe(false);
    selfLog(w, 'achy', 'the app', true);
    expect(heavyStretch(w.ctx, w.now)).toBe(true);
  });
});

describe('the log', () => {
  const texts = (w: World) => w.ctx.thread.map((l) => `${l.from}: ${l.text}`);

  it('stays empty when she ignores a nudge or says "Not now"', () => {
    const w = world(0, 13);
    shortNight(w);
    recordIgnored(w.ctx, shown(w), w.now + RULES.restingMinutes * MIN, 'Clips');
    expect(w.ctx.thread).toEqual([]);
    const v = world(0, 13);
    shortNight(v);
    reply(v, shown(v), 'notnow');
    expect(v.ctx.thread).toEqual([]);
  });

  it('a mood card writes one line, in the card\'s own word, and keeps which mood it was', () => {
    const w = world(0, 13);
    selfLog(w, 'foggy', 'the home-screen widget');
    selfLog(w, 'achy', 'the app', true);
    selfLog(w, 'fine', 'the app');
    selfLog(w, 'down', 'the app');
    expect(texts(w)).toEqual(['her: Foggy', 'her: Achy, severe', 'her: Good', 'her: Sad']);
    expect(w.ctx.thread.map((l) => l.mood)).toEqual(['foggy', 'achy', 'fine', 'down']);
  });

  it('an answer that settles a state carries it; any other answer does not', () => {
    const w = world(0, 13);
    shortNight(w);
    const n = shown(w);
    reply(w, n, n.kind === 'confirm' ? 'yes' : 'low');
    const answer = w.ctx.thread.at(-1)!;
    expect(answer).toMatchObject({ from: 'her', kind: 'answer' });
    expect(answer.mood).toBe(n.kind === 'confirm' ? n.state : n.lowState);
    expect(w.ctx.thread.at(-2)!.mood).toBeUndefined();
  });

  it('a tip she takes is written with her action; a tip the nudge itself carried is not written twice', () => {
    const w = world(0, 13);
    selfLog(w, 'foggy', 'the app');
    beginTip(w, 'breathing');
    expect(texts(w)).toEqual(['her: Foggy', 'tend: One minute of slow breathing?', 'her: Start 1 min']);
    // A way out: the question already was the tip, and her tap already was the answer.
    beginTip(w, 'closeApp', false);
    expect(w.ctx.thread).toHaveLength(3);
    expect(w.ctx.tipStats.closeApp.started).toBe(1);
  });

  it('keeps her own words, and never copies them into the event log', () => {
    const w = world(0, 13);
    writeWords(w, '  aaaa ahjdfncal  ');
    writeWords(w, '   ');
    expect(w.ctx.thread).toMatchObject([{ from: 'her', kind: 'words', text: 'aaaa ahjdfncal' }]);
    expect(w.ctx.log.at(-1)).toMatchObject({ type: 'words' });
    expect(w.ctx.log.some((e) => e.detail.includes('ahjdfncal'))).toBe(false);
    // Typing is not a state: nothing is guessed from it, and no tips follow.
    expect(w.ctx.stateDays).toHaveLength(0);
  });

  it('marks Day 1 and a corrected Day 1 in plain words', () => {
    const w = world(8, 13);
    markDay1(w, 'the app', 7);
    expect(texts(w)).toEqual(['her: Day 1, yesterday']);
    expect(moveDay1(w.ctx, w.now, 6)).toBe(true);
    expect(texts(w).at(-1)).toBe('her: Day 1, 2 days ago');
  });

  it('writes "Still useful?" and her choice', () => {
    const w = world(20, 13);
    answerDrift(w, 'quieter');
    expect(texts(w)).toEqual(['tend: Still useful?', 'her: Quieter']);
  });

  it('keeps the last few hundred lines only', () => {
    const w = world(0, 13);
    for (let i = 0; i < THREAD_MAX + 20; i++) writeWords(w, `line ${i}`);
    expect(w.ctx.thread).toHaveLength(THREAD_MAX);
    expect(w.ctx.thread[0].text).toBe('line 20');
    expect(w.ctx.thread.at(-1)!.text).toBe(`line ${THREAD_MAX + 19}`);
  });

  it('never keeps an answer whose question has been dropped', () => {
    const w = world(20, 13);
    // One line of her own first, so every question after it sits at an odd place and its answer at an even one.
    writeWords(w, 'first');
    for (let i = 0; i < THREAD_MAX; i++) answerDrift(w, 'keep');
    expect(w.ctx.thread.length).toBeLessThanOrEqual(THREAD_MAX);
    expect(w.ctx.thread[0]).toMatchObject({ from: 'tend', text: 'Still useful?' });
    expect(w.ctx.thread.at(-1)).toMatchObject({ from: 'her', kind: 'answer' });
  });
});

describe('an ache marked as severe', () => {
  it('is known for the rest of that day, whatever she says after it, and not the next day', () => {
    const w = world(3, 9);
    selfLog(w, 'achy', 'the app');
    expect(severeToday(w.ctx, w.now)).toBe(false);
    selfLog(w, 'achy', 'the app', true);
    expect(severeToday(w.ctx, w.now)).toBe(true);
    // A tip she takes afterwards adds lines to her responses; the mark still stands.
    beginTip(w, 'breathing');
    w.now += 3 * HOUR;
    expect(severeToday(w.ctx, w.now)).toBe(true);
    expect(w.ctx.severePain).toBe(1);
    w.now += 24 * HOUR;
    expect(severeToday(w.ctx, w.now)).toBe(false);
  });
});

describe('the colour of the day', () => {
  it('is the last mood she said today, and nothing before she says one', () => {
    const w = world(3, 9);
    expect(moodToday(w.ctx, w.now)).toBeNull();
    selfLog(w, 'tense', 'the app');
    selfLog(w, 'down', 'the home-screen widget');
    expect(moodToday(w.ctx, w.now)).toBe('down');
    selfLog(w, 'fine', 'the app');
    expect(moodToday(w.ctx, w.now)).toBe('fine');
  });

  it('clears on an "OK" to a question, and starts over the next day', () => {
    const w = world(3, 9);
    selfLog(w, 'foggy', 'the app');
    w.ctx.stateDays.push({ day: 3, hour: 15, state: 'fine', cycleDay: null, source: 'checkin', tags: [] });
    expect(moodToday(w.ctx, w.now)).toBeNull();
    const next = world(4, 9);
    next.ctx.stateDays.push({ day: 3, hour: 21, state: 'down', cycleDay: null, source: 'self', tags: [] });
    expect(moodToday(next.ctx, next.now)).toBeNull();
  });
});

describe('the plant', () => {
  it('starts as a seed and grows with what she does and with time, never backwards', () => {
    const seed = world(0, 9);
    expect(plantOf(seed.ctx, seed.now)).toMatchObject({ index: 0, resting: false });
    let last = 0;
    for (const day of [1, 3, 7, 14, 30, 60, 180]) {
      const w = simulate(day);
      const p = plantOf(w.ctx, w.now);
      expect(p.index, `day ${day}`).toBeGreaterThanOrEqual(last);
      expect(p.progress).toBeGreaterThanOrEqual(0);
      expect(p.progress).toBeLessThanOrEqual(1);
      last = p.index;
    }
    expect(last).toBeGreaterThanOrEqual(4);
  });

  it('cannot be farmed: five moods tapped in a row are one day\'s worth', () => {
    const w = world(5, 9);
    const before = plantPoints(w.ctx);
    for (const s of ['tense', 'foggy', 'achy', 'down', 'achy'] as const) selfLog(w, s, 'the app');
    expect(plantPoints(w.ctx)).toBe(before + 1);
  });
});
