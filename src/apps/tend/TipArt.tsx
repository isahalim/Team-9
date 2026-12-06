// The moving picture a timed tip shows while it runs: a wave to breathe with, footprints for a walk, a sunflower for daylight.
// Each one is the timer's progress bar: what is done is drawn solid in the text colour, what is left in the same colour, faint.
// Each also moves on its own (tipart.css), so the screen is alive between ticks. That motion stops for anyone who has asked for less.
// Heights are fixed and widths are fluid: a wider panel shows more wave and spreads the footprints out. Nothing is stretched.

import { useId, useState, type CSSProperties } from 'react';
import './tipart.css';

export type TipArtKind = 'wave' | 'steps' | 'sun';

/** Which picture a tip's timer shows. Anything without its own falls back to the wave. */
export const tipArtFor = (tipId: string): TipArtKind => (tipId === 'walk' ? 'steps' : tipId === 'daylight' ? 'sun' : 'wave');

export interface TipArtProps {
  tipId: string;
  /** 0 to 1: how far the timer has run. */
  progress: number;
  /** `full`: the hero on the Today screen, 120 px tall. `compact`: a strip 30 px tall, in place of a progress bar. */
  size?: 'full' | 'compact';
  className?: string;
}

interface PictureProps {
  /** Progress, already held between 0 and 1. */
  p: number;
  compact: boolean;
}

/** How strongly "not yet" is drawn, where "done" is 1. */
const TRACK = 0.2;
/** The wave's line is the picture, so the part still to come is drawn stronger: a line she can follow from the first second. */
const LINE_TRACK = 0.42;

const round = (n: number) => +n.toFixed(2);
const percent = (share: number) => `${round(share * 100)}%`;
/** Numbers handed to the stylesheet, which does the moving. */
const vars = (values: Record<`--tipart-${string}`, string>) => values as CSSProperties;

/** Where a half-wave's handles sit for the curve to pass for a sine. */
const SINE = 0.3642;
/** Wider than any phone screen, so a wave always reaches the right edge. */
const SPAN = 480;
/** The solid part of the line fades into the faint part over this share of the width. The water under it takes longer. */
const LINE_FEATHER = 0.02;
const WATER_FEATHER = 0.18;
/**
 * The waves behind the front one in the full picture, furthest first: longer, lower, fainter and slower, and the furthest runs the other way.
 * `rise` is how far above the front wave each one sits. `start` is where its first crest falls, in wavelengths, so the three never line up.
 */
const BEHIND = [
  { length: 252, height: 7, rise: 9, start: -1.25, seconds: 23, leftward: true, strength: 0.1 },
  { length: 188, height: 9, rise: 5, start: -1.5, seconds: 15, leftward: false, strength: 0.15 },
];

/**
 * A smooth wave around the line y = `mid`, from a crest at `from` to at least `to`. `height` is how far a crest rises above the middle.
 * It repeats every `length`, so sliding it sideways by one length lands it exactly on itself: that is the drift.
 */
export function wavePath(length: number, height: number, from: number, to: number, mid = 0): string {
  const half = length / 2;
  const handle = SINE * half;
  let d = `M${round(from)},${round(mid - height)}C${round(from + handle)},${round(mid - height)} `;
  for (let x = from, y = height; x < to; x += half, y = -y) {
    // From one turning point to the next. After the first, `S` mirrors the handle before it, which keeps the line smooth.
    d += `${x > from ? 'S' : ''}${round(x + half - handle)},${round(mid + y)} ${round(x + half)},${round(mid + y)}`;
  }
  return d;
}

/** One wavelength sideways, over and over. */
const drift = (shift: number, seconds: number) => vars({ '--tipart-shift': `${shift}px`, '--tipart-pace': `${seconds}s` });

