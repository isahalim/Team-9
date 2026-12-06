// The Director: the controls around the phone. Nothing here is part of the product she would see.
// Scenes set up a moment, Time runs the long simulation, Inside shows the whiteboard firing box by box,
// Signals are the phone's dials, and Log is personal context plus the KPI numbers.

import { Fragment, useMemo } from 'react';
import {
  Badge, Block, BlockTitle, Button, List, ListItem, Navbar, Page, Progressbar, Radio, Range, Segmented, SegmentedButton, Toggle,
} from 'konsta/react';
import { Checkmark } from 'framework7-icons/react';
import { STATE_NAME_APP } from '../copy';
import { HOUR, MIN, dayOf, fmtDuration, fmtShortDate, fmtTime, tenureLabel } from '../engine/clock';
import { FINDINGS_PACK } from '../engine/findings';
import { APP_LABEL } from '../engine/idle';
import { kpiRows } from '../engine/log';
import { STOPS, stageSummary, type StageSummary } from '../engine/longitudinal';
import { plantOf } from '../engine/plant';
import { ruleLines } from '../engine/rules';
import { SCENARIOS } from '../engine/scenarios';
import { describeSignals } from '../engine/signals';
import { TIPS } from '../engine/tips';
import type { Signals } from '../engine/types';
import { SPEEDS, useStore, type DirectorTab } from '../store/store';

const TABS: { id: DirectorTab; label: string }[] = [
  { id: 'scenarios', label: 'Scenes' },
  { id: 'travel', label: 'Time' },
  { id: 'hood', label: 'Inside' },
  { id: 'signals', label: 'Signals' },
  { id: 'log', label: 'Log' },
];

const SPEED_NOTE: Record<number, string | undefined> = {
  0: 'Stopped. Touching the phone starts it.',
  60: '1 s = 1 min',
  600: '1 s = 10 min',
};

function Scenes() {
  const scenarioId = useStore((s) => s.scenarioId);
  const load = useStore((s) => s.loadScenario);
  const current = SCENARIOS.find((s) => s.id === scenarioId);
  return (
    <>
      {current && (
        <Block strong inset className="my-4! space-y-1">
          <p className="opacity-60">{current.about}</p>
          <p className="text-[15px] font-semibold">{current.todo}</p>
        </Block>
      )}
      <List strong inset dividers className="my-4!">
        {SCENARIOS.map((s) => (
          <ListItem
            key={s.id}
            link
            chevron={false}
            title={s.title}
            after={s.id === scenarioId ? <Checkmark className="text-primary" /> : undefined}
            onClick={() => load(s.id)}
          />
        ))}
      </List>
    </>
  );
}

const SECTIONS: { key: Exclude<keyof StageSummary, 'weeks'>; title: string }[] = [
  { key: 'knows', title: 'What it knows' },
  { key: 'does', title: 'What it does' },
  { key: 'sees', title: 'What she sees' },
  { key: 'guard', title: 'What it guards against' },
  { key: 'kpi', title: 'Numbers' },
];

