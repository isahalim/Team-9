// The prototype: a simulated iPhone on the left, the Director on the right.
// On a narrow screen the phone fills the view and the Director opens as a sheet.

import { Component, useEffect, useState, type ReactNode } from 'react';
import { App as KonstaApp, Block, Button, Fab, Sheet } from 'konsta/react';
import { SliderHorizontal3 } from 'framework7-icons/react';
import { Director } from './director/Director';
import { Phone } from './phone/Phone';
import { forgetSaved, useStore } from './store/store';

/** Four times a second: advance the simulated clock and let the island's timers run. */
function useTicker() {
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1000, now - last);
      last = now;
      useStore.getState().tick(dt);
    }, 250);
    return () => window.clearInterval(id);
  }, []);
}

function useWide() {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

class Safety extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Block strong inset className="mx-auto mt-24 max-w-sm space-y-3">
        <p className="text-base font-semibold">The prototype hit a problem</p>
        {/* A reload keeps what she saved, and is enough after a passing fault. Starting over is for a save from an older build. */}
        <p>Reload first. If it comes back, start over: that clears what it saved.</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button clear onClick={() => { forgetSaved(); window.location.reload(); }}>Start over</Button>
      </Block>
    );
  }
}

function Layout() {
  useTicker();
  const wide = useWide();
  const speed = useStore((s) => s.speed);
  const [open, setOpen] = useState(false);
  // With the Director closed, its button still says when the clock is not running in real time,
  // so a stopped or fast clock is never a surprise.
  const clock = speed === 0 ? 'Paused' : speed === 1 ? undefined : `${speed}×`;
  return (
    <>
      <div className="flex h-screen w-full overflow-hidden">
        <main className="relative min-w-0 flex-1">
          <Phone />
        </main>
        {wide && (
          <aside className="relative w-[420px] shrink-0 border-l border-black/10">
            <Director />
          </aside>
        )}
      </div>
      {!wide && (
        <>
          <Fab className="fixed bottom-safe-4 right-safe-4 z-20" icon={<SliderHorizontal3 />} text={clock} aria-label={clock ? `Open the Director. Clock: ${clock}` : 'Open the Director'} onClick={() => setOpen(true)} />
          <Sheet opened={open} onBackdropClick={() => setOpen(false)} className="h-[78vh]">
            <div className="relative h-full">
              <Director onClose={() => setOpen(false)} />
            </div>
          </Sheet>
        </>
      )}
    </>
  );
}

export default function Root() {
  return (
    <KonstaApp theme="ios" className="k-color-brand-primary">
      <Safety>
        <Layout />
      </Safety>
    </KonstaApp>
  );
}
