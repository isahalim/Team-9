// Stand-in for a shopping app. Typing in the search field is what "looking for something" looks like.

import { useEffect, useRef } from 'react';
import { List, ListItem, Navbar, Page, Searchbar } from 'konsta/react';
import { useAutoScroll, useScrollReport } from '../hooks/useScroll';
import { useStore } from '../store/store';

const PRODUCTS = [
  { name: 'Rain jacket', kind: 'Outdoor', price: '$89', c: '#5b8def' },
  { name: 'Linen sheets', kind: 'Home', price: '$120', c: '#d9c9a8' },
  { name: 'Ceramic mug', kind: 'Kitchen', price: '$18', c: '#c98d6a' },
  { name: 'Running socks, 3 pairs', kind: 'Sport', price: '$22', c: '#6ac9a0' },
  { name: 'Desk lamp', kind: 'Home', price: '$54', c: '#f0c040' },
  { name: 'Wool beanie', kind: 'Outdoor', price: '$26', c: '#b06b8d' },
  { name: 'Notebook, dotted', kind: 'Stationery', price: '$12', c: '#8a8fd9' },
  { name: 'Water bottle', kind: 'Sport', price: '$29', c: '#4fb3bf' },
  { name: 'Canvas tote', kind: 'Bags', price: '$24', c: '#c9b28a' },
  { name: 'Scented candle', kind: 'Home', price: '$32', c: '#e8a0a0' },
  { name: 'Phone stand', kind: 'Tech', price: '$19', c: '#9aa3ad' },
  { name: 'Rain boots', kind: 'Outdoor', price: '$65', c: '#4a6fa5' },
  { name: 'Throw blanket', kind: 'Home', price: '$48', c: '#c7a27c' },
  { name: 'Yoga mat', kind: 'Sport', price: '$38', c: '#7fc8a9' },
];

const SEARCH_ID = 'shop-search';

export function Shop() {
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = useScrollReport();
  useAutoScroll(ref, 'part');
  const query = useStore((s) => s.shopQuery);
  const { setShopQuery, typed, searchFocus } = useStore.getState();
  const q = query.trim().toLowerCase();
  const shown = PRODUCTS.filter((p) => !q || p.name.toLowerCase().includes(q) || p.kind.toLowerCase().includes(q));
  const stop = () => { setShopQuery(''); searchFocus(false); };
  // A scene that opens mid-search puts the cursor in the field, so "Cancel" is there to tap.
  useEffect(() => {
    if (useStore.getState().world.session?.searchFocused) document.getElementById(SEARCH_ID)?.focus({ preventScroll: true });
  }, []);
  return (
    <Page ref={ref} onScroll={onScroll}>
      <Navbar
        title="Shop"
        subnavbar={
          <Searchbar
            inputId={SEARCH_ID}
            value={query}
            placeholder="Search products"
            disableButton
            onInput={(e) => { setShopQuery((e.target as HTMLInputElement).value); typed(); }}
            onFocus={() => searchFocus(true)}
            onClear={() => setShopQuery('')}
            onDisable={stop}
          />
        }
      />
      <List strong inset dividers>
        {shown.map((p) => (
          <ListItem
            key={p.name}
            title={p.name}
            subtitle={p.kind}
            after={p.price}
            media={<span className="h-14 w-14 rounded-xl" style={{ background: p.c }} />}
          />
        ))}
        {!shown.length && <ListItem title="No results" />}
      </List>
      <div className="h-10" />
    </Page>
  );
}
