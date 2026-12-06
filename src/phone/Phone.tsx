// The simulated iPhone: frame, status bar, Dynamic Island, home indicator, and whichever screen is in front.
// Sheets, dialogs and action sheets from the UI library are position:fixed, so the screen carries a transform to contain them.
// A closed sheet waits just below the screen. The screen clips rather than hides its overflow, so focus landing
// in a closed sheet (the Tab key, for one) can never scroll the whole screen up to reveal it.
// Touching the phone anywhere (a tap, a scroll, a key) starts a stopped clock, so nothing she starts can sit frozen.

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Battery100, ChartBarFill, Wifi } from 'framework7-icons/react';
import { Calendar } from '../apps/Calendar';
import { Clips } from '../apps/Clips';
import { Eats } from '../apps/Eats';
import { Feed } from '../apps/Feed';
import { Shop } from '../apps/Shop';
import { TendApp } from '../apps/tend/TendApp';
import { fmtTime } from '../engine/clock';
import type { Screen } from '../engine/types';
import { useStore } from '../store/store';
import { HomeScreen } from './HomeScreen';
import { Island } from './Island';
import { LockScreen } from './LockScreen';

const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 12;
const FRAME_W = SCREEN_W + BEZEL * 2;
const FRAME_H = SCREEN_H + BEZEL * 2;

/** Screens with a dark background get light status-bar text. */
const DARK: Screen[] = ['lock', 'home', 'clips'];

function StatusBar() {
  const now = useStore((s) => s.world.now);
  const screen = useStore((s) => s.screen);
  return (
    <div className={`pointer-events-none absolute inset-x-0 top-0 z-[65] flex h-[54px] items-center justify-between px-[38px] pt-[4px] ${DARK.includes(screen) ? 'text-white' : 'text-black'}`}>
      <span className="w-[54px] text-center text-[17px] font-semibold tabular-nums">{fmtTime(now)}</span>
      <span className="flex items-center gap-[6px] text-[17px]">
        <ChartBarFill className="text-[15px]" />
        <Wifi />
        <Battery100 className="text-[25px]" />
      </span>
    </div>
  );
}

function HomeIndicator() {
  const screen = useStore((s) => s.screen);
  const home = useStore((s) => s.home);
  return (
    <button
      type="button"
      aria-label={screen === 'lock' ? 'Swipe up to open' : 'Go to the home screen'}
      onClick={home}
      className={`absolute inset-x-0 bottom-0 z-[70] flex h-[28px] cursor-pointer items-end justify-center pb-[8px] ${DARK.includes(screen) ? 'text-white' : 'text-black'}`}
    >
      <span className="h-[5px] w-[134px] rounded-full bg-current opacity-80" />
    </button>
  );
}

function ScreenView() {
  const screen = useStore((s) => s.screen);
  switch (screen) {
    case 'lock': return <LockScreen />;
    case 'home': return <HomeScreen />;
    case 'clips': return <Clips />;
    case 'feed': return <Feed />;
    case 'shop': return <Shop />;
    case 'eats': return <Eats />;
    case 'calendar': return <Calendar />;
    default: return <TendApp />;
  }
}

export function Phone() {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const screen = useStore((s) => s.screen);
  const loads = useStore((s) => s.loads);
  const lock = useStore((s) => s.lock);
  const home = useStore((s) => s.home);
  const wake = useStore((s) => s.wake);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.max(0.3, Math.min(1, (el.clientHeight - 24) / FRAME_H, (el.clientWidth - 28) / FRAME_W)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const safeAreas = { '--k-safe-area-top': '59px', '--k-safe-area-bottom': '34px', '--k-safe-area-left': '0px', '--k-safe-area-right': '0px' } as CSSProperties;

  return (
    <div ref={box} className="flex h-full w-full items-center justify-center overflow-hidden">
      <div className="relative shrink-0" style={{ width: FRAME_W * scale, height: FRAME_H * scale }}>
        <div
          className="absolute left-0 top-0 rounded-[68px] bg-neutral-900 shadow-2xl ring-1 ring-black/30"
          style={{ width: FRAME_W, height: FRAME_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          onPointerDownCapture={wake}
          onWheelCapture={wake}
          onKeyDownCapture={wake}
        >
          <button
            type="button"
            aria-label={screen === 'lock' ? 'Side button: wake' : 'Side button: lock'}
            title={screen === 'lock' ? 'Side button: wake' : 'Side button: lock'}
            onClick={screen === 'lock' ? home : lock}
            className="absolute -right-[5px] top-[230px] h-[104px] w-[6px] cursor-pointer rounded-r-md bg-neutral-700 hover:bg-neutral-500"
          />
          <div
            className="phone-screen absolute overflow-clip rounded-[56px] bg-black"
            style={{ left: BEZEL, top: BEZEL, width: SCREEN_W, height: SCREEN_H, transform: 'translateZ(0)', ...safeAreas }}
          >
            <div key={`${screen} ${loads}`} className="absolute inset-0">
              <ScreenView />
            </div>
            <StatusBar />
            <Island />
            <HomeIndicator />
          </div>
        </div>
      </div>
    </div>
  );
}
