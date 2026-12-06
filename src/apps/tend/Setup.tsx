// F1 Setup: once, eleven short steps. Every connection can be skipped, and nothing here is asked again later.
// One question a screen, and no paragraphs: a switch says what it reads in a few words or not at all.
// It is inside the app, so precise words are allowed.

import { useState, type ReactNode } from 'react';
import {
  Block, BlockTitle, Button, Checkbox, Link, List, ListInput, ListItem, Navbar, NavbarBackLink, Page, Progressbar, Radio, Stepper, Toggle, Toolbar,
} from 'konsta/react';
import { CheckmarkCircleFill } from 'framework7-icons/react';
import { PROMISES } from '../../copy';
import { DAY, startOfDay } from '../../engine/clock';
import { RULES } from '../../engine/config';
import { APP_LABEL } from '../../engine/idle';
import { IMPORTED_STARTS } from '../../engine/longitudinal';
import { PLANT_STAGES } from '../../engine/plant';
import type { AppId, Profile, Topic } from '../../engine/types';
import type { SetupAnswers } from '../../engine/world';
import { useStore } from '../../store/store';
import { BAR, NAV, SOURCES, SURFACES, TOPICS, flip } from './shared';

const AGE_BANDS = ['18 to 24', '25 to 34', '35 to 44', '45 to 54', '55 or over'];
const WORK = ['Weekdays, daytime', 'Shifts', 'Nights', 'It varies'];
const CONDITIONS = ['PCOS', 'Endometriosis', 'PMDD', 'Thyroid condition', 'Migraine'];
const WATCHABLE: AppId[] = ['clips', 'feed', 'shop', 'eats'];

const STAGES: { id: Profile['lifeStage']; title: string }[] = [
  { id: 'regular', title: 'My cycle is fairly regular' },
  { id: 'irregular', title: 'My cycle is irregular' },
  { id: 'peri', title: 'Perimenopause' },
  { id: 'unsure', title: 'Not sure' },
];

const CONTRACEPTION: { id: Profile['contraception']; title: string; note?: string }[] = [
  { id: 'none', title: 'None' },
  { id: 'hormonal', title: 'Hormonal', note: 'Pill, patch, ring, implant, hormonal IUD' },
  { id: 'other', title: 'Other', note: 'Copper IUD, barrier' },
];

interface Answers {
  lifeStage: Profile['lifeStage'];
  ageBand: string;
  workPattern: string;
  conditions: string[];
  contraception: Profile['contraception'];
  health: boolean;
  /** Prototype switch: stands in for whatever Apple Health holds on a real phone. */
  found: boolean;
  /** yyyy-mm-dd, or empty when she is not sure. */
  lastStart: string;
  hasWearable: boolean;
  calendar: boolean;
  weather: boolean;
  usage: boolean;
  watchedApps: AppId[];
  music: boolean;
  surfaces: Profile['surfaces'];
  dailyBudget: number;
  mutedTopics: Topic[];
  anonymousLogs: boolean;
}

const fromProfile = (p: Profile): Answers => ({
  lifeStage: p.lifeStage, ageBand: p.ageBand, workPattern: p.workPattern, conditions: [...p.conditions], contraception: p.contraception,
  health: p.sources.health, found: true, lastStart: '', hasWearable: p.hasWearable,
  calendar: p.sources.calendar, weather: p.sources.weather, usage: p.sources.usage, watchedApps: [...p.watchedApps], music: p.sources.music,
  surfaces: { ...p.surfaces }, dailyBudget: p.dailyBudget, mutedTopics: [...p.mutedTopics], anonymousLogs: p.anonymousLogs,
});

const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s])) as Record<keyof Profile['sources'], (typeof SOURCES)[number]>;

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Only a cycle-led start needs a date. Irregular and perimenopause are symptom-led from the first day. */
const asksForStart = (a: Answers) => a.lifeStage === 'regular' || a.lifeStage === 'unsure';

function toSetup(a: Answers, today: number): SetupAnswers {
  const imported = asksForStart(a) && a.health && a.found;
  let daysAgo: number | null = null;
  if (asksForStart(a) && !imported && a.lastStart) {
    const d = Math.round((today - Date.parse(a.lastStart)) / DAY);
    if (d >= 0 && d <= 90) daysAgo = d;
  }
  return {
    profile: {
      lifeStage: a.lifeStage, ageBand: a.ageBand, workPattern: a.workPattern, conditions: a.conditions, contraception: a.contraception,
      hasWearable: a.health && a.hasWearable,
      sources: { health: a.health, calendar: a.calendar, weather: a.weather, usage: a.usage, music: a.music },
      watchedApps: a.watchedApps, surfaces: a.surfaces, dailyBudget: a.dailyBudget, mutedTopics: a.mutedTopics, anonymousLogs: a.anonymousLogs,
    },
    imported: imported ? IMPORTED_STARTS : undefined,
    lastStartDaysAgo: daysAgo,
  };
}

