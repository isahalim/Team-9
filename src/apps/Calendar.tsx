// Stand-in for Apple Calendar: the month, with Tend's two calendars among hers.
// A day Tend wrote on carries a small bar in that calendar's colour: deeper for how she felt, paler for a day ahead. Her own events are grey dots.
// Apple Calendar colours by calendar and draws every entry the same way, so nothing here is drawn specially for Tend.
// The UI library has no month grid, so it is a plain grid laid out as Apple Calendar's. Every tap target in it is the library's Link.
// What Tend writes here is decided and worded in engine/calendar.ts: other people see a calendar.

import { useState, type CSSProperties } from 'react';
import { Block, BlockTitle, Button, Checkbox, Link, List, ListItem, Navbar, Page, Sheet, Toolbar } from 'konsta/react';
import { ChevronLeft, ChevronRight } from 'framework7-icons/react';
import { APP_NAME } from '../copy';
import { CALENDARS, calendarEntries, monthOf, type CalEntry, type CalendarName } from '../engine/calendar';
import { MIN, at, dayOf, fmtDate, fmtTime } from '../engine/clock';
import { useStore } from '../store/store';

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
/** Marks under a date, at most. */
const MARKS = 3;

/** The library's colours, moved to Apple Calendar's: a white bar with red controls, black dates, a grouped sheet. */
const BAR = { bgIos: 'bg-ios-light-surface-1' };
const RED = { navbarTextIos: 'text-primary', toolbarTextIos: 'text-primary' };
const INK = { textIos: 'text-black' };
const GROUPED = { bgIos: 'bg-ios-light-surface' };
const QUIET = { primaryTextIos: 'text-black/40' };

type Look = 'today' | 'picked' | 'weekend' | 'plain' | 'outside';
const NUMBER: Record<Look, string> = {
  today: 'bg-primary font-semibold text-white',
  picked: 'bg-black font-semibold text-white',
  weekend: 'text-black/50',
  plain: '',
  outside: 'text-black/25',
};

const isPill = (e: CalEntry) => e.kind === 'felt' || e.kind === 'ahead';

/** One day of the grid: the date, then Tend's pill, then a dot for each timed event. */
function DayCell({ time, look, selected, entries, onPick }: { time: number; look: Look; selected: boolean; entries: CalEntry[]; onPick: () => void }) {
  const pills = entries.filter(isPill).slice(0, MARKS);
  const dots = entries.filter((e) => !isPill(e)).slice(0, MARKS - pills.length);
  const label = entries.length ? `${fmtDate(time)}, ${entries.length} ${entries.length === 1 ? 'event' : 'events'}` : fmtDate(time);
  return (
    <Link
      component="button" type="button" colors={INK} className="h-14 w-full flex-col justify-start gap-[3px] pt-1"
      aria-label={label} aria-current={look === 'today' ? 'date' : undefined} aria-pressed={selected} onClick={onPick}
    >
      <span className={`flex h-8 w-8 items-center justify-center rounded-full text-[19px] leading-none ${NUMBER[look]}`}>{new Date(time).getUTCDate()}</span>
      <span className={`flex flex-col items-center gap-[3px] ${look === 'outside' ? 'opacity-35' : ''}`} aria-hidden="true">
        <span className="flex h-[7px] gap-[3px]">
          {pills.map((e) => <span key={e.kind} className="h-[7px] w-6 rounded-full" style={{ background: e.hex }} />)}
        </span>
        <span className="flex h-[5px] gap-[3px]">
          {dots.map((e, i) => <span key={i} className="h-[5px] w-[5px] rounded-full bg-black/25" style={e.kind === 'hers' ? undefined : { background: e.hex }} />)}
        </span>
      </span>
    </Link>
  );
}

/** The right-hand side of a row: "all-day", or the start over the end as Apple Calendar stacks them. */
function When({ entry }: { entry: CalEntry }) {
  if (entry.start === undefined || entry.end === undefined) return <>all-day</>;
  return (
    <span className="flex flex-col items-end text-[15px] leading-5 tabular-nums">
      <span className="text-black">{fmtTime(entry.start * MIN)}</span>
      <span>{fmtTime(entry.end * MIN)}</span>
    </span>
  );
}

/** One entry of the selected day, behind the bar of its calendar's colour. Tend's open a sheet. */
function EntryRow({ entry, onOpen }: { entry: CalEntry; onOpen?: () => void }) {
  return (
    <ListItem
      link={!!onOpen} chevron={false} mediaClassName="self-stretch me-3"
      media={<span className="w-1 rounded-full" style={{ background: entry.hex }} />}
      title={entry.title}
      after={<When entry={entry} />}
      onClick={onOpen}
    />
  );
}

/** The library's checkbox takes the accent colour, so a calendar's own colour is handed to it as the accent. */
const accent = (hex: string) => ({ '--color-primary': hex }) as CSSProperties;

