// The Dynamic Island, laid out like a Live Activity: a compact leading and trailing glyph while it rests,
// and an expanded view with the question at the centre and its replies along the bottom.
// The pill itself is hardware. Everything inside it is a standard button or plain text.

import type { ReactNode } from 'react';
import { Button } from 'konsta/react';
import { motion } from 'motion/react';
import { BubbleLeftFill, CheckmarkCircleFill, Timer } from 'framework7-icons/react';
import { TipArt } from '../apps/tend/TipArt';
import { ANOTHER, APP_NAME, NOT_FOR_ME, NOT_NOW } from '../copy';
import { plantOf } from '../engine/plant';
import { TIPS } from '../engine/tips';
import { useStore } from '../store/store';

/** Secondary buttons on a dark Live Activity: white on translucent grey, as the system draws them. */
const QUIET = { tonalBgIos: 'bg-white/15 active:bg-white/25', tonalTextIos: 'text-white', textIos: 'text-white/70', clearBgIos: 'bg-transparent active:bg-white/10' };
/** The sea, light enough to read on black. */
const ACCENT = 'text-[#7fdcf5]';

/** The plant, as the app's own glyph on every glanceable surface. It names nothing. */
function Glyph({ className = '' }: { className?: string }) {
  const glyph = useStore((s) => plantOf(s.world.ctx, s.world.now).stage.glyph);
  return <span className={`leading-none ${className}`} aria-hidden="true">{glyph}</span>;
}

