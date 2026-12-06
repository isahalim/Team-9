// F7 Patterns: charts first, a few words each. Each mood keeps the colour it has everywhere else in the app. Where she is in her cycle, what shows up when, how the nights went,
// what helps, and "Next week" with a switch per item. All of it is computed on the phone.
// It is inside the app, so the precise words are allowed.

import { useEffect, useState } from 'react';
import { Block, BlockTitle, Button, Card, Chip, List, ListItem, Navbar, Page, Progressbar, Segmented, SegmentedButton, Sheet, Toggle } from 'konsta/react';
import { ArrowDownRight, ArrowUpRight, CheckmarkCircleFill } from 'framework7-icons/react';
import { MOOD_LABEL } from '../../copy';
import { cycleMap, cycleStats, historyReport, lanes, nightly, tipBars, weekly, type Cluster } from '../../engine/patterns';
import type { World } from '../../engine/types';
import { MOOD } from '../../mood';
import { useStore } from '../../store/store';
import { Bars, HeatKey, HeatRows, Ring } from './charts';
import { NAV } from './shared';

const TITLE = 'text-[15px] font-semibold';
const CAPTION = 'text-[13px] text-black/55';

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const seen = (c: Cluster) => (c.cycles === 1 ? 'seen once' : c.cycles === 2 ? 'twice now' : `${c.cycles} cycles running`);
const around = (c: Cluster) => (c.from === c.to ? `day ${c.from}` : `days ${c.from} to ${c.to}`);