export function Calendar() {
  const world = useStore((s) => s.world);
  // Until she taps a day the selection follows today. The month on screen is always the selected day's.
  const [picked, setPicked] = useState<number | null>(null);
  // The sheet keeps its entry while it slides away.
  const [sheet, setSheet] = useState<{ entry: CalEntry | null; opened: boolean }>({ entry: null, opened: false });
  // The calendars she has unticked, as in Apple Calendar's own list. Tend's two can be hidden like any other.
  const [listing, setListing] = useState(false);
  const [hidden, setHidden] = useState<CalendarName[]>([]);

  const { installedAt } = world.ctx;
  const today = dayOf(world.now, installedAt);
  const selected = picked ?? today;
  const month = monthOf(selected, installedAt);
  const entries = calendarEntries(world, month.from, month.from + month.weeks * 7 - 1).filter((e) => !hidden.includes(e.calendar));
  const on = (day: number) => entries.filter((e) => e.day === day);
  const shown = on(selected);
  const timeOf = (day: number) => at(day, 0, 0, installedAt);

  const pick = (day: number) => setPicked(day === today ? null : day);
  // Another month opens on its 1st, or on today when it is this month.
  const turn = (shift: number) => {
    const next = monthOf(selected, installedAt, shift);
    pick(today >= next.first && today < next.first + next.days ? today : next.first);
  };
  const close = () => setSheet((s) => ({ ...s, opened: false }));
  const tick = (name: CalendarName) => setHidden((h) => (h.includes(name) ? h.filter((x) => x !== name) : [...h, name]));

  const lookOf = (day: number): Look => {
    if (day < month.first || day >= month.first + month.days) return 'outside';
    if (day === today) return 'today';
    if (day === selected) return 'picked';
    return (day - month.from) % 7 === 0 || (day - month.from) % 7 === 6 ? 'weekend' : 'plain';
  };

  return (
    <Page className="k-color-brand-cal flex flex-col overflow-hidden">
      <div className="hairline-b relative shrink-0 bg-ios-light-surface-1">
        <Navbar
          large title={month.label} colors={BAR}
          left={(
            <>
              <Link iconOnly component="button" type="button" colors={RED} aria-label="Previous month" onClick={() => turn(-1)}><ChevronLeft className="text-[20px]" /></Link>
              <Link iconOnly component="button" type="button" colors={RED} aria-label="Next month" onClick={() => turn(1)}><ChevronRight className="text-[20px]" /></Link>
            </>
          )}
          right={<Link component="button" type="button" colors={RED} onClick={() => setPicked(null)}>Today</Link>}
        />
        <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-black/50" aria-hidden="true">
          {INITIALS.map((letter, i) => <span key={i} className={i === 0 || i === 6 ? 'text-black/30' : ''}>{letter}</span>)}
        </div>
        {Array.from({ length: month.weeks }, (_, week) => (
          <div key={week} className="hairline-t relative grid grid-cols-7">
            {Array.from({ length: 7 }, (_, weekday) => {
              const day = month.from + week * 7 + weekday;
              return <DayCell key={day} time={timeOf(day)} look={lookOf(day)} selected={day === selected} entries={on(day)} onPick={() => pick(day)} />;
            })}
          </div>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-safe">
        <BlockTitle className="mt-5">{fmtDate(timeOf(selected))}</BlockTitle>
        <List strong inset dividers>
          {shown.map((e) => (
            <EntryRow key={`${e.kind} ${e.title} ${e.start ?? ''}`} entry={e} onOpen={e.kind !== 'hers' ? () => setSheet({ entry: e, opened: true }) : undefined} />
          ))}
          {!shown.length && <ListItem title="No events" colors={QUIET} />}
        </List>
      </div>

      {/* The library's bar floats over the page and fades in above itself; Apple Calendar's is a solid bar, so its background ends at its own edge. */}
      <Toolbar colors={BAR} className="hairline-t shrink-0" bgClassName="h-full!" innerClassName="justify-center!">
        <Link component="button" type="button" colors={RED} onClick={() => setListing(true)}>Calendars</Link>
      </Toolbar>

      <Sheet opened={sheet.opened} onBackdropClick={close} colors={GROUPED}>
        <div className="max-h-[680px] overflow-y-auto pb-safe">
          {sheet.entry && (
            <>
              <BlockTitle large>{sheet.entry.title}</BlockTitle>
              <List strong inset dividers>
                <ListItem title={fmtDate(timeOf(sheet.entry.day))} after={<When entry={sheet.entry} />} />
                <ListItem title="Calendar" after={<><span className="h-2.5 w-2.5 rounded-full" style={{ background: sheet.entry.hex }} />{sheet.entry.calendar}</>} />
                {sheet.entry.note && <ListItem header="Notes" title={sheet.entry.note} />}
              </List>
              <Block className="space-y-2">
                <div className="k-color-brand-tend"><Button large rounded onClick={() => useStore.getState().open('tend')}>Open {APP_NAME}</Button></div>
                <Button large rounded clear onClick={close}>Close</Button>
              </Block>
            </>
          )}
        </div>
      </Sheet>

      <Sheet opened={listing} onBackdropClick={() => setListing(false)} colors={GROUPED}>
        <div className="pb-safe">
          <BlockTitle large>Calendars</BlockTitle>
          <List strong inset dividers>
            {CALENDARS.map((c) => (
              <ListItem
                key={c.name} label title={c.name}
                media={<span className="flex" style={accent(c.hex)}><Checkbox component="div" checked={!hidden.includes(c.name)} onChange={() => tick(c.name)} /></span>}
              />
            ))}
          </List>
          <Block><Button large rounded clear onClick={() => setListing(false)}>Done</Button></Block>
        </div>
      </Sheet>
    </Page>
  );
}