export const countdown = (endsAt: number, now: number) => {
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Header({ right }: { right?: ReactNode }) {
  return (
    <div className="flex h-[37px] items-center justify-between">
      <span className="flex items-center gap-[6px] text-[13px] font-medium text-white/60">
        <Glyph className="text-[15px]" />
        {APP_NAME}
      </span>
      {right}
    </div>
  );
}

/** What the Live Activity says right now. Used by the island, the banner on older phones, and the lock screen. */
export function LiveBody() {
  const island = useStore((s) => s.island);
  const action = useStore((s) => s.action);
  const now = useStore((s) => s.world.now);
  const { islandReply, tipStart, tipAnother, tipNotForMe, islandTouch } = useStore.getState();
  const { phase, nudge, flow } = island;

  if ((phase === 'nudge' || phase === 'resting') && nudge) {
    const single = nudge.replies.length === 1;
    return (
      <div onPointerDown={islandTouch}>
        <Header right={<Button inline small clear rounded colors={QUIET} onClick={() => islandReply('notnow')}>{NOT_NOW}</Button>} />
        <p className="text-[20px] font-semibold leading-snug">{nudge.text}</p>
        {nudge.note && <p className="mt-0.5 text-[13px] text-white/60">{nudge.note}</p>}
        <div className="mt-3 flex gap-2">
          {nudge.replies.map((r) => (
            <Button key={r.id} rounded tonal={!single} colors={single ? undefined : QUIET} onClick={() => islandReply(r.id)}>{r.label}</Button>
          ))}
        </div>
      </div>
    );
  }

  if (phase === 'tips' && flow) {
    const tip = TIPS[flow.tips[flow.index]];
    const more = flow.index + 1 < flow.tips.length;
    return (
      <div onPointerDown={islandTouch}>
        <Header right={<span className="text-[13px] tabular-nums text-white/50">{flow.index + 1} of {flow.tips.length}</span>} />
        <p className="text-[20px] font-semibold leading-snug">{tip.text}</p>
        <div className="mt-3 flex gap-2">
          <Button rounded onClick={() => tipStart('island')}>{tip.action.label}</Button>
          {more && <Button rounded tonal colors={QUIET} onClick={() => tipAnother('island')}>{ANOTHER}</Button>}
          <Button rounded clear colors={QUIET} onClick={() => tipNotForMe('island')}>{NOT_FOR_ME}</Button>
        </div>
      </div>
    );
  }

  if (phase === 'action' && action) {
    const tip = TIPS[action.tipId];
    const progress = Math.max(0, Math.min(1, (now - action.startedAt) / Math.max(1, action.endsAt - action.startedAt)));
    return (
      <div onPointerDown={islandTouch}>
        <Header right={<span className={`text-[17px] font-semibold tabular-nums ${ACCENT}`}>{countdown(action.endsAt, now)}</span>} />
        <p className="text-[17px] font-semibold leading-snug">{tip.text.replace(/\?$/, '')}</p>
        <TipArt tipId={action.tipId} progress={progress} size="compact" className={`mb-1 mt-2 ${ACCENT}`} />
      </div>
    );
  }

  if (phase === 'done') {
    return (
      <div className="flex h-[37px] items-center gap-2 text-[15px] font-medium">
        <CheckmarkCircleFill className={`text-[18px] ${ACCENT}`} />
        {island.message}
      </div>
    );
  }
  return null;
}

/** Compact presentation: one glyph on each side of the camera. */
function Compact() {
  const island = useStore((s) => s.island);
  const action = useStore((s) => s.action);
  const now = useStore((s) => s.world.now);
  const toggle = useStore((s) => s.islandToggle);
  let leading: ReactNode = <Glyph className="text-[17px]" />;
  let trailing: ReactNode = <BubbleLeftFill className={`text-[15px] ${ACCENT}`} />;
  let label = 'Open the question';
  if (island.phase === 'action' && action) {
    leading = <Timer className={`text-[18px] ${ACCENT}`} />;
    trailing = <span className={`text-[15px] font-semibold tabular-nums ${ACCENT}`}>{countdown(action.endsAt, now)}</span>;
    label = 'Show the timer';
  } else if (island.phase === 'done') {
    leading = <CheckmarkCircleFill className={`text-[18px] ${ACCENT}`} />;
    trailing = <span className="text-[14px] font-medium">{island.message}</span>;
    label = island.message ?? '';
  }
  return (
    <button type="button" aria-label={label} onClick={toggle} className="flex h-[37px] w-full cursor-pointer items-center justify-between px-[13px]">
      {leading}
      {trailing}
    </button>
  );
}

export function Island() {
  const phase = useStore((s) => s.island.phase);
  const open = useStore((s) => s.island.expanded);
  const screen = useStore((s) => s.screen);
  const hasIsland = useStore((s) => s.world.profile.hasIsland);
  const live = useStore((s) => s.world.profile.surfaces.liveActivities);

  // On the lock screen a Live Activity is drawn as a card, not in the island.
  const active = live && screen !== 'lock' && phase !== 'hidden';
  const expanded = active && (phase === 'nudge' || phase === 'tips' || (phase === 'action' && open));

  if (!hasIsland) {
    // Older iPhone: the same Live Activity arrives as a banner, then waits on the lock screen.
    if (!expanded) return null;
    return (
      <div className="dark k-color-brand-tend absolute inset-x-2 top-[50px] z-[66] rounded-[28px] bg-neutral-900/95 px-5 pb-4 pt-1 text-white shadow-xl">
        <LiveBody />
      </div>
    );
  }

  const size = expanded ? { width: 369, height: 'auto', borderRadius: 40 } : active ? { width: 206, height: 37, borderRadius: 19 } : { width: 126, height: 37, borderRadius: 19 };
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[11px] z-[66] flex justify-center">
      <motion.div
        initial={false}
        animate={size}
        transition={{ type: 'spring', stiffness: 420, damping: 38 }}
        className={`dark k-color-brand-tend pointer-events-auto overflow-hidden bg-black text-white ${expanded ? 'shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_rgba(0,0,0,0.45)]' : ''}`}
      >
        {expanded ? <div className="w-[369px] px-5 pb-4"><LiveBody /></div> : active ? <Compact /> : null}
      </motion.div>
    </div>
  );
}