/** Where she is in her cycle: one ring, and the three numbers beside it. */
function CycleCard({ world }: { world: World }) {
  const cs = cycleStats(world);
  const next = cs.nextIn === null ? null : cs.nextIn > 1 ? `in ${days(cs.nextIn)}` : cs.nextIn === 1 ? 'tomorrow' : cs.nextIn === 0 ? 'today' : `due ${days(-cs.nextIn)} ago`;
  return (
    <Card contentWrapPadding="p-4">
      <div className="flex items-center gap-5">
        <Ring progress={cs.cycleDay === null ? 0 : cs.cycleDay / cs.length}>
          <span className={CAPTION}>Day</span>
          <span className="text-[48px] font-semibold leading-none">{cs.cycleDay ?? '–'}</span>
          <span className={CAPTION}>of ~{cs.length}</span>
        </Ring>
        <div className="min-w-0 flex-1 space-y-3">
          {cs.phase && <Chip className="font-medium">{cs.phase}</Chip>}
          {next && (
            <div>
              <p className={CAPTION}>Next period</p>
              <p className="text-[20px] font-semibold leading-tight">{next}</p>
            </div>
          )}
          <div>
            <p className={CAPTION}>Cycles on record</p>
            <p className="flex items-center gap-2 text-[20px] font-semibold leading-tight">
              {cs.starts}
              {cs.regular !== null && (
                <span className="flex items-center gap-1 text-[13px] font-medium text-black/70">
                  {cs.regular && <CheckmarkCircleFill className="text-[15px] text-green-600" />}
                  {cs.regular ? 'Regular' : 'Varies'}
                </span>
              )}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** What shows up when, over the days of the cycle. Darker where it has shown up in more cycles. */
function MapCard({ world }: { world: World }) {
  const map = cycleMap(world);
  const ticks = [];
  for (let d = 1; d <= map.length; d += 7) ticks.push({ at: d, label: String(d) });
  return (
    <Card contentWrapPadding="p-4">
      <p className={`${TITLE} mb-3`}>Across your cycle</p>
      {map.rows.length ? (
        <>
          <HeatRows
            columns={map.length} band={5} rule={map.today} ticks={ticks}
            rows={map.rows.map((r) => ({ label: `${MOOD[r.state].emoji} ${MOOD_LABEL[r.state]}`, theme: MOOD[r.state].theme, cells: r.cells, title: (d, n) => `${MOOD_LABEL[r.state]}, day ${d}: ${n} cycle${n === 1 ? '' : 's'}` }))}
          />
          <HeatKey band="Period" unit="cycles" />
          {map.finding && (
            <p className="mt-3 flex items-center gap-2 text-[15px]">
              <span aria-hidden="true">{MOOD[map.finding.state].emoji}</span>
              <span><span className="font-semibold">{MOOD_LABEL[map.finding.state]}</span> around {around(map.finding)} · {seen(map.finding)}</span>
            </p>
          )}
        </>
      ) : <p className={CAPTION}>Nothing yet</p>}
    </Card>
  );
}

/** Symptom-led mode: no cycle, so the same rows run over the last two weeks instead. */
function LanesCard({ world }: { world: World }) {
  const l = lanes(world);
  return (
    <Card contentWrapPadding="p-4">
      <p className={`${TITLE} mb-3`}>Last 14 days</p>
      {l.rows.length ? (
        <HeatRows
          columns={l.days.length}
          ticks={l.days.map((d, i) => ({ at: i + 1, label: d.label, strong: d.today }))}
          rows={l.rows.map((r) => ({ label: `${MOOD[r.state].emoji} ${MOOD_LABEL[r.state]}`, theme: MOOD[r.state].theme, cells: r.cells.map((n) => (n ? 3 : 0)), title: (c) => `${MOOD_LABEL[r.state]}, ${l.days[c - 1].date}` }))}
        />
      ) : <p className={CAPTION}>Nothing yet</p>}
    </Card>
  );
}

interface Measure { key: 'sleepHours' | 'lateScrollMin'; title: string; unit: string; upIsGood: boolean; least: number; step: number; format: (v: number) => string }
const SLEEP: Measure = { key: 'sleepHours', title: 'Sleep', unit: 'h', upIsGood: true, least: 9, step: 1, format: (v) => v.toFixed(1) };
const LATE: Measure = { key: 'lateScrollMin', title: 'Scrolling after 23:00', unit: 'min', upIsGood: false, least: 30, step: 15, format: (v) => String(Math.round(v)) };

/** One measure, night by night: the average up top, the change against the stretch before, and a bar a night. */
function NightCard({ world, m, span }: { world: World; m: Measure; span: number }) {
  const [picked, setPicked] = useState<number | null>(null);
  const s = nightly(world, m.key, span);
  const values = s.nights.map((n) => n.value ?? 0);
  const top = Math.max(m.least, Math.ceil(Math.max(...values) / m.step) * m.step);
  const one = picked === null ? null : s.nights[picked];
  const shown = one ? one.value : s.mean;
  const change = s.mean !== null && s.before !== null ? s.mean - s.before : null;
  const moved = change !== null && Number(m.format(Math.abs(change))) > 0;
  const good = change !== null && change > 0 === m.upIsGood;
  return (
    <Card contentWrapPadding="p-4">
      <div className="flex items-baseline justify-between">
        <p className={TITLE}>{m.title}</p>
        <p className={CAPTION}>{one ? one.date : 'Average'}</p>
      </div>
      <p className="mt-1 flex items-baseline gap-1">
        <span className="text-[34px] font-semibold leading-none">{shown === null ? '–' : m.format(shown)}</span>
        <span className={CAPTION}>{m.unit}</span>
        {!one && moved && (
          <span className={`ms-2 flex items-center gap-1 ${CAPTION}`}>
            {change! > 0 ? <ArrowUpRight className={good ? 'text-green-600' : 'text-orange-500'} /> : <ArrowDownRight className={good ? 'text-green-600' : 'text-orange-500'} />}
            {m.format(Math.abs(change!))} {m.unit} {change! > 0 ? 'more' : 'less'} than the {span === 7 ? 'week' : 'four weeks'} before
          </span>
        )}
      </p>
      <div className="mt-3">
        <Bars
          bars={s.nights.map((n) => ({ label: n.label, strong: n.today, value: n.value, title: `${n.date}: ${n.value === null ? 'nothing measured' : `${m.format(n.value)} ${m.unit}`}` }))}
          mean={s.mean} top={top} selected={picked} onSelect={setPicked} format={m.format}
          label={`${m.title}, last ${span} nights${s.mean === null ? '' : `: ${m.format(s.mean)} ${m.unit} on average`}`}
        />
      </div>
    </Card>
  );
}

/** The tips she has taken, and how often each was followed by a good outcome. */
function TipsCard({ world }: { world: World }) {
  const tips = tipBars(world.ctx);
  if (!tips.length) return null;
  return (
    <Card contentWrapPadding="p-4">
      <p className={`${TITLE} mb-3`}>What helps</p>
      <div className="space-y-3">
        {tips.map((t) => (
          <div key={t.id}>
            <div className="mb-1 flex items-baseline justify-between">
              <span className="text-[15px]">{t.name}</span>
              <span className={`${CAPTION} tabular-nums`}>{t.helped} of {t.started}</span>
            </div>
            <Progressbar progress={t.started ? t.helped / t.started : 0} />
          </div>
        ))}
      </div>
    </Card>
  );
}

export function Patterns() {
  const world = useStore((s) => s.world);
  const { seeWeekly, veto } = useStore.getState();
  const [span, setSpan] = useState(7);
  const [reportOpen, setReportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const cycleMode = world.profile.mode === 'cycle';
  const wk = weekly(world);
  const report = historyReport(world);

  // Opening this screen is what "she opened her weekly patterns" means.
  useEffect(() => { if (wk.fresh) seeWeekly(); }, [wk.fresh, seeWeekly]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(report.text); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <Page className="pb-32">
      <Navbar colors={NAV} title="Patterns" />

      {cycleMode && <CycleCard world={world} />}
      {cycleMode ? <MapCard world={world} /> : <LanesCard world={world} />}

      <Block className="my-4!">
        <Segmented strong>
          <SegmentedButton active={span === 7} onClick={() => setSpan(7)}>Week</SegmentedButton>
          <SegmentedButton active={span === 28} onClick={() => setSpan(28)}>Month</SegmentedButton>
        </Segmented>
      </Block>
      <NightCard key={`sleep${span}`} world={world} m={SLEEP} span={span} />
      <NightCard key={`late${span}`} world={world} m={LATE} span={span} />

      <TipsCard world={world} />

      <BlockTitle>Next week</BlockTitle>
      <List strong inset dividers>
        {wk.plan.map((p) => (p.veto !== null ? (
          <ListItem key={p.id} label title={p.text} after={<Toggle component="div" checked={!p.vetoed} onChange={() => veto(p.veto!, !p.vetoed)} />} />
        ) : (
          <ListItem key={p.id} title={p.text} />
        )))}
      </List>

      <List strong inset>
        {report.ready ? (
          <ListItem link title="History for a doctor" onClick={() => { setCopied(false); setReportOpen(true); }} />
        ) : (
          <ListItem title="History for a doctor" after={cycleMode ? 'After 3 cycles' : 'After 2 months'} />
        )}
      </List>

      <Sheet opened={reportOpen} onBackdropClick={() => setReportOpen(false)}>
        <div className="max-h-[680px] overflow-y-auto pb-safe">
          <BlockTitle>Your history</BlockTitle>
          <List strong inset dividers>
            {report.rows.map((r) => <ListItem key={r.label} header={r.label} title={<span className="font-normal">{r.value}</span>} />)}
          </List>
          <Block className="space-y-2">
            <Button large rounded onClick={copy}>{copied ? 'Copied' : 'Copy as text'}</Button>
            <Button large rounded clear onClick={() => setReportOpen(false)}>Close</Button>
          </Block>
        </div>
      </Sheet>
    </Page>
  );
}
