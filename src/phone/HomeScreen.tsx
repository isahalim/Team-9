// The home screen: the widget (medium family) and the app icons.
// The widget is Today, at a glance: the plant and the same mood cards, on glass tinted by the mood she picked.
// It is interactive, as widgets have been since iOS 17: a card says how she is without opening the app.
// Nothing she has written ever shows here.

import type { ComponentType, ReactNode, SVGProps } from 'react';
import { Button, Glass } from 'konsta/react';
import { BagFill, CheckmarkCircleFill, FlameFill, PlayRectangleFill, RectangleStackFill } from 'framework7-icons/react';
import { TipArt } from '../apps/tend/TipArt';
import { PANE, paneOf } from '../apps/tend/shared';
import { ANOTHER, APP_NAME, CONFIRM_NO, CONFIRM_YES, DID_IT_HELP, MOOD_LABEL, NOT_FOR_ME, moodCards } from '../copy';
import { weekdayOf } from '../engine/clock';
import { PINK_BLOOM, plantOf } from '../engine/plant';
import { moodToday } from '../engine/status';
import { TIPS } from '../engine/tips';
import type { AppId, StateId, World } from '../engine/types';
import { MOOD, brightVars, lookOf } from '../mood';
import { useStore } from '../store/store';
import { countdown } from './Island';
import { WALLPAPER } from './LockScreen';

const LEAD = 'text-[17px] font-semibold leading-snug';

/** The widget's glass: pale where the plant sits, deepening into today's colour under the cards. */
const tinted = (soft: string) => ({ background: `linear-gradient(110deg, rgb(255 255 255 / 0.92) -30%, ${soft} 68%)` });
/** A mood on the widget: the app's card, small, with the same bright rim. Face and word start at the same height whether the word takes one line or two. */
const CHIP = 'h-16 flex-col justify-start gap-0.5 rounded-2xl px-0.5 pt-3 inset-ring inset-ring-white/60 transition-all duration-200 active:scale-[0.94]';

/** A row of answers, each as wide as the next. */
const Answers = ({ children }: { children: ReactNode }) => <div className="mt-3 flex gap-2">{children}</div>;

