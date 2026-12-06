// Stand-in for a food-delivery app. Only the fact that it was opened late is a signal, never what was ordered.

import { useRef } from 'react';
import { BlockTitle, List, ListItem, Navbar, Page } from 'konsta/react';
import { useAutoScroll, useScrollReport } from '../hooks/useScroll';

const PLACES = [
  { name: 'Noodle Bar', kind: 'Ramen, dumplings', time: '25 min', c: '#e8502a' },
  { name: 'Green Bowl', kind: 'Salads, grain bowls', time: '20 min', c: '#4caf7a' },
  { name: 'Slice Shop', kind: 'Pizza by the slice', time: '30 min', c: '#f0a030' },
  { name: 'Dosa Corner', kind: 'South Indian', time: '35 min', c: '#d98a3a' },
  { name: 'Night Tacos', kind: 'Tacos, open late', time: '25 min', c: '#c2473b' },
  { name: 'Sweet Tooth', kind: 'Ice cream, cookies', time: '15 min', c: '#d86a9a' },
  { name: 'Pho House', kind: 'Vietnamese', time: '30 min', c: '#7a9a4a' },
  { name: 'The Wrap', kind: 'Wraps, falafel', time: '20 min', c: '#b08a4a' },
  { name: 'Curry Leaf', kind: 'North Indian', time: '40 min', c: '#c98030' },
  { name: 'Bao & Co', kind: 'Steamed buns', time: '25 min', c: '#8a6ab0' },
];

export function Eats() {
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = useScrollReport();
  useAutoScroll(ref, 'part');
  return (
    <Page ref={ref} onScroll={onScroll}>
      <Navbar title="Eats" subtitle="Delivering to Home" />
      <BlockTitle>Open now</BlockTitle>
      <List strong inset dividers>
        {PLACES.map((p) => (
          <ListItem
            key={p.name}
            link
            title={p.name}
            subtitle={p.kind}
            after={p.time}
            media={<span className="h-14 w-14 rounded-xl" style={{ background: p.c }} />}
          />
        ))}
      </List>
      <div className="h-10" />
    </Page>
  );
}