function Wave({ p, compact }: PictureProps) {
  const id = useId();
  const { length, height, mid, tall, stroke } = compact ? { length: 118, height: 8.5, mid: 15, tall: 30, stroke: 2.5 } : { length: 124, height: 13, mid: 46, tall: 120, stroke: 3.5 };
  const line = wavePath(length, height, -length, SPAN + length);
  // The front wave's line and the water under it are drawn apart, and move as one.
  const slide = drift(length, 7);
  // The water under a wave: from the wave down past the bottom of the picture, however low the breath has let it settle.
  const water = (wave: string, from: number) => `${wave}V${2 * tall}H${from}Z`;
  // A mask that is solid up to `p` and faint after it, fading from one to the other over `feather` of the width.
  // The fade sits wholly off the left edge at 0 and wholly off the right edge at 1, so both ends are exact.
  const upTo = (name: string, feather: number, faint: number) => (
    <>
      <linearGradient id={`${id}${name}-fade`} gradientUnits="userSpaceOnUse" x1={percent(p * (1 + feather) - feather)} x2={percent(p * (1 + feather))} y1="0" y2="0">
        <stop offset="0" stopColor="#fff" />
        <stop offset="1" stopColor="#fff" stopOpacity={faint} />
      </linearGradient>
      <mask id={`${id}${name}`} maskUnits="userSpaceOnUse" x="0" y={-tall} width="100%" height={3 * tall}>
        <rect x="0" y={-tall} width="100%" height={3 * tall} fill={`url(#${id}${name}-fade)`} />
      </mask>
    </>
  );
  return (
    <>
      <defs>
        {upTo('line', LINE_FEATHER, LINE_TRACK)}
        {!compact && upTo('water', WATER_FEATHER, TRACK)}
        {!compact && (
          <>
            {/* The sea thins out towards the bottom of the picture. It starts just under the lowest the line ever dips, so the line stays whole. */}
            <linearGradient id={`${id}depth-fade`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={mid + height + 3} y2={tall}>
              {[1, 0.84, 0.5, 0.16, 0].map((strength, i) => <stop key={i} offset={i / 4} stopColor="#fff" stopOpacity={strength} />)}
            </linearGradient>
            <mask id={`${id}depth`} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height={tall}>
              <rect width="100%" height={tall} fill={`url(#${id}depth-fade)`} />
            </mask>
          </>
        )}
      </defs>
      <g mask={compact ? undefined : `url(#${id}depth)`}>
        {/* Everything is drawn around still water at y = 0, so the breath swells and settles the waves about that line. */}
        <g transform={`translate(0 ${mid})`}>
          <g className="tipart-breathe" style={compact ? undefined : vars({ '--tipart-sink': '6px' })}>
            {!compact && BEHIND.map((w) => (
              <path
                key={w.length} className="tipart-drift" style={drift(w.leftward ? -w.length : w.length, w.seconds)} fill="currentColor" opacity={w.strength}
                d={water(wavePath(w.length, w.height, w.start * w.length, SPAN + w.length, -w.rise), w.start * w.length)}
              />
            ))}
            {!compact && (
              <g mask={`url(#${id}water)`}>
                <path className="tipart-drift" style={slide} d={water(line, -length)} fill="currentColor" opacity="0.28" />
              </g>
            )}
            <g mask={`url(#${id}line)`}>
              <g className="tipart-drift" style={slide}>
                {/* Light catching the surface: a white rim that shows only where the line is solid. */}
                {!compact && <path d={line} fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth={stroke + 3} vectorEffect="non-scaling-stroke" />}
                <path d={line} fill="none" stroke="currentColor" strokeWidth={stroke} vectorEffect="non-scaling-stroke" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </>
  );
}

/** A bare right footprint, toes up, 24 long, centred on the origin: the sole, then five toes from big to little. A left foot is its mirror image. */
const SOLE = 'M-4.3,-5.2C-2,-7.1 2.6,-6.2 4.4,-3.3C5.6,-1.3 5,3.6 4.3,6.8C3.7,9.8 2.6,12 .3,12C-2.2,12 -3.3,9.9 -3.2,7.4C-3.1,5.2 -1.6,3.6 -1.9,1.2C-2.2,-1.2 -5.6,-2.2 -4.3,-5.2Z';
const TOES = [[-3.5, -9.6, 2.15, 2.75], [0.3, -9.9, 1.4, 1.75], [2.9, -8.6, 1.25, 1.5], [4.5, -6.9, 1.1, 1.3], [5.6, -4.7, 0.95, 1.1]];
const FOOT = SOLE + TOES.map(([x, y, rx, ry]) => `M${round(x - rx)},${y}a${rx},${ry} 0 1,0 ${2 * rx},0a${rx},${ry} 0 1,0 ${-2 * rx},0Z`).join('');
/** How far each foot points away from the way she is walking, in degrees. */
const TOE_OUT = 12;

export interface Footprint {
  /** Where it sits across the width, 0 to 1. It lands when the timer gets there. */
  at: number;
  /** Pixels down from the top of the picture. */
  y: number;
  /** Degrees clockwise from toes-up. About a quarter turn, since the trail runs left to right. */
  turn: number;
  left: boolean;
}

/**
 * The walking trail: evenly spaced footprints, left foot first, each on its own side of the path and toed outward.
 * In the full picture the path bends gently, like a trail along a beach. In the compact strip it runs straight.
 */
export function trail(count: number, compact: boolean): Footprint[] {
  // `edge` is the room before the first footprint and after the last, in steps: enough that neither is cut off in a narrow panel.
  const { mid, side, bend, edge } = compact ? { mid: 15, side: 5, bend: 0, edge: 0.55 } : { mid: 60, side: 11, bend: 13, edge: 0.75 };
  return Array.from({ length: count }, (_, i) => {
    const at = (i + edge) / (count - 1 + 2 * edge);
    const left = i % 2 === 0;
    const along = 2 * Math.PI * (0.9 * at + 0.05);
    // The slope of the bend where this footprint falls, taking the picture as about 330 wide.
    const lean = (Math.atan((bend * Math.cos(along) * 2 * Math.PI * 0.9) / 330) * 180) / Math.PI;
    return { at, left, y: mid + bend * Math.sin(along) + (left ? -side : side), turn: 90 + lean + (left ? -TOE_OUT : TOE_OUT) };
  });
}

function Steps({ p, compact }: PictureProps) {
  const id = useId();
  const prints = trail(compact ? 8 : 11, compact);
  const done = prints.filter((print) => print.at <= p).length;
  // Footprints already there when the picture appears stay still. Only one that lands while she is watching presses in.
  const [settled, setSettled] = useState(done);
  if (done < settled) setSettled(done);
  const scale = compact ? 14 / 24 : 1;
  return (
    <>
      {!compact && (
        <defs>
          {/* Light from above, across the foot. A left foot is mirrored, so its light runs the other way. */}
          <linearGradient id={`${id}left`} gradientUnits="userSpaceOnUse" x1="6.5" x2="-1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${id}right`} href={`#${id}left`} x1="-6.5" x2="1" />
        </defs>
      )}
      {prints.map((print, i) => {
        const down = i < done;
        const raised = down && !compact;
        const place = `rotate(${round(print.turn)}) scale(${round(print.left ? -scale : scale)} ${round(scale)})`;
        return (
          // Placed by a share of the width, so the trail spreads with the panel while each footprint keeps its size.
          <svg key={i} x={percent(print.at)} y={round(print.y)} width="1" height="1" overflow="visible">
            <g className={down ? (i >= settled ? 'tipart-land' : undefined) : i === done ? 'tipart-next' : undefined} opacity={down ? 1 : TRACK}>
              {raised && <path d={SOLE} transform={`translate(0.7 1.6) ${place}`} fill="currentColor" opacity="0.25" />}
              <path d={FOOT} transform={place} fill="currentColor" />
              {raised && <path d={FOOT} transform={place} fill={`url(#${id}${print.left ? 'left' : 'right'})`} />}
            </g>
          </svg>
        );
      })}
    </>
  );
}

/** How far out petal `i` of `count` is, 0 to 1. Each takes two turns to open, so one is always on its way. */
export const openness = (p: number, i: number, count: number) => Math.max(0, Math.min(1, (p * (count + 1) - i) / 2));

/** Slow to start and slow to finish. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** A petal pointing up from the centre of the flower: slim, with a pointed tip. */
const petal = (root: number, tip: number, width: number) => {
  const low = round(-root - (tip - root) * 0.22);
  const high = round(-root - (tip - root) * 0.68);
  return `M0,${-root}C${width},${low} ${width},${high} 0,${-tip}C${-width},${high} ${-width},${low} 0,${-root}Z`;
};

/**
 * The flower head, centred on the origin. Petals come out one after another, clockwise from the top, over a faint outline of the bloom.
 * `layered` adds a second row behind the first and seeds in the middle, for the size where they can be seen.
 */
function Head({ p, tip, disc, count, layered = false }: { p: number; tip: number; disc: number; count: number; layered?: boolean }) {
  const id = useId();
  const total = layered ? count * 2 : count;
  const shape = petal(disc * 0.6, tip, tip * (layered ? 0.17 : 0.24));
  const petals = Array.from({ length: total }, (_, i) => {
    // With two rows, every other petal sits behind: a little shorter and a shade deeper.
    const behind = layered && i % 2 === 1;
    return { i, behind, place: `rotate(${round((i * 360) / total)})${behind ? ' scale(0.9)' : ''}` };
  });
  const front = petals.filter((x) => !x.behind);
  return (
    <>
      <defs>
        <linearGradient id={`${id}front`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={-disc} y2={-tip}>
          <stop offset="0" stopColor="#ffa800" />
          <stop offset="0.55" stopColor="#ffcf2e" />
          <stop offset="1" stopColor="#ffe36b" />
        </linearGradient>
        {layered && (
          <linearGradient id={`${id}behind`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={-disc} y2={-tip}>
            <stop offset="0" stopColor="#f08400" />
            <stop offset="1" stopColor="#ffb920" />
          </linearGradient>
        )}
        <radialGradient id={`${id}disc`} cx="0.38" cy="0.34" r="0.75">
          <stop offset="0" stopColor="#b9772f" />
          <stop offset="0.55" stopColor="#8a5220" />
          <stop offset="1" stopColor="#5a3210" />
        </radialGradient>
      </defs>
      <g fill="currentColor" opacity={TRACK}>
        {front.map((x) => <path key={x.i} d={shape} transform={x.place} />)}
      </g>
      {[...petals.filter((x) => x.behind), ...front].map((x) => (
        <g key={x.i} transform={x.place}>
          <path
            className="tipart-open" style={{ transform: `scale(${round(ease(openness(p, x.i, total)))})` }} d={shape}
            fill={`url(#${id}${x.behind ? 'behind' : 'front'})`} stroke="#e08e00" strokeWidth="0.7" strokeLinejoin="round"
          />
        </g>
      ))}
      <circle r={disc} fill={`url(#${id}disc)`} stroke="#4a280c" strokeOpacity="0.8" strokeWidth={layered ? 1 : 0.6} />
      {layered && Array.from({ length: 34 }, (_, n) => {
        // Seeds, packed the way a sunflower packs them: each one a golden angle on from the last, a little further out.
        const turn = (n + 1) * 2.39996;
        const out = (disc - 1.6) * Math.sqrt((n + 1) / 34);
        return <circle key={n} cx={round(out * Math.cos(turn))} cy={round(out * Math.sin(turn))} r="0.7" fill="#3b1e08" opacity="0.5" />;
      })}
      <ellipse rx={disc * 0.42} ry={disc * 0.28} transform={`translate(${round(-disc * 0.3)} ${round(-disc * 0.36)}) rotate(-35)`} fill="#fff" opacity="0.2" />
    </>
  );
}

function Sun({ p, compact }: PictureProps) {
  const id = useId();
  if (compact) {
    // The track starts clear of the flower and ends at the right edge, whatever the width. Its round ends reach 2 px past the line.
    const from = 40;
    return (
      <>
        <g transform="translate(15 15)">
          <g className="tipart-sway" style={vars({ '--tipart-lean': '5deg' })}>
            <Head p={p} tip={13.5} disc={4.4} count={12} />
          </g>
        </g>
        <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
          <line x1={from + 2} x2="100%" y1="15" y2="15" transform="translate(-2 0)" strokeOpacity={TRACK} />
          {/* The filled part is a share of the track, not of the whole strip: a share of the width, slid back by a share of what the flower takes. */}
          {p > 0 && <line x1={round(p * (from + 2))} x2={percent(p)} y1="15" y2="15" transform={`translate(${round((1 - p) * from - p * 2)} 0)`} />}
        </g>
      </>
    );
  }
  return (
    // The plant keeps its shape and sits in the middle of the panel, however wide that is.
    <svg viewBox="0 0 240 120" preserveAspectRatio="xMidYMid meet">
      <defs>
        <radialGradient id={`${id}glow`}>
          <stop offset="0" stopColor="#ffd34d" stopOpacity="0.4" />
          <stop offset="0.6" stopColor="#ffd34d" stopOpacity="0.24" />
          <stop offset="1" stopColor="#ffd34d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}ray`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="53">
          <stop offset="0.4" stopColor="#ffc933" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffc933" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}stem`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-12" y2="0">
          <stop offset="0" stopColor="#4d9a3a" />
          <stop offset="1" stopColor="#4d9a3a" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Daylight behind the flower: a soft glow, and rays that turn slowly. */}
      <g transform="translate(120 53)">
        <circle r="53" fill={`url(#${id}glow)`} />
        <g className="tipart-turn" fill={`url(#${id}ray)`}>
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={i % 2 ? 'M0,-20L2.4,-46L-2.4,-46Z' : 'M0,-20L3.2,-53L-3.2,-53Z'} transform={`rotate(${i * 30})`} />)}
        </g>
      </g>
      {/* The plant sways from where the stem meets the bottom edge. */}
      <g transform="translate(120 120)">
        <g className="tipart-sway">
          <path d="M0.6,-34C1.2,-24 -2.2,-12 -1,0" fill="none" stroke={`url(#${id}stem)`} strokeWidth="3.6" />
          {/* A leaf on each side of the stem, and the rib down the middle of each. */}
          <path d="M-1.2,-17C-6,-26 -18,-29 -27,-23C-20,-16 -9,-13 -1.2,-17Z" fill="#5aa845" />
          <path d="M-0.2,-10C5,-18 15,-20 23,-15C17,-9 7,-7 -0.2,-10Z" fill="#4d9a3a" />
          <path d="M-3,-18Q-14,-22 -24,-22.5M2,-11Q11,-14 20,-14.5" fill="none" stroke="#b7e59c" strokeOpacity="0.8" strokeWidth="0.8" strokeLinecap="round" />
          <g transform="translate(0 -67)">
            <Head p={p} tip={37} disc={13.5} count={16} layered />
          </g>
        </g>
      </g>
    </svg>
  );
}

const PICTURE = { wave: Wave, steps: Steps, sun: Sun };
/** What a screen reader calls each picture. */
const NAME: Record<TipArtKind, string> = { wave: 'Slow breathing', steps: 'Walk', sun: 'Daylight' };

export function TipArt({ tipId, progress, size = 'full', className = '' }: TipArtProps) {
  // Anything that is not a number above zero counts as not started.
  const p = progress > 0 ? Math.min(1, progress) : 0;
  const kind = tipArtFor(tipId);
  const Picture = PICTURE[kind];
  // The wave also stands in for tips with no picture of their own, and those are not breathing.
  const name = kind === 'wave' && tipId !== 'breathing' ? 'Timer' : NAME[kind];
  return (
    <svg role="img" aria-label={`${name}, ${Math.round(p * 100)}% done`} className={`block w-full ${size === 'compact' ? 'h-[30px]' : 'h-[120px]'} ${className}`}>
      {/* A picture is built for one size. If the size changes it starts afresh, so its moving parts start together and no footprint count carries over. */}
      <Picture key={size} p={p} compact={size === 'compact'} />
    </svg>
  );
}