interface Step {
  title: string;
  body: ReactNode;
  /** A connection she can skip: skipping turns it off. */
  skip?: Partial<Answers>;
  next?: string;
}

const SwitchRow = ({ title, note, on, disabled, onChange }: { title: string; note?: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) => (
  <ListItem label title={title} footer={note} after={<Toggle component="div" checked={on} disabled={disabled} onChange={() => onChange(!on)} />} />
);

export function Setup({ onFinished }: { onFinished: () => void }) {
  const [start] = useState(() => useStore.getState().world);
  const [a, setA] = useState<Answers>(() => fromProfile(start.profile));
  const [step, setStep] = useState(0);
  const today = startOfDay(start.now);
  const set = (patch: Partial<Answers>) => setA((prev) => ({ ...prev, ...patch }));

  const answers = toSetup(a, today);

  const steps: Step[] = [
    {
      title: 'Welcome',
      next: 'Start',
      body: (
        <>
          <Block className="mt-10! text-center">
            <p className="tend-bob text-[64px] leading-none" aria-hidden="true">{PLANT_STAGES[0].glyph}</p>
            <p className="mt-4 text-[22px] font-semibold leading-tight">A quiet companion for your whole cycle</p>
          </Block>
          <List strong inset dividers>
            {PROMISES.map((p) => <ListItem key={p} title={p} media={<CheckmarkCircleFill className="text-[22px] text-primary" />} />)}
          </List>
        </>
      ),
    },
    {
      title: 'Where you are',
      body: (
        <>
          <BlockTitle>Which fits best right now?</BlockTitle>
          <List strong inset dividers>
            {STAGES.map((s) => (
              <ListItem key={s.id} label title={s.title} media={<Radio component="div" name="stage" value={s.id} checked={a.lifeStage === s.id} onChange={() => set({ lifeStage: s.id })} />} />
            ))}
          </List>
        </>
      ),
    },
    {
      title: 'About you',
      body: (
        <>
          <List strong inset dividers>
            <ListInput label="Age" type="select" dropdown value={a.ageBand} onChange={(e) => set({ ageBand: e.target.value })}>
              {AGE_BANDS.map((x) => <option key={x} value={x}>{x}</option>)}
            </ListInput>
            <ListInput label="Work" type="select" dropdown value={a.workPattern} onChange={(e) => set({ workPattern: e.target.value })}>
              {WORK.map((x) => <option key={x} value={x}>{x}</option>)}
            </ListInput>
          </List>
          <BlockTitle>Anything diagnosed?</BlockTitle>
          <List strong inset dividers>
            {CONDITIONS.map((c) => (
              <ListItem key={c} label title={c} media={<Checkbox component="div" name="conditions" checked={a.conditions.includes(c)} onChange={() => set({ conditions: flip(a.conditions, c) })} />} />
            ))}
          </List>
          <BlockTitle>Contraception</BlockTitle>
          <List strong inset dividers>
            {CONTRACEPTION.map((c) => (
              <ListItem key={c.id} label title={c.title} footer={c.note} media={<Radio component="div" name="contraception" value={c.id} checked={a.contraception === c.id} onChange={() => set({ contraception: c.id })} />} />
            ))}
          </List>
        </>
      ),
    },
    {
      title: 'Apple Health',
      skip: { health: false, found: false },
      body: (
        <>
          <List strong inset dividers>
            <SwitchRow title={SRC.health.title} note={SRC.health.note} on={a.health} onChange={(health) => set({ health })} />
          </List>
          {asksForStart(a) ? (
            <>
              <BlockTitle>Cycle history</BlockTitle>
              <List strong inset dividers>
                {a.health && <SwitchRow title="History found in Health" note="Prototype switch" on={a.found} onChange={(found) => set({ found })} />}
                {a.health && a.found ? (
                  <ListItem title={`${IMPORTED_STARTS.length} period starts imported`} after={<CheckmarkCircleFill className="text-[20px] text-primary" />} />
                ) : (
                  <ListInput
                    label="Last period started" type="date" value={a.lastStart} min={iso(today - 90 * DAY)} max={iso(today)}
                    onChange={(e) => set({ lastStart: e.target.value })} info="Leave empty if unsure"
                  />
                )}
              </List>
            </>
          ) : null}
        </>
      ),
    },
    {
      title: 'Watch or ring',
      skip: { hasWearable: false },
      body: (
        <>
          <List strong inset dividers>
            <SwitchRow
              title="Wearable data in Health" on={a.health && a.hasWearable} disabled={!a.health} onChange={(hasWearable) => set({ hasWearable })}
              note={a.health ? 'Sleep stages, HRV, wrist temperature' : 'Needs Apple Health'}
            />
          </List>
        </>
      ),
    },
    {
      title: 'Calendar and weather',
      skip: { calendar: false, weather: false },
      body: (
        <List strong inset dividers>
          <SwitchRow title={SRC.calendar.title} note={SRC.calendar.note} on={a.calendar} onChange={(calendar) => set({ calendar })} />
          <SwitchRow title={SRC.weather.title} note={SRC.weather.note} on={a.weather} onChange={(weather) => set({ weather })} />
        </List>
      ),
    },
    {
      title: 'Apps to notice',
      skip: { usage: false },
      body: (
        <>
          <List strong inset dividers>
            <SwitchRow title={SRC.usage.title} note={SRC.usage.note} on={a.usage} onChange={(usage) => set({ usage })} />
          </List>
          {a.usage && (
            <>
              <BlockTitle>Apps</BlockTitle>
              <List strong inset dividers>
                {WATCHABLE.map((app) => (
                  <SwitchRow key={app} title={APP_LABEL[app]} on={a.watchedApps.includes(app)} onChange={() => set({ watchedApps: flip(a.watchedApps, app) })} />
                ))}
              </List>
            </>
          )}
        </>
      ),
    },
    {
      title: 'Music',
      skip: { music: false },
      body: (
        <List strong inset dividers>
          <SwitchRow title={SRC.music.title} note={SRC.music.note} on={a.music} onChange={(music) => set({ music })} />
        </List>
      ),
    },
    {
      title: 'Where I show up',
      body: (
        <>
          <List strong inset dividers>
            {SURFACES.map((s) => (
              <SwitchRow key={s.id} title={s.title} note={s.note} on={a.surfaces[s.id]} onChange={(on) => set({ surfaces: { ...a.surfaces, [s.id]: on } })} />
            ))}
          </List>
        </>
      ),
    },
    {
      title: 'Your rules',
      next: 'Finish',
      body: (
        <>
          <List strong inset dividers>
            <ListItem
              title="Questions a day, at most"
              after={(
                <Stepper
                  small rounded value={a.dailyBudget}
                  onMinus={() => set({ dailyBudget: Math.max(0, a.dailyBudget - 1) })}
                  onPlus={() => set({ dailyBudget: Math.min(RULES.maxPerDay, a.dailyBudget + 1) })}
                />
              )}
            />
          </List>
          <BlockTitle>Topics</BlockTitle>
          <List strong inset dividers>
            {TOPICS.map((t) => (
              <SwitchRow key={t.id} title={t.title} on={!a.mutedTopics.includes(t.id)} onChange={() => set({ mutedTopics: flip(a.mutedTopics, t.id) })} />
            ))}
          </List>
          <BlockTitle>Privacy</BlockTitle>
          <List strong inset dividers>
            <SwitchRow
              title="Share anonymous reaction logs" on={a.anonymousLogs} onChange={(anonymousLogs) => set({ anonymousLogs })}
              note="Answered or ignored, never your data"
            />
          </List>
        </>
      ),
    },
  ];

  const total = steps.length + 1;
  const cur = steps[step];
  const last = step === steps.length - 1;
  const go = () => {
    if (!last) { setStep(step + 1); return; }
    useStore.getState().finishSetup(answers);
    onFinished();
  };

  return (
    <Page className="pb-32">
      <Navbar colors={NAV}
        title={cur.title}
        subtitle={`Step ${step + 1} of ${total}`}
        left={step > 0 ? <NavbarBackLink onClick={() => setStep(step - 1)} /> : undefined}
        right={cur.skip ? <Link onClick={() => { set(cur.skip!); setStep(step + 1); }}>Skip</Link> : undefined}
      />
      <Progressbar progress={(step + 1) / total} />
      {cur.body}
      <Toolbar colors={BAR} className="fixed bottom-0 left-0" innerClassName="w-full!">
        <Button large rounded className="w-full" onClick={go}>{cur.next ?? 'Continue'}</Button>
      </Toolbar>
    </Page>
  );
}

/** Step eleven. Setup is already saved when this shows, so leaving the app here loses nothing. */
export function SetupDone({ onClose }: { onClose: () => void }) {
  return (
    <Page>
      <Navbar colors={NAV} title="All set" subtitle="Step 11 of 11" />
      <Progressbar progress={1} />
      <Block className="mt-20! text-center">
        <p className="tend-bob text-[72px] leading-none" aria-hidden="true">{PLANT_STAGES[0].glyph}</p>
        <p className="mt-5 text-[24px] font-semibold">Seed planted</p>
        <p className="mt-1 text-[17px] opacity-60">I'll find you.</p>
      </Block>
      <Block>
        <Button large rounded onClick={onClose}>Close</Button>
      </Block>
    </Page>
  );
}
