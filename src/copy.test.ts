import { describe, expect, it } from 'vitest';
import { BANNED_ON_GLANCE, HEAVY_LINE, MOOD_CARDS, MOOD_LABEL, PLANT_NAME, STATE_NAME_APP, allGlanceCopy, findBanned, moodCards } from './copy';
import { simulate } from './engine/longitudinal';
import { allTipCopy } from './engine/tips';

describe('nothing glanceable names her cycle', () => {
  it('the checker itself catches the precise words used inside the app', () => {
    expect(findBanned(STATE_NAME_APP.achy)).toBe('cramp');
    expect(findBanned(STATE_NAME_APP.warm)).toBe('hot flash');
    expect(findBanned('Has your period started?')).toBe('period');
    expect(findBanned(HEAVY_LINE)).toBeNull();
    expect(BANNED_ON_GLANCE.length).toBeGreaterThan(15);
  });

  it('holds for every fixed line on the island, lock screen, widgets and notifications', () => {
    for (const text of allGlanceCopy()) expect(findBanned(text), text).toBeNull();
  });

  it('holds for every tip and its action', () => {
    for (const text of allTipCopy()) expect(findBanned(text), text).toBeNull();
  });

  it('holds for the widget: the mood cards and the plant', () => {
    expect(moodCards('cycle', '25 to 34')).toHaveLength(6);
    expect(moodCards('symptom', '25 to 34')).toHaveLength(7);
    expect(moodCards('cycle', '45 to 54').map((c) => c.state)).toContain('warm');
    for (const c of MOOD_CARDS) expect(findBanned(MOOD_LABEL[c.state]), MOOD_LABEL[c.state]).toBeNull();
    for (const name of PLANT_NAME) expect(findBanned(name), name).toBeNull();
  });

  it('holds for every line her responses record across two simulated months', () => {
    // Questions, answers, moods and tips were all said on a glanceable surface first, so the record repeats neutral words only.
    const lines = simulate(60).ctx.thread;
    expect(lines.length).toBeGreaterThan(20);
    for (const l of lines) expect(findBanned(l.text), l.text).toBeNull();
  });

  it('holds for every nudge generated across two simulated months', () => {
    const seen: string[] = [];
    simulate(60, { onNudge: (n) => seen.push(n.text, n.note ?? '', ...n.replies.map((r) => r.label)) });
    expect(seen.length).toBeGreaterThan(40);
    for (const text of seen) expect(findBanned(text), text).toBeNull();
  });
});
