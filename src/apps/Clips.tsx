// Stand-in for a short-video app. Scrolling here is what "idle" looks like to the detector.

import { useRef } from 'react';
import { Link, Page } from 'konsta/react';
import { BubbleLeftFill, HeartFill, Paperplane } from 'framework7-icons/react';
import { useAutoScroll, useScrollReport } from '../hooks/useScroll';

const CLIPS = [
  { who: 'slowmornings', text: 'Pour-over, start to finish', a: '#3b2a4f', b: '#b0506b' },
  { who: 'tinygardens', text: 'Repotting a monstera', a: '#16342c', b: '#3f8f6a' },
  { who: 'deskcats', text: 'He does this every day at four', a: '#3a2c1d', b: '#c98d3e' },
  { who: 'trailnotes', text: 'Ridge walk before the rain', a: '#1c2e45', b: '#4e86b8' },
  { who: 'onepotmeals', text: 'Twelve-minute noodles', a: '#45211b', b: '#d06a45' },
  { who: 'nightdrives', text: 'Empty roads, good song', a: '#1b1b33', b: '#5a4fb3' },
  { who: 'studiohands', text: 'Throwing a small bowl', a: '#2e2a26', b: '#9a8266' },
  { who: 'seaswims', text: 'Cold water, warm tea', a: '#12303a', b: '#3fa3b0' },
];

const WHITE = { textIos: 'text-white' };

export function Clips() {
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = useScrollReport();
  useAutoScroll(ref, 'page');
  return (
    <div className="dark absolute inset-0">
      <Page ref={ref} onScroll={onScroll} className="snap-y snap-mandatory">
        {CLIPS.map((c, i) => (
          <section key={c.who} className="relative h-full snap-start" style={{ background: `linear-gradient(165deg, ${c.a}, ${c.b})` }}>
            <div className="absolute bottom-[52px] left-4 right-20">
              <p className="text-[16px] font-semibold">@{c.who}</p>
              <p className="text-[15px] opacity-90">{c.text}</p>
            </div>
            <div className="absolute bottom-[56px] right-3 flex flex-col items-center gap-5 text-[30px] text-white">
              <Link iconOnly component="button" colors={WHITE} aria-label="Like"><HeartFill /></Link>
              <Link iconOnly component="button" colors={WHITE} aria-label="Comment"><BubbleLeftFill /></Link>
              <Link iconOnly component="button" colors={WHITE} aria-label="Share"><Paperplane /></Link>
            </div>
            <p className="absolute right-4 top-[66px] text-[13px] tabular-nums opacity-60">{i + 1} / {CLIPS.length}</p>
          </section>
        ))}
      </Page>
      <p className="pointer-events-none absolute inset-x-0 top-[62px] text-center text-[17px] font-semibold text-white">For you</p>
    </div>
  );
}
