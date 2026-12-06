// Today: how she feels, in one tap. The plant up top, a card for each mood, and under them one small thing at a time:
// the tip for the mood she picked, or a question the app is carrying. The mood she picks colours the whole app.
// It is inside the app, so the precise words are allowed.

import { useEffect, useState, type ReactNode } from 'react';
import {
  Actions, ActionsButton, ActionsGroup, ActionsLabel, Block, Button, Card, Glass, Link, List, ListInput, Navbar, Page, Progressbar, Sheet,
} from 'konsta/react';
import { MotionConfig, motion } from 'motion/react';
import { ANOTHER, CONFIRM_NO, CONFIRM_YES, DID_IT_HELP, DRIFT_Q, HEAVY_LINE, MOOD_LABEL, NOT_FOR_ME, moodCards } from '../../copy';
import { dayOf } from '../../engine/clock';
import { RULES } from '../../engine/config';
import { cycleDayOn } from '../../engine/cycle';
import { DAY1_CORRECT_DAYS, heavyStretch, quietDays } from '../../engine/personalContext';
import { PINK_BLOOM, plantOf } from '../../engine/plant';
import { isPaused } from '../../engine/rules';
import { moodToday, severeToday } from '../../engine/status';
import { TIPS } from '../../engine/tips';
import type { StateId, World } from '../../engine/types';
import { MOOD, brightVars } from '../../mood';
import { countdown } from '../../phone/Island';
import { useStore, type ActionRun, type TipFlow } from '../../store/store';
import { TipArt, tipArtFor } from './TipArt';
import { DAYS_AGO, NAV, PANE, paneOf } from './shared';

const LEAD = 'text-[17px] font-semibold leading-snug';
const CAPTION = 'text-[13px] text-black/55';

/** A mood card: a tall tile that gives a little under the thumb. */
const TILE = 'h-[104px] flex-col gap-1.5 rounded-[26px] px-1 transition-all duration-200 active:scale-[0.96]';
/** At rest it is one of those panes, with the rim and soft shadow the other glass has. */
const AT_REST = 'inset-ring inset-ring-white/60 shadow-[0_10px_30px_-12px_rgb(20_60_110/0.28)]';
/** Picked, it fills with its own colour and lifts: a little larger, a white ring, a glow underneath. */
const PICKED = 'scale-[1.04] ring-2 ring-white shadow-lg shadow-primary/50';
const BOUNCE = { type: 'spring', stiffness: 500, damping: 12 } as const;

const NOTE_FIELD = 'tend-note';

/** The plant: it grows as she uses the app, and never wilts. Days 1 to 5 put a small blossom beside it. */
function Plant({ world }: { world: World }) {
  const { ctx, now } = world;
  const { stage, next, progress } = plantOf(ctx, now);
  return (
    <>
      <div className="flex w-[92px] shrink-0 flex-col items-center">
        <p className="tend-bob relative text-[64px] leading-none" aria-hidden="true">
          {stage.glyph}
          {ctx.pinkOn && <span className="absolute -right-3 -top-1 text-[24px]">{PINK_BLOOM}</span>}
        </p>
        <span className="tend-bob-shadow mt-2 h-2 w-12 rounded-[50%] bg-black opacity-25 blur-[3px]" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[20px] font-semibold leading-tight">{stage.name}</p>
        <Progressbar className="mt-3" progress={progress} />
        {next && <p className={`${CAPTION} mt-2 text-end`}>{next.name}</p>}
      </div>
    </>
  );
}

/** A timed tip while it runs: its moving picture across the whole panel, what it is, and the time left. */
function Timer({ run, now }: { run: ActionRun; now: number }) {
  // The wave and the footprints leave the top of the picture clear for one line. The sunflower stands in the middle, so its words keep to the left of it.
  const centred = tipArtFor(run.tipId) === 'sun';
  return (
    <>
      <div className="absolute inset-x-0 bottom-0">
        <TipArt tipId={run.tipId} progress={(now - run.startedAt) / (run.endsAt - run.startedAt)} size="full" className="text-primary" />
      </div>
      <p className={`absolute left-5 top-3 text-[15px] font-semibold leading-tight ${centred ? 'w-[104px]' : 'right-5'}`}>{TIPS[run.tipId].text.replace(/\?$/, '')}</p>
      <p className="absolute bottom-3 right-5 text-[34px] font-semibold leading-none tabular-nums">{countdown(run.endsAt, now)}</p>
    </>
  );
}