function Travel() {
  const stopId = useStore((s) => s.stopId);
  const quiet = useStore((s) => s.quiet);
  const world = useStore((s) => s.world);
  const travel = useStore((s) => s.travel);
  const summary = useMemo(() => (stopId ? stageSummary(world) : null), [stopId, world]);
  const most = summary ? Math.max(1, ...summary.weeks.map((w) => w.shown)) : 1;
  return (
    <>
      <Block className="my-4! opacity-60">The real engine against a simulated her. An example, not a forecast.</Block>
      <List strong inset dividers className="my-4!">
        {STOPS.map((s) => (
          <ListItem
            key={s.id}
            label
            title={s.after}
            after={s.label}
            media={<Radio component="div" name="stop" value={s.id} checked={stopId === s.id} onChange={() => travel(s.id, quiet)} />}
          />
        ))}
      </List>
      <List strong inset className="my-4!">
        <ListItem
          label
          title="She stops answering"
          after={<Toggle component="div" checked={quiet} disabled={!stopId} onChange={() => stopId && travel(stopId, !quiet)} />}
        />
      </List>
      {summary && (
        <>
          {SECTIONS.map(({ key, title }) => (
            <Fragment key={key}>
              <BlockTitle>{title}</BlockTitle>
              <List strong inset dividers>
                {summary[key].map((line) => <ListItem key={line} title={<span className="text-[15px]">{line}</span>} />)}
              </List>
            </Fragment>
          ))}
          <BlockTitle>Nudges per week</BlockTitle>
          <List strong inset dividers>
            {summary.weeks.map((w) => (
              <ListItem
                key={w.week}
                title={<span className="text-[15px]">Week {w.week + 1}</span>}
                after={`${w.shown} shown, ${w.engaged} answered`}
                innerChildren={<Progressbar className="mt-1" progress={w.shown / most} />}
              />
            ))}
          </List>
        </>
      )}
    </>
  );
}

type Lamp = 'on' | 'wait' | 'held';
const LAMP: Record<Lamp, { bg: string; label: string }> = {
  on: { bg: 'bg-green-600', label: 'Fired' },
  wait: { bg: 'bg-neutral-400', label: 'Idle' },
  held: { bg: 'bg-orange-500', label: 'Held' },
};

const REACTIONS = ['nudge_shown', 'nudge_ignored', 'nudge_snoozed', 'nudge_engaged', 'state_confirmed', 'state_corrected', 'self_log', 'day1', 'tip_passed'];

