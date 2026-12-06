// The lock screen: date, clock, an accessory widget, any Live Activity, and at most one quiet notification.
// Nothing here names the cycle. During days 1 to 5 the clock is tinted pink by her own shortcut and a small blossom sits by the plant, and that is all.

import { List, ListItem } from 'konsta/react';
import { LockFill } from 'framework7-icons/react';
import { APP_NAME } from '../copy';
import { fmtDate, fmtTime } from '../engine/clock';
import { PINK_BLOOM, plantOf } from '../engine/plant';
import { statusLine } from '../engine/status';
import { useStore } from '../store/store';
import { LiveBody } from './Island';

export const WALLPAPER = 'radial-gradient(120% 80% at 20% 0%, #5b6b8c 0%, #2d3550 45%, #151a2b 100%)';

export function LockScreen() {
  const world = useStore((s) => s.world);
  const guess = useStore((s) => s.ev.guess);
  const note = useStore((s) => s.notification);
  const phase = useStore((s) => s.island.phase);
  const openNotification = useStore((s) => s.openNotification);
  const { ctx, profile, now } = world;

  const pink = ctx.pinkOn && profile.surfaces.pinkClock;
  const glyph = plantOf(ctx, now).stage.glyph;
  const showWidget = profile.setupDone && profile.surfaces.lockWidget;
  const showLive = profile.surfaces.liveActivities && phase !== 'hidden';
  const showNote = note && profile.surfaces.notifications;

  return (
    <div className="dark absolute inset-0 flex flex-col items-center text-white" style={{ background: WALLPAPER }}>
      <LockFill className="mt-[66px] text-[18px] opacity-80" />
      <p className="mt-3 text-[21px] font-medium opacity-90">{fmtDate(now)}</p>
      <p
        className="text-[104px] font-semibold leading-[1.02] tracking-tight tabular-nums transition-colors duration-700"
        style={{ color: pink ? '#ff9fc0' : undefined }}
      >
        {fmtTime(now)}
      </p>
      {showWidget && (
        <div className="mt-2 flex items-center gap-2 rounded-[18px] bg-white/15 px-4 py-2 text-[15px] font-medium backdrop-blur-md">
          <span className="text-[17px] leading-none" aria-hidden="true">{glyph}{ctx.pinkOn ? PINK_BLOOM : ''}</span>
          {statusLine(ctx, now, guess)}
        </div>
      )}

      <div className="mt-auto w-full pb-[44px]">
        {showLive && (
          <div className="k-color-brand-tend mx-2 mb-2 rounded-[28px] bg-black/70 px-5 pb-4 pt-1 backdrop-blur-xl">
            <LiveBody />
          </div>
        )}
        {showNote && (
          <List strong inset className="my-2!">
            <ListItem
              link
              chevron={false}
              title={APP_NAME}
              after={fmtTime(note.at)}
              text={note.text}
              media={<span className="flex h-9 w-9 items-center justify-center rounded-[9px] bg-white text-[22px] leading-none" aria-hidden="true">{glyph}</span>}
              onClick={openNotification}
            />
          </List>
        )}
        <p className="mt-3 text-center text-[13px] font-medium opacity-60">Swipe up to open</p>
      </div>
    </div>
  );
}