/** The widget with nothing to ask: the plant, and a card for each mood. One tap says how she is. */
function Glance({ world, mood }: { world: World; mood: StateId | null }) {
  const { ctx, profile, now } = world;
  const { log } = useStore.getState();
  const { stage } = plantOf(ctx, now);
  const cards = moodCards(profile.mode, profile.ageBand);
  return (
    <div className="flex items-center gap-2">
      <div className="flex w-[66px] shrink-0 flex-col items-center">
        <p className="tend-bob relative text-[44px] leading-none" aria-hidden="true">
          {stage.glyph}
          {ctx.pinkOn && <span className="absolute -right-2 -top-1 text-[16px]">{PINK_BLOOM}</span>}
        </p>
        <span className="tend-bob-shadow mt-1.5 h-1.5 w-8 rounded-[50%] bg-black opacity-25 blur-[2px]" />
        <p className="mt-1.5 whitespace-nowrap text-[11px] font-medium leading-none text-black/60">{stage.name}</p>
      </div>
      {/* Six cards sit three across. With "Warm" there are seven, four across. */}
      <div className={`grid min-w-0 flex-1 gap-1.5 ${cards.length > 6 ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {cards.map(({ state }) => (
          <Button
            key={state} tonal={state !== mood} colors={paneOf(MOOD[state])} aria-pressed={state === mood}
            className={`${CHIP} ${state === mood ? 'shadow-md shadow-primary/50' : ''}`} onClick={() => log('widget', state)}
          >
            <span className="text-[24px] leading-none" aria-hidden="true">{MOOD[state].emoji}</span>
            <span className="text-[10px] font-semibold leading-[11px]">{MOOD_LABEL[state]}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function MoodWidget() {
  const world = useStore((s) => s.world);
  const widget = useStore((s) => s.widget);
  const action = useStore((s) => s.action);
  const { pendingReply, tipStart, tipAnother, tipNotForMe, helped } = useStore.getState();
  const { ctx, now } = world;
  const { flow, message } = widget;
  const pending = ctx.pending;
  const mood = moodToday(ctx, now);
  // The mood she picked is the widget's accent, so the card she tapped fills with its own colour.
  const look = lookOf(mood);

  let body;
  if (message) {
    body = (
      <p className="flex items-center justify-center gap-2 text-[20px] font-semibold">
        <CheckmarkCircleFill className="text-[26px] text-primary" aria-hidden="true" />
        {message}
      </p>
    );
  } else if (flow) {
    const tip = TIPS[flow.tips[flow.index]];
    body = (
      <>
        <p className={LEAD}>{tip.text}</p>
        <Answers>
          <Button small rounded className="px-1" onClick={() => tipStart('widget')}>{tip.action.label}</Button>
          {flow.index + 1 < flow.tips.length && <Button small rounded tonal colors={PANE} className="px-1" onClick={() => tipAnother('widget')}>{ANOTHER}</Button>}
          <Button small rounded clear colors={PANE} className="px-1" onClick={() => tipNotForMe('widget')}>{NOT_FOR_ME}</Button>
        </Answers>
      </>
    );
  } else if (action) {
    body = (
      <>
        <div className="flex items-baseline justify-between gap-3">
          <p className={LEAD}>{TIPS[action.tipId].text.replace(/\?$/, '')}</p>
          <p className="text-[28px] font-semibold leading-none tabular-nums">{countdown(action.endsAt, now)}</p>
        </div>
        <TipArt tipId={action.tipId} progress={(now - action.startedAt) / (action.endsAt - action.startedAt)} size="compact" className="mt-3 text-primary" />
      </>
    );
  } else if (pending) {
    body = (
      <>
        <p className={LEAD}>{pending.text}</p>
        {pending.note && <p className="text-[13px] text-black/60">{pending.note}</p>}
        <Answers>
          {pending.replies.map((r) => (
            <Button key={r.id} small rounded tonal={pending.replies.length > 1} colors={PANE} className="px-1" onClick={() => pendingReply('widget', r.id)}>{r.label}</Button>
          ))}
        </Answers>
      </>
    );
  } else if (ctx.askHelped) {
    body = (
      <>
        <p className={LEAD}>{DID_IT_HELP}</p>
        <Answers>
          <Button small rounded tonal colors={PANE} className="px-1" onClick={() => helped(true)}>{CONFIRM_YES}</Button>
          <Button small rounded tonal colors={PANE} className="px-1" onClick={() => helped(false)}>{CONFIRM_NO}</Button>
        </Answers>
      </>
    );
  } else {
    body = <Glance world={world} mood={mood} />;
  }

  return (
    <div className="flex flex-col items-center gap-[6px]">
      {/* A still surface, not a control: its buttons take the presses. */}
      <Glass highlight={false} className={`${look.theme} flex min-h-[158px] w-[338px] flex-col justify-center rounded-3xl px-4 py-3 text-black`} style={{ ...tinted(look.soft), ...brightVars(look) }}>
        {body}
      </Glass>
      <span className="text-[12px] font-medium">{APP_NAME}</span>
    </div>
  );
}

type IconType = ComponentType<SVGProps<SVGSVGElement>>;
/** An icon is a symbol, or a system emoji (`glyph`). Calendar has neither: its icon is the date itself, as on a real phone. */
const APPS: { id: AppId; label: string; Icon?: IconType; glyph?: string; bg: string }[] = [
  { id: 'clips', label: 'Clips', Icon: PlayRectangleFill, bg: 'linear-gradient(#ff6b8a, #ff2d55)' },
  { id: 'feed', label: 'Feed', Icon: RectangleStackFill, bg: 'linear-gradient(#b98cf7, #7d4fe0)' },
  { id: 'shop', label: 'Shop', Icon: BagFill, bg: 'linear-gradient(#ffc04d, #ff9500)' },
  { id: 'eats', label: 'Eats', Icon: FlameFill, bg: 'linear-gradient(#ff8a5c, #e8502a)' },
  { id: 'calendar', label: 'Calendar', bg: '#ffffff' },
  // A seedling on the sea: the plant she grows, and nothing that says what the app is about.
  { id: 'tend', label: APP_NAME, glyph: '🌱', bg: 'linear-gradient(#d6f7ff, #6fd0f2 55%, #2f9fe0)' },
];
const WEEKDAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function HomeScreen() {
  const profile = useStore((s) => s.world.profile);
  const now = useStore((s) => s.world.now);
  const open = useStore((s) => s.open);
  return (
    <div className="absolute inset-0 flex flex-col items-center pt-[78px] text-white" style={{ background: WALLPAPER }}>
      {profile.setupDone && profile.surfaces.homeWidget && <MoodWidget />}
      <div className="mt-7 grid w-[338px] grid-cols-4 gap-y-6">
        {APPS.map(({ id, label, Icon, glyph, bg }) => (
          <button key={id} type="button" onClick={() => open(id)} className="flex cursor-pointer flex-col items-center gap-[6px]">
            <span className="flex h-[62px] w-[62px] items-center justify-center rounded-[15px] text-[32px] shadow-md" style={{ background: bg }}>
              {Icon ? <Icon /> : glyph ? <span className="text-[36px] leading-none drop-shadow-[0_2px_2px_rgb(0_0_0/0.2)]" aria-hidden="true">{glyph}</span> : (
                <span className="flex flex-col items-center leading-none">
                  <span className="text-[11px] font-semibold text-[#ff3b30]">{WEEKDAY[weekdayOf(now)]}</span>
                  <span className="mt-[2px] text-[32px] font-light text-black">{new Date(now).getUTCDate()}</span>
                </span>
              )}
            </span>
            <span className="text-[12px] font-medium">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