/** The whiteboard, box by box, with what each one holds right now. */
function Inside() {
  const world = useStore((s) => s.world);
  const ev = useStore((s) => s.ev);
  const island = useStore((s) => s.island);
  const action = useStore((s) => s.action);
  const widgetFlow = useStore((s) => s.widget.flow);
  const appFlow = useStore((s) => s.tend.flow);
  const screen = useStore((s) => s.screen);
  const { ctx, profile, signals, now, session } = world;

  if (!profile.setupDone) return <Block className="my-4!">Nothing runs until setup is finished.</Block>;

  const asking = (island.phase === 'nudge' || island.phase === 'resting') && island.nudge;
  const flow = island.flow ?? widgetFlow ?? appFlow;
  const lastOf = (types: string[]) => [...ctx.log].reverse().find((e) => types.includes(e.type));
  const reaction = lastOf(REACTIONS);
  const outcome = lastOf(['outcome']);
  const latest = ctx.log[ctx.log.length - 1];
  const lows = ctx.stateDays.filter((s) => s.state !== 'fine').length;
  const pct = Math.round(ev.guess.confidence * 100);
  const rules = ruleLines(ctx, profile, now);

  const rows: { box: string; value: string; detail?: string; lamp: Lamp }[] = [
    {
      box: 'Phone + sources',
      value: session ? `${APP_LABEL[session.app]}: ${fmtDuration(now - session.startedAt)}, ${session.scrolls} scrolls${session.searchFocused ? ', search active' : ''}` : APP_LABEL[screen],
      detail: describeSignals(signals, profile).join(' · '),
      lamp: 'on',
    },
    {
      box: 'Agent → behavior pattern',
      value: ev.patternSummary,
      detail: profile.mode === 'cycle' ? (ev.cycleDay ? `Day ${ev.cycleDay} of about ${ev.cycleLength}. Never shown outside the app` : 'No cycle dates yet') : 'Symptom-led: no cycle maths',
      lamp: ev.patternSummary === 'nothing unusual' ? 'wait' : 'on',
    },
    {
      box: 'Findings pack (static, on the phone)',
      value: ev.guess.finding ? `${ev.guess.finding.id}: ${ev.guess.finding.text}` : ev.guess.why[0],
      detail: `Pack ${FINDINGS_PACK.version}, ${FINDINGS_PACK.month}. ${FINDINGS_PACK.note}`,
      lamp: ev.guess.finding ? 'on' : 'wait',
    },
    {
      box: 'Match with personal context',
      value: ev.guess.state === 'fine' ? 'Doing fine' : `${STATE_NAME_APP[ev.guess.state]}, ${pct}% sure`,
      detail: ev.guess.why.slice(1).join(' · ') || (ev.guess.finding ? 'Nothing personal to weigh yet' : undefined),
      lamp: ev.guess.state === 'fine' ? 'wait' : 'on',
    },
    {
      box: 'Static rules',
      value: asking ? 'Passed: the nudge was allowed' : ev.nudge ? (ev.rule.allowed ? `Allowed: ${ev.rule.reason}` : ev.rule.reason) : 'Nothing to gate',
      detail: rules.join(' · '),
      lamp: asking ? 'on' : !ev.nudge ? 'wait' : ev.rule.allowed ? 'on' : 'held',
    },
    {
      box: 'Idle moment?',
      value: ev.idle.reason,
      lamp: ev.idle.idle ? 'on' : ev.nudge && ev.rule.allowed ? 'held' : 'wait',
    },
    {
      box: 'Nudge',
      value: asking ? `On the island: "${asking.text}"` : ctx.pending ? `The widget carries: "${ctx.pending.text}"` : ev.nudge ? `Ready: "${ev.nudge.text}"` : 'None',
      detail: asking ? island.why ?? undefined : ev.nudge && ev.hold ? `${ev.nudgeWhy}. Held: ${ev.hold}` : ev.nudgeWhy,
      lamp: asking || ctx.pending ? 'on' : ev.nudge ? 'held' : 'wait',
    },
    {
      box: 'Engaged?',
      value: asking ? 'Waiting for her' : reaction ? reaction.detail : 'Nothing yet',
      detail: asking ? 'A tap is "yes". Leaving it alone is "no", and both are written down' : reaction ? `Day ${reaction.day}, ${fmtTime(reaction.t)}` : undefined,
      lamp: asking ? 'held' : reaction && now - reaction.t < 30 * MIN ? 'on' : 'wait',
    },
    {
      box: 'Tips',
      value: flow ? `Showing: "${TIPS[flow.tips[flow.index]].text}"` : ev.tips.length ? ev.tips.map((id) => TIPS[id].text).join(' · ') : 'None for this state',
      detail: flow ? `${flow.index + 1} of ${flow.tips.length}, one at a time` : ev.tips.length ? 'Ranked by what has worked for her. Shown only after she engages' : undefined,
      lamp: flow ? 'on' : 'wait',
    },
    {
      box: 'Outcome',
      value: action ? `${TIPS[action.tipId].text.replace(/\?$/, '')}: running` : ctx.watches.length ? `Watching quietly until ${fmtTime(ctx.watches[0].due)}` : outcome ? outcome.detail : 'Nothing to watch',
      detail: outcome && (action || ctx.watches.length) ? `Last: ${outcome.detail}` : 'Did she leave the app, did steps or daylight go up, how was the night',
      lamp: action || ctx.watches.length ? 'on' : 'wait',
    },
    {
      box: 'Personal context',
      value: `${lows} confirmed state${lows === 1 ? '' : 's'}, ${ctx.kpi.shown} nudges, ${ctx.thread.length} responses kept, plant: ${plantOf(ctx, now).stage.name}`,
      detail: latest ? `Last written: ${latest.detail}` : undefined,
      lamp: latest && now - latest.t < 10 * MIN ? 'on' : 'wait',
    },
  ];

  return (
    <List strong inset dividers className="my-4!">
      {rows.map((r) => (
        <ListItem
          key={r.box}
          header={r.box}
          title={<span className="text-[15px] leading-snug">{r.value}</span>}
          footer={r.detail}
          after={<Badge colors={{ bg: LAMP[r.lamp].bg }}>{LAMP[r.lamp].label}</Badge>}
        />
      ))}
    </List>
  );
}

