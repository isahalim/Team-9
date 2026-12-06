// Her responses over time, read back in a sheet over Profile: what she was asked and what she answered.
// A record, not a conversation: nothing can be typed here. Tend's lines sit on the left and hers on the right,
// each run under a small name. A filled bubble is always a mood, in that mood's colour.
// It is inside the app, so her own words are safe to show.

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Block, BlockTitle, Link, Message, Messages, MessagesTitle, Segmented, SegmentedButton, Sheet } from 'konsta/react';
import { APP_NAME } from '../../copy';
import { DAY, fmtShortDate, fmtTime, startOfDay } from '../../engine/clock';
import { herLines, record, type Filter } from '../../engine/responses';
import type { ChatLine } from '../../engine/types';
import { BRIGHT_BUBBLE, MOOD, brightVars } from '../../mood';
import { useStore } from '../../store/store';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'moods', label: 'Moods' },
  { id: 'notes', label: 'Notes' },
];

const QUIET = 'text-black/55';
/** Tend's lines: the paler glass the sheet's own lists are made of. */
const TEND = { messageNameIos: QUIET, bubbleReceivedIos: 'bg-ios-light-surface-1' };
/** A line that settled a mood keeps the library's filled bubble, which takes that mood's colour. Her name sits on her side. */
const MOODED = { messageNameIos: `${QUIET} me-4 text-end` };
/** The yellows fill brightly, under a dark label: the same card she tapped. */
const MOODED_BRIGHT = { ...MOODED, ...BRIGHT_BUBBLE };
/** Her other lines are only tinted, so a filled bubble always means a mood. */
const PLAIN = { ...MOODED, messageSent: 'text-black', bubbleSentIos: 'bg-primary/20' };

const dayLabel = (t: number, today: number) => {
  const ago = (today - startOfDay(t)) / DAY;
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : fmtShortDate(t);
};

/** A small centred line among the bubbles: a time stamp, or the one line that stands in for an empty record. */
const Caption = ({ children }: { children: ReactNode }) => (
  <MessagesTitle><span className={`block py-1.5 ${QUIET}`}>{children}</span></MessagesTitle>
);

/** One line as a bubble. `named` puts who said it above: the first bubble of a run. */
function Line({ line, named }: { line: ChatLine; named: boolean }) {
  const hers = line.from === 'her';
  const look = line.mood ? MOOD[line.mood] : null;
  return (
    <Message
      type={hers ? 'sent' : 'received'}
      name={named ? (hers ? 'You' : APP_NAME) : undefined}
      className={look?.theme}
      style={look ? brightVars(look) : undefined}
      colors={!hers ? TEND : !look ? PLAIN : look.bright ? MOODED_BRIGHT : MOODED}
      text={<span className="whitespace-pre-line">{look && <span aria-hidden="true">{look.emoji} </span>}{line.text}</span>}
    />
  );
}

export function Responses({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const thread = useStore((s) => s.world.ctx.thread);
  const today = useStore((s) => startOfDay(s.world.now));
  const [filter, setFilter] = useState<Filter>('all');
  const scroller = useRef<HTMLDivElement>(null);
  const entries = record(thread, filter);
  const lines = entries.flatMap((e) => e.lines);
  const said = herLines(lines);

  // It opens on the newest entry, and goes back there when the filter changes or a new line comes in.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (opened && el) el.scrollTop = el.scrollHeight;
  }, [opened, filter, lines.length]);

  return (
    <Sheet opened={opened} onBackdropClick={onClose} className="flex h-3/5 flex-col">
      <div className="shrink-0">
        <BlockTitle className="mt-5!">
          <span>Responses{said > 0 && <span className="ms-1.5 font-normal">{said}</span>}</span>
          <Link component="button" className="-my-2 py-2 ps-4" onClick={onClose}>Done</Link>
        </BlockTitle>
        <Block className="mb-2!">
          <Segmented strong>
            {FILTERS.map((f) => <SegmentedButton key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</SegmentedButton>)}
          </Segmented>
        </Block>
      </div>
      {/* The library leaves room under its messages for a text field. There is none here, so that room is taken back. */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 *:mb-0!">
        <Messages>
          {entries.map((e, i) => (
            <Fragment key={i}>
              <Caption><span className="font-semibold">{dayLabel(e.t, today)}</span> {fmtTime(e.t)}</Caption>
              {e.lines.map((l, j) => <Line key={j} line={l} named={j === 0 || e.lines[j - 1].from !== l.from} />)}
            </Fragment>
          ))}
          {!entries.length && <Caption>Nothing yet</Caption>}
        </Messages>
      </div>
      <p className={`shrink-0 pb-safe pt-1 text-center text-xs ${QUIET}`}>Kept on this phone</p>
    </Sheet>
  );
}