/** One mood, one tap. The wrapper carries the mood's own colour, so the filled card is that colour whatever the rest of the app is. */
function MoodCard({ state, picked, onTap }: { state: StateId; picked: boolean; onTap: () => void }) {
  const look = MOOD[state];
  return (
    <div className={look.theme} style={brightVars(look)}>
      <Button tonal={!picked} colors={paneOf(look)} aria-pressed={picked} className={`${TILE} ${picked ? PICKED : AT_REST}`} onClick={onTap}>
        <motion.span
          aria-hidden="true" className="text-[40px] leading-none drop-shadow-[0_4px_5px_rgb(0_0_0/0.18)]"
          initial={false} animate={{ scale: picked ? 1.15 : 1 }} transition={BOUNCE}
        >
          {look.emoji}
        </motion.span>
        <span className="text-[13px] font-semibold leading-tight">{MOOD_LABEL[state]}</span>
      </Button>
    </div>
  );
}

/** A row of answers, each as wide as the next. */
const Answers = ({ children }: { children: ReactNode }) => <div className="mt-3 flex gap-2">{children}</div>;

/** The tip for the mood she picked: one line, and its one action. An ache can also be marked as severe, once. */
function TipOffer({ flow, severe }: { flow: TipFlow; severe: boolean }) {
  const { log, tipStart, tipAnother, tipNotForMe } = useStore.getState();
  const tip = TIPS[flow.tips[flow.index]];
  return (
    <>
      <div className="flex items-start gap-2">
        <p className={`${LEAD} min-w-0 flex-1`}>{tip.text}</p>
        {flow.state === 'achy' && (
          <Button
            inline small rounded clear={!severe} tonal={severe} colors={PANE} aria-pressed={severe} className="-me-1 -mt-0.5 shrink-0 px-3"
            onClick={() => { if (!severe) log('app', 'achy', true); }}
          >
            Severe
          </Button>
        )}
      </div>
      <Answers>
        <Button rounded className="px-1" onClick={() => tipStart('app')}>{tip.action.label}</Button>
        {flow.index + 1 < flow.tips.length && <Button rounded tonal colors={PANE} className="px-1" onClick={() => tipAnother('app')}>{ANOTHER}</Button>}
        <Button rounded clear colors={PANE} className="px-1" onClick={() => tipNotForMe('app')}>{NOT_FOR_ME}</Button>
      </Answers>
    </>
  );
}

/** What the card carries when no tip is open: a few words, and the answers to tap. */
interface Ask { text: string; note?: string; replies: { label: string; go: () => void }[] }

/** The first of these that applies, and only that one: paused, a carried question, a long silence, a tip to rate, a cycle that stopped being predictable. */
function askOf({ ctx, profile, now }: World): Ask | null {
  const { pause, pendingReply, drift, helped, setMode } = useStore.getState();
  if (isPaused(profile, now)) return { text: 'Paused', replies: [{ label: 'Resume', go: () => pause('resume') }] };
  const { pending } = ctx;
  if (pending) {
    return { text: pending.text, note: pending.note, replies: pending.replies.map((r) => ({ label: r.label, go: () => pendingReply('app', r.id) })) };
  }
  if (quietDays(ctx, now) >= RULES.quietSilentDays && !ctx.drift.asked) {
    return { text: DRIFT_Q, replies: [{ label: 'Quieter', go: () => drift('quieter') }, { label: 'Pause', go: () => drift('pause') }, { label: 'Keep', go: () => drift('keep') }] };
  }
  const rated = ctx.askHelped ? TIPS[ctx.askHelped] : undefined;
  if (rated) return { text: DID_IT_HELP, note: rated.name, replies: [{ label: CONFIRM_YES, go: () => helped(true) }, { label: CONFIRM_NO, go: () => helped(false) }] };
  if (profile.mode === 'cycle' && ctx.day1Ask.irregularCount >= 2) {
    return { text: 'Hard to predict lately', replies: [{ label: 'Follow how I feel', go: () => setMode('symptom') }] };
  }
  return null;
}

/** One thing at a time under the cards: the tip for her mood first, else whatever the app is carrying, else nothing. */
function Context({ world, flow }: { world: World; flow: TipFlow | null }) {
  const ask = flow ? null : askOf(world);
  if (!flow && !ask) return null;
  return (
    <Card className="my-3" contentWrapPadding="p-4">
      {flow && <TipOffer flow={flow} severe={severeToday(world.ctx, world.now)} />}
      {ask && (
        <>
          <p className={LEAD}>{ask.text}</p>
          {ask.note && <p className={CAPTION}>{ask.note}</p>}
          <Answers>
            {ask.replies.map((r) => <Button key={r.label} rounded tonal colors={PANE} className="px-1" onClick={r.go}>{r.label}</Button>)}
          </Answers>
        </>
      )}
    </Card>
  );
}