type NumberKey = { [K in keyof Signals]: Signals[K] extends number ? K : never }[keyof Signals];
const DIALS: { key: NumberKey; title: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: 'sleepHours', title: 'Sleep last night', min: 4, max: 9.5, step: 0.1, show: (v) => `${v.toFixed(1)} h` },
  { key: 'lateScrollMin', title: 'Late scroll last night', min: 0, max: 120, step: 5, show: (v) => `${Math.round(v)} min` },
  { key: 'hrvDelta', title: 'HRV against her baseline', min: -30, max: 20, step: 1, show: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%` },
  { key: 'tempDelta', title: 'Wrist temperature', min: -0.5, max: 1, step: 0.1, show: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}°` },
  { key: 'steps', title: 'Steps today', min: 0, max: 15000, step: 100, show: (v) => Math.round(v).toLocaleString('en-US') },
  { key: 'daylightMin', title: 'Daylight today', min: 0, max: 120, step: 1, show: (v) => `${Math.round(v)} min` },
  { key: 'weatherC', title: 'Outside', min: -5, max: 40, step: 1, show: (v) => `${Math.round(v)}°` },
];

function SignalDials() {
  const signals = useStore((s) => s.world.signals);
  const profile = useStore((s) => s.world.profile);
  const { setSignals, patchProfile } = useStore.getState();
  return (
    <>
      <List strong inset dividers className="my-4!">
        {DIALS.map((d) => (
          <ListItem
            key={d.key}
            title={d.title}
            after={d.show(signals[d.key])}
            innerChildren={
              <Range
                className="mt-1"
                value={signals[d.key]}
                min={d.min}
                max={d.max}
                step={d.step}
                onInput={(e) => setSignals({ [d.key]: Number((e.target as HTMLInputElement).value) })}
              />
            }
          />
        ))}
        <ListItem
          title="Calendar"
          innerChildren={
            <Segmented strong className="mt-1">
              {(['light', 'normal', 'heavy'] as const).map((v) => (
                <SegmentedButton key={v} active={signals.calendarLoad === v} onClick={() => setSignals({ calendarLoad: v })}>{v}</SegmentedButton>
              ))}
            </Segmented>
          }
        />
        <ListItem
          title="Music"
          innerChildren={
            <Segmented strong className="mt-1">
              {(['calm', 'neutral', 'low', 'upbeat'] as const).map((v) => (
                <SegmentedButton key={v} active={signals.musicMood === v} onClick={() => setSignals({ musicMood: v })}>{v}</SegmentedButton>
              ))}
            </Segmented>
          }
        />
        <ListItem label title="Warm room" after={<Toggle component="div" checked={signals.roomWarm} onChange={() => setSignals({ roomWarm: !signals.roomWarm })} />} />
        <ListItem label title="Late food order last night" after={<Toggle component="div" checked={signals.lateEats} onChange={() => setSignals({ lateEats: !signals.lateEats })} />} />
      </List>
      <BlockTitle>Her devices</BlockTitle>
      <List strong inset dividers>
        <ListItem
          label
          title="Wearable"
          footer="Off: it asks more, guesses less"
          after={<Toggle component="div" checked={profile.hasWearable} onChange={() => patchProfile((p) => { p.hasWearable = !p.hasWearable; }, `Wearable ${profile.hasWearable ? 'removed' : 'connected'}`)} />}
        />
        <ListItem
          label
          title="Dynamic Island"
          footer="Off: a banner, then the lock screen"
          after={<Toggle component="div" checked={profile.hasIsland} onChange={() => patchProfile((p) => { p.hasIsland = !p.hasIsland; })} />}
        />
      </List>
    </>
  );
}

