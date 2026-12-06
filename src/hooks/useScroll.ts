// Stand-in apps report the rhythm of scrolling to the session, never what is on screen.

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useStore } from '../store/store';

/** One scroll gesture is counted at most every 400 ms. */
export function useScrollReport() {
  const last = useRef(0);
  return useCallback(() => {
    const t = performance.now();
    if (t - last.current < 400) return;
    last.current = t;
    useStore.getState().scrolled();
  }, []);
}

/** "Scroll for her" in the Director: the feed moves on its own, and stops while she reads the island. */
export function useAutoScroll(ref: RefObject<HTMLElement | null>, step: 'page' | 'part') {
  const on = useStore((s) => s.autoScroll && s.speed > 0 && s.island.phase !== 'nudge' && s.island.phase !== 'tips');
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => {
      const el = ref.current;
      if (!el) return;
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      if (atEnd) el.scrollTo({ top: 0 });
      else el.scrollBy({ top: step === 'page' ? el.clientHeight : el.clientHeight * 0.5, behavior: 'smooth' });
    }, 1600);
    return () => window.clearInterval(id);
  }, [on, ref, step]);
}
