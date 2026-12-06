// Stand-in for a social feed.

import { useRef } from 'react';
import { Card, Navbar, Page } from 'konsta/react';
import { useAutoScroll, useScrollReport } from '../hooks/useScroll';

const POSTS = [
  { who: 'Maya R.', when: '2 h', text: 'Sunday market haul.', a: '#f6d365', b: '#fda085', likes: 128 },
  { who: 'Priya', when: '3 h', text: 'New desk, same mess.', a: '#a1c4fd', b: '#c2e9fb', likes: 64 },
  { who: 'Jo & Sam', when: '5 h', text: 'We finally painted the hallway.', a: '#d4fc79', b: '#96e6a1', likes: 211 },
  { who: 'Anika', when: '6 h', text: 'Trail was empty this morning.', a: '#84fab0', b: '#8fd3f4', likes: 93 },
  { who: 'Lena', when: '8 h', text: 'Bread attempt number four.', a: '#fccb90', b: '#d57eeb', likes: 47 },
  { who: 'Noor', when: '9 h', text: 'Found this on the walk home.', a: '#e0c3fc', b: '#8ec5fc', likes: 156 },
  { who: 'Tess', when: '11 h', text: 'Somebody is very pleased with the new sofa.', a: '#ffecd2', b: '#fcb69f', likes: 302 },
  { who: 'Imani', when: '13 h', text: 'Rainy-day reading list.', a: '#cfd9df', b: '#e2ebf0', likes: 71 },
  { who: 'Carla', when: '1 d', text: 'First tomatoes of the year.', a: '#ff9a9e', b: '#fecfef', likes: 188 },
  { who: 'Ruth', when: '1 d', text: 'The long way home.', a: '#a8edea', b: '#fed6e3', likes: 59 },
];

export function Feed() {
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = useScrollReport();
  useAutoScroll(ref, 'part');
  return (
    <Page ref={ref} onScroll={onScroll}>
      <Navbar title="Feed" />
      {POSTS.map((p) => (
        <Card
          key={p.who}
          header={
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-full" style={{ background: `linear-gradient(135deg, ${p.a}, ${p.b})` }} />
              <span className="font-semibold">{p.who}</span>
              <span className="ms-auto text-sm opacity-50">{p.when}</span>
            </div>
          }
          footer={`${p.likes} likes`}
          contentWrapPadding="p-0"
        >
          <div className="h-52" style={{ background: `linear-gradient(135deg, ${p.a}, ${p.b})` }} />
          <p className="px-4 pt-3 text-[15px]">{p.text}</p>
        </Card>
      ))}
      <div className="h-10" />
    </Page>
  );
}
