// The marks behind Patterns. The UI library has no charts, so these are drawn here to Swift Charts' conventions:
// one hue, thin bars with rounded tops on a square baseline, hairline rules, and labels in text colours, never the data colour.
// Each takes numbers and draws them. Nothing here knows about the store.

import type { ReactNode } from 'react';

/** A gauge: how far through something she is. The track is a lighter step of the same hue. */
export function Ring({ progress, size = 148, children }: { progress: number; size?: number; children: ReactNode }) {
  const stroke = 12;
  const r = (size - stroke) / 2;
  const round = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-primary/15" />
        {p > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${p * round} ${round}`} className="stroke-primary" />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

export interface Bar { label: string; title: string; value: number | null; strong?: boolean }

const W = 320, H = 126, PLOT = 286, BASE = 98, TOP = 6;

/**
 * One bar a night. The rule is the average, labelled at its end.
 * A tap picks a bar (the whole column is the target, not just the mark) and dims the rest.
 */
export function Bars({ bars, mean, top, selected, onSelect, format, label }: {
  bars: Bar[];
  mean: number | null;
  /** The value at the top of the plot. */
  top: number;
  selected: number | null;
  onSelect: (i: number | null) => void;
  format: (v: number) => string;
  label: string;
}) {
  const slot = PLOT / bars.length;
  const width = Math.min(24, Math.max(3, slot - 2));
  const y = (v: number) => BASE - (Math.min(v, top) / top) * (BASE - TOP);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full select-none" role="img" aria-label={label}>
      <line x1={0} x2={PLOT} y1={BASE + 0.5} y2={BASE + 0.5} strokeWidth={1} className="stroke-black/10" />
      {mean !== null && (
        <>
          <line x1={0} x2={PLOT} y1={y(mean)} y2={y(mean)} strokeWidth={1} className="stroke-black/25" />
          <text x={W} y={y(mean) + 4} textAnchor="end" className="fill-black/55 text-[11px]">{format(mean)}</text>
        </>
      )}
      {bars.map((b, i) => {
        const x = i * slot + (slot - width) / 2;
        // A night with nothing measured draws nothing. A zero still shows as a sliver, so the two cannot be confused.
        const tip = b.value === null ? BASE : Math.min(BASE - 2, y(b.value));
        const r = Math.min(4, width / 2, BASE - tip);
        return (
          <g key={i} className="cursor-pointer" onClick={() => onSelect(selected === i ? null : i)}>
            <title>{b.title}</title>
            <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
            {b.value !== null && (
              <path
                d={`M${x},${BASE}V${tip + r}Q${x},${tip} ${x + r},${tip}H${x + width - r}Q${x + width},${tip} ${x + width},${tip + r}V${BASE}Z`}
                className={selected !== null && selected !== i ? 'fill-primary/30' : 'fill-primary'}
              />
            )}
            {b.label && <text x={i * slot + slot / 2} y={H - 8} textAnchor="middle" className={`text-[11px] ${b.strong ? 'fill-black font-semibold' : 'fill-black/55'}`}>{b.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** One hue a row, light to dark: the more often, the darker. Zero is the empty track. */
const STEP = ['bg-black/[0.07]', 'bg-primary/35', 'bg-primary/65', 'bg-primary'];

/** `theme`: a colour class for this row alone, so each mood keeps its own colour wherever it is drawn. */
export interface HeatRow { label: string; cells: number[]; title: (column: number, n: number) => string; theme?: string }

/**
 * Rows of small cells over shared columns: each state over the days of the cycle, or over the last days.
 * `band` underlines the first columns (the cells stay one clean hue), `rule` marks one column on every row.
 */
export function HeatRows({ rows, columns, band = 0, rule = null, ticks }: {
  rows: HeatRow[];
  columns: number;
  band?: number;
  rule?: number | null;
  ticks: { at: number; label: string; strong?: boolean }[];
}) {
  const centre = (column: number) => `${((column - 0.5) / columns) * 100}%`;
  return (
    <div className="flex gap-2">
      <div className="flex w-[98px] shrink-0 flex-col gap-[6px]">
        {rows.map((r) => <span key={r.label} className="h-[14px] truncate text-[13px] leading-[14px] text-black/70">{r.label}</span>)}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="relative flex flex-col gap-[6px]">
          {rows.map((r) => (
            <div key={r.label} className={`grid h-[14px] gap-px ${r.theme ?? ''}`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {r.cells.map((n, i) => <span key={i} title={n ? r.title(i + 1, n) : undefined} className={`rounded-[2px] ${STEP[Math.min(3, n)]}`} />)}
            </div>
          ))}
          {rule !== null && <div className="absolute -inset-y-1 w-[2px] -translate-x-1/2 rounded-full bg-black/75" style={{ left: centre(rule) }} />}
        </div>
        <div className="mt-[6px] h-[4px]">
          {band > 0 && <div className="h-full rounded-full bg-brand-pink" style={{ width: `${(band / columns) * 100}%` }} />}
        </div>
        <div className="relative mt-1 h-[14px]">
          {ticks.map((t) => (
            <span key={t.at} className={`absolute -translate-x-1/2 text-[11px] leading-[14px] ${t.strong ? 'font-semibold text-black' : 'text-black/55'}`} style={{ left: centre(t.at) }}>{t.label}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The key is grey: darker means more often, whichever colour the row is. */
const KEY_STEP = ['bg-black/20', 'bg-black/40', 'bg-black/65'];

/** The key for the cells: what the shading and the band mean. */
export function HeatKey({ band, unit }: { band?: string; unit: string }) {
  return (
    <div className="mt-3 flex items-center gap-3 text-[11px] text-black/55">
      {band && <span className="flex items-center gap-1"><span className="h-[4px] w-[14px] rounded-full bg-brand-pink" />{band}</span>}
      <span className="flex items-center gap-1">
        {['1', '2', '3+'].map((n, i) => <span key={n} className="flex items-center gap-[3px]"><span className={`h-[10px] w-[10px] rounded-[2px] ${KEY_STEP[i]}`} />{n}</span>)}
        {unit}
      </span>
    </div>
  );
}