/** The "write it out" tip: a few lines of her own, kept on the phone with her other responses. */
function NoteSheet() {
  const note = useStore((s) => s.tend.note);
  const { saveNote, cancelNote } = useStore.getState();
  const [text, setText] = useState('');

  // The field is ready to type in as the sheet comes up, and empty again once it has gone.
  useEffect(() => {
    if (!note) return;
    document.getElementById(NOTE_FIELD)?.focus({ preventScroll: true });
    return () => setText('');
  }, [note]);

  return (
    <Sheet opened={note !== null} onBackdropClick={cancelNote}>
      <div className="max-h-[680px] overflow-y-auto pb-safe">
        <List strong inset>
          <ListInput
            type="textarea" inputId={NOTE_FIELD} inputClassName="h-28 resize-none"
            placeholder={note ? TIPS[note.tipId].text : undefined} value={text} onChange={(e) => setText(e.target.value)}
          />
        </List>
        <Block className="space-y-2">
          <Button large rounded disabled={!text.trim()} onClick={() => saveNote(text)}>Save</Button>
          <Button large rounded clear onClick={cancelNote}>Cancel</Button>
        </Block>
      </div>
    </Sheet>
  );
}

export function Today() {
  const world = useStore((s) => s.world);
  const flow = useStore((s) => s.tend.flow);
  const action = useStore((s) => s.action);
  const { log, day1, correctDay1 } = useStore.getState();
  const [menu, setMenu] = useState(false);
  const { ctx, profile, now } = world;
  const mood = moodToday(ctx, now);
  const day = dayOf(now, ctx.installedAt);
  const cd = cycleDayOn(day, ctx.day1s);
  const lastStart = cd === null ? null : day - cd + 1;
  // A start in the last few days can be moved; after that, the next one can be marked.
  const correcting = cd !== null && cd - 1 <= DAY1_CORRECT_DAYS;
  const pick = (go: () => void) => { setMenu(false); go(); };
  // Her own card again, while its tip is still open, says nothing new.
  const tap = (state: StateId) => { if (state !== mood || flow?.state !== state) log('app', state); };

  return (
    <Page className="pb-32">
      <Navbar
        colors={NAV} title="Today" subtitle={profile.mode === 'cycle' && cd !== null ? `Cycle day ${cd}` : undefined}
        right={<Link onClick={() => setMenu(true)}>Day 1</Link>}
      />

      {/* A still surface, not a control: no press highlight, and a finger on it scrolls the page. */}
      <Glass highlight={false} className="relative mx-4 mt-3 flex h-[132px] touch-auto items-center gap-4 overflow-hidden rounded-[32px] px-5">
        {action ? <Timer run={action} now={now} /> : <Plant world={world} />}
      </Glass>

      <MotionConfig reducedMotion="user">
        <div className="mt-3 grid grid-cols-3 gap-2.5 px-4">
          {moodCards(profile.mode, profile.ageBand).map((c) => (
            <MoodCard key={c.state} state={c.state} picked={c.state === mood} onTap={() => tap(c.state)} />
          ))}
        </div>
      </MotionConfig>

      <Context world={world} flow={flow} />
      {heavyStretch(ctx, now) && (
        <Card className="my-3" contentWrapPadding="p-4">
          <p className="text-[15px] leading-snug text-black/70">{HEAVY_LINE}</p>
        </Card>
      )}

      <Actions opened={menu} onBackdropClick={() => setMenu(false)}>
        <ActionsGroup>
          <ActionsLabel>{correcting ? 'Day 1 was really' : 'Day 1 was'}</ActionsLabel>
          {DAYS_AGO.map((label, ago) => (correcting && lastStart === day - ago ? null : (
            <ActionsButton key={label} onClick={() => pick(() => (correcting ? correctDay1(ago) : day1('app', ago)))}>{label}</ActionsButton>
          )))}
        </ActionsGroup>
        <ActionsGroup>
          <ActionsButton bold onClick={() => setMenu(false)}>Cancel</ActionsButton>
        </ActionsGroup>
      </Actions>
      <NoteSheet />
    </Page>
  );
}