function Log() {
  const ctx = useStore((s) => s.world.ctx);
  const optIn = useStore((s) => s.world.profile.anonymousLogs);
  const events = ctx.log.slice(-60).reverse();
  return (
    <>
      <BlockTitle>KPI log · sharing {optIn ? 'on' : 'off'}</BlockTitle>
      <List strong inset dividers>
        {kpiRows(ctx).map((r) => <ListItem key={r.label} title={<span className="text-[15px]">{r.label}</span>} after={`${r.value}${r.detail ? ` · ${r.detail}` : ''}`} />)}
      </List>
      <BlockTitle>Personal context, newest first</BlockTitle>
      <List strong inset dividers>
        {events.map((e, i) => (
          <ListItem
            key={`${e.t}-${events.length - i}`}
            header={`Day ${e.day}, ${fmtTime(e.t)} · ${e.type.replace(/_/g, ' ')}`}
            title={<span className="text-sm leading-snug">{e.detail}</span>}
          />
        ))}
        {!events.length && <ListItem title="Nothing written yet" />}
      </List>
    </>
  );
}

export function Director({ onClose }: { onClose?: () => void }) {
  const tab = useStore((s) => s.directorTab);
  const now = useStore((s) => s.world.now);
  const installedAt = useStore((s) => s.world.ctx.installedAt);
  const setupDone = useStore((s) => s.world.profile.setupDone);
  const speed = useStore((s) => s.speed);
  const autoScroll = useStore((s) => s.autoScroll);
  const note = useStore((s) => s.notification);
  const pink = useStore((s) => s.world.ctx.pinkOn && s.world.profile.surfaces.pinkClock);
  const { setSpeed, jump, jumpTo, setAutoScroll, lock, home, setDirectorTab } = useStore.getState();
  const tenure = setupDone ? ` · ${tenureLabel(dayOf(now, installedAt))}` : '';
  const lockHint = [note ? 'A quiet notification is waiting' : '', pink ? 'The clock is pink' : ''].filter(Boolean).join('. ');

  return (
    <Page className="no-safe-areas">
      <Navbar
        colors={{ bgIos: 'bg-linear-to-b from-ios-light-surface from-80% to-transparent' }}
        title="Director"
        subtitle={`${fmtShortDate(now)}, ${fmtTime(now)}${tenure}`}
        right={onClose ? <Button inline clear small onClick={onClose}>Done</Button> : undefined}
      />
      <Block className="my-4! space-y-2">
        <Segmented strong>
          {SPEEDS.map((s) => <SegmentedButton key={s.value} active={speed === s.value} onClick={() => setSpeed(s.value)}>{s.label}</SegmentedButton>)}
        </Segmented>
        {SPEED_NOTE[speed] && <p className="opacity-60">{SPEED_NOTE[speed]}</p>}
        <div className="flex gap-2">
          <Button small tonal onClick={() => jump(10 * MIN)}>+10 min</Button>
          <Button small tonal onClick={() => jump(HOUR)}>+1 h</Button>
          <Button small tonal onClick={() => jumpTo(19, 20)}>Evening</Button>
          <Button small tonal onClick={() => jumpTo(8, 30)}>Morning</Button>
        </div>
      </Block>
      <List strong inset dividers className="my-4!">
        <ListItem
          label
          title="Scroll for her"
          after={<Toggle component="div" checked={autoScroll} onChange={() => setAutoScroll(!autoScroll)} />}
        />
        <ListItem
          title="Phone"
          footer={lockHint ? `On the lock screen: ${lockHint.toLowerCase()}.` : undefined}
          after={
            <span className="flex gap-2">
              <Button inline small tonal className="px-3" onClick={lock}>Lock</Button>
              <Button inline small tonal className="px-3" onClick={home}>Home</Button>
            </span>
          }
        />
      </List>
      <Block className="my-4!">
        <Segmented strong>
          {TABS.map((t) => <SegmentedButton key={t.id} active={tab === t.id} onClick={() => setDirectorTab(t.id)}>{t.label}</SegmentedButton>)}
        </Segmented>
      </Block>
      {tab === 'scenarios' && <Scenes />}
      {tab === 'travel' && <Travel />}
      {tab === 'hood' && <Inside />}
      {tab === 'signals' && <SignalDials />}
      {tab === 'log' && <Log />}
      <div className="h-8" />
    </Page>
  );
}
