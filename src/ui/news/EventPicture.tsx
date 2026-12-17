import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { EventId } from '../../rules/marketEvents';

/**
 * One drawing per market event (§12), 420 × 140, shown full width under the event card's ribbon. No words in it,
 * so one set serves every language, and colors are tokens only, so it follows both themes. The style and the
 * first seven drawings come from docs/mockups/m6-events.html. An event with two headlines may have a drawing for
 * each: `head`, the key of the headline the card shows, picks it (the accident's boxes lost in heavy seas).
 */
export function EventPicture({ event, head }: { event: EventId; head?: string }) {
  const draw = (head !== undefined && HEAD_PICTURES[event]?.[head]) || PICTURES[event];
  return (
    <svg className="event-pic" viewBox="0 0 420 140" aria-hidden="true" focusable="false">
      {draw()}
    </svg>
  );
}

// ---------- The pen: shapes filled with a color token, given by its name ----------

const v = (token: string) => `var(--${token})`;

/** A fill, with an optional outline (the cargo's dark edge unless another token is named) and opacity. */
type Paint = { f: string; s?: string; sw?: number; o?: number };

function paint({ f, s, sw, o }: Paint): CSSProperties {
  return {
    fill: v(f),
    ...(sw ? { stroke: v(s ?? 'cargo-edge'), strokeWidth: sw, strokeLinejoin: 'round' } : null),
    ...(o === undefined ? null : { opacity: o }),
  };
}

function R({ x, y, w, h, rx = 2, ...p }: { x: number; y: number; w: number; h: number; rx?: number } & Paint) {
  return <rect x={x} y={y} width={w} height={h} rx={rx} style={paint(p)} />;
}

function C({ x, y, r, ...p }: { x: number; y: number; r: number } & Paint) {
  return <circle cx={x} cy={y} r={r} style={paint(p)} />;
}

function P({ d, ...p }: { d: string } & Paint) {
  return <path d={d} style={paint(p)} />;
}

/** A line: round ends, no fill. */
function L({ d, s, w = 3, dash, o }: { d: string; s: string; w?: number; dash?: string; o?: number }) {
  const style: CSSProperties = {
    fill: 'none',
    stroke: v(s),
    strokeWidth: w,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeDasharray: dash,
    opacity: o,
  };
  return <path d={d} style={style} />;
}

function G({ x, y, s = 1, rot = 0, flip = false, o, children }: {
  x: number;
  y: number;
  s?: number;
  rot?: number;
  flip?: boolean;
  o?: number;
  children: ReactNode;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${flip ? -s : s} ${s})`} style={{ opacity: o }}>
      {children}
    </g>
  );
}

// ---------- The shared parts ----------

const Sky = () => <R x={0} y={0} w={420} h={140} f="brand-soft" rx={0} />;

function Sea({ y }: { y: number }) {
  return (
    <>
      <R x={0} y={y} w={420} h={140 - y} f="sea" rx={0} />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <L key={i} d={`M${12 + i * 62},${y + 14 + (i % 2) * 14} q7,-6 14,0 q7,6 14,0`} s="wave" w={2.5} />
      ))}
    </>
  );
}

function Cloud({ x, y, s = 1, f = 'cloud' }: { x: number; y: number; s?: number; f?: string }) {
  return (
    <G x={x} y={y} s={s}>
      <C x={0} y={0} r={12} f={f} />
      <C x={14} y={-6} r={15} f={f} />
      <C x={30} y={0} r={11} f={f} />
      <R x={-4} y={0} w={38} h={11} f={f} rx={5} />
    </G>
  );
}

/** Land along the water: sand with a dark edge on top. */
function Quay({ x, y, w }: { x: number; y: number; w: number }) {
  return (
    <>
      <R x={x} y={y} w={w} h={140 - y} f="sand" rx={0} />
      <R x={x} y={y} w={w} h={6} f="tree-trunk" rx={0} />
    </>
  );
}

type Cell = [x: number, y: number, f: string];

function Boxes({ cells }: { cells: Cell[] }) {
  return cells.map(([x, y, f], i) => <R key={i} x={x} y={y} w={19} h={12} f={f} sw={1.5} />);
}

function BigBoxes({ cells }: { cells: Cell[] }) {
  return cells.map(([x, y, f], i) => (
    <g key={i}>
      <R x={x} y={y} w={54} h={30} f={f} rx={3} sw={2} />
      <L
        d={[1, 2, 3, 4].map((k) => `M${x + k * 11},${y + 6} L${x + k * 11},${y + 24}`).join(' ')}
        s="cargo-edge"
        w={1.2}
      />
    </g>
  ));
}

const FULL: Cell[] = [
  [-42, -30, 'cargo-1'],
  [-21, -30, 'cargo-2'],
  [0, -30, 'cargo-1'],
  [-42, -43, 'cargo-2'],
  [-21, -43, 'sales'],
];

/** A ship seen from the side; (0, 0) is the middle of its waterline. */
function Ship({ x, y, s = 1, rot = 0, cells = FULL, o }: {
  x: number;
  y: number;
  s?: number;
  rot?: number;
  cells?: Cell[];
  o?: number;
}) {
  return (
    <G x={x} y={y} s={s} rot={rot} o={o}>
      <Boxes cells={cells} />
      <R x={27} y={-48} w={19} h={31} f="cabin" rx={3} sw={1.5} />
      <R x={31} y={-42} w={11} h={6} f="agent" rx={1} />
      <P d="M-60,-18 L60,-18 L49,8 L-49,8 Z" f="hull" sw={2} />
    </G>
  );
}

/** A container ship far bigger than the others, seen from the side; (0, 0) is the middle of its waterline. */
function BigShip({ x, y }: { x: number; y: number }) {
  const colors = ['cargo-1', 'cargo-2', 'sales', 'cargo-2', 'cargo-1'];
  const cells = [6, 6, 5].flatMap((n, row) =>
    Array.from({ length: n }, (_, i): Cell => [-92 + i * 21, -52 - row * 13, colors[(i * 2 + row * 3) % 5] ?? 'cargo-1']),
  );
  return (
    <G x={x} y={y}>
      <Boxes cells={cells} />
      <R x={46} y={-92} w={34} h={54} f="cabin" rx={3} sw={2} />
      {[-85, -71].map((top) => (
        <R key={top} x={52} y={top} w={22} h={7} f="agent" rx={1} />
      ))}
      <P d="M-116,-40 L100,-40 L90,14 L-94,14 Z" f="hull" sw={2} />
    </G>
  );
}

/** A ship seen from above, bow to the right. */
function TopShip({ x, y, s = 1, rot = 0 }: { x: number; y: number; s?: number; rot?: number }) {
  return (
    <G x={x} y={y} s={s} rot={rot}>
      <P d="M-50,-13 L34,-13 Q52,-8 56,0 Q52,8 34,13 L-50,13 Z" f="hull" sw={2} />
      <R x={-45} y={-9} w={13} h={18} f="cabin" />
      {[-27, -11, 5, 21].map((a, i) => (
        <g key={a}>
          <R x={a} y={-9} w={13} h={8} f={i % 2 ? 'cargo-2' : 'cargo-1'} rx={1} />
          <R x={a} y={1} w={13} h={8} f={i % 2 ? 'sales' : 'cargo-2'} rx={1} />
        </g>
      ))}
    </G>
  );
}

function Crane({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <G x={x} y={y} s={s}>
      <L d="M-18,0 L-18,-72 M18,0 L18,-72 M-18,-34 L18,-34 M-18,-34 L18,-72" s="ops" w={5} />
      <L d="M-72,-74 L34,-74 M0,-94 L-60,-74 M0,-94 L30,-74 M0,-94 L0,-74" s="ops" w={5} />
      <L d="M-48,-72 L-48,-48" s="text" w={2} />
    </G>
  );
}

/** A dock worker in a hard hat, with a blank protest sign or without. */
function Worker({ x, y, f, sign }: { x: number; y: number; f: string; sign: boolean }) {
  return (
    <G x={x} y={y}>
      <R x={-7} y={-20} w={14} h={20} f={f} rx={5} />
      <C x={0} y={-27} r={7} f="sand" />
      <P d="M-8,-28 A8,8 0 0 1 8,-28 Z" f="star" />
      {sign && (
        <>
          <L d="M8,-12 L13,-46" s="tree-trunk" />
          <R x={0} y={-64} w={27} h={20} f="cabin" rx={3} sw={2} />
          <L d="M13,-59 L13,-53 M13,-49 L13,-48.5" s="bad" w={3.5} />
        </>
      )}
    </G>
  );
}

/** A gray warship, its guns to the left, with no flag; (0, 0) is the middle of its waterline. */
function Warship({ x, y, s = 1, flip = false }: { x: number; y: number; s?: number; flip?: boolean }) {
  return (
    <G x={x} y={y} s={s} flip={flip}>
      <L d="M14,-44 L14,-70 M4,-60 L24,-60 M8,-66 L20,-66" s="text" w={2.2} />
      <R x={-10} y={-46} w={34} h={14} f="muted" sw={1.8} />
      <R x={-18} y={-33} w={56} h={17} f="muted" sw={1.8} />
      <L d="M-4,-40 L18,-40" s="cabin" w={3.5} />
      <L d="M-42,-24 L-64,-33" s="text" w={4} />
      <P d="M-50,-16 Q-50,-28 -38,-28 L-28,-28 L-24,-16 Z" f="muted" sw={1.8} />
      <P d="M-76,-20 L62,-17 L56,8 L-58,8 Z" f="muted" sw={2} />
    </G>
  );
}

function Duck({ x, y, s = 1, flip = false }: { x: number; y: number; s?: number; flip?: boolean }) {
  return (
    <G x={x} y={y} s={s} flip={flip}>
      <P d="M-19,-4 Q-21,-15 -12,-11 Q-4,-16 2,-13 L14,-13 Q21,-4 12,4 Q-2,9 -13,4 Z" f="star" />
      <C x={9} y={-18} r={9.5} f="star" />
      <P d="M17,-20 L27,-17 L17,-13 Z" f="ops" />
      <C x={11} y={-20} r={1.8} f="cargo-edge" />
      <L d="M-9,-5 Q-3,1 4,-5" s="ops" w={2} />
    </G>
  );
}

/** A road sign on a post: a red board with a white arrow, as in the rate war's. */
function ArrowSign({ x, y, f, up }: { x: number; y: number; f: string; up: boolean }) {
  return (
    <G x={x} y={y}>
      <P d="M-24,-20 L12,-20 L28,0 L12,20 L-24,20 Z" f={f} />
      <C x={15} y={0} r={3.5} f="panel" />
      <L d={up ? 'M-8,9 L-8,-11 M-15,-3 L-8,-11 L-1,-3' : 'M-8,-11 L-8,9 M-15,2 L-8,10 L-1,2'} s="on-bad" w={4} />
    </G>
  );
}

/** A worried ship's captain holding both trouser pockets inside out; (0, 0) is between the feet. */
function Captain({ x, y }: { x: number; y: number }) {
  return (
    <G x={x} y={y}>
      <P d="M-15,-36 L15,-36 L16,0 L3,0 L0,-22 L-3,0 L-16,0 Z" f="agent-strong-shadow" sw={1.8} />
      <P d="M-15,-34 L-33,-30 L-30,-14 L-14,-24 Z M15,-34 L33,-30 L30,-14 L14,-24 Z" f="cabin" sw={1.8} />
      <L d="M-15,-58 L-36,-46 L-30,-30 M15,-58 L36,-46 L30,-30" s="cargo-edge" w={9} />
      <L d="M-15,-58 L-36,-46 L-31,-33 M15,-58 L36,-46 L31,-33" s="agent-strong" w={6} />
      {[-30, 30].map((hand) => (
        <g key={hand}>
          <C x={hand} y={-30} r={4} f="cabin" sw={1.2} />
          <C x={hand} y={-30} r={3.4} f="ops" o={0.35} />
        </g>
      ))}
      <R x={-17} y={-66} w={34} h={33} f="agent-strong" rx={7} sw={1.8} />
      {[-56, -46].map((b) => (
        <g key={b}>
          <C x={-5} y={b} r={1.8} f="star" />
          <C x={5} y={b} r={1.8} f="star" />
        </g>
      ))}
      <C x={0} y={-78} r={14} f="cabin" sw={1.8} />
      <C x={0} y={-78} r={13} f="ops" o={0.35} />
      <C x={-5} y={-78} r={1.9} f="cargo-edge" />
      <C x={5} y={-78} r={1.9} f="cargo-edge" />
      <L d="M-9,-84 L-4,-86 M9,-84 L4,-86 M-5,-69 Q0,-74 5,-69" s="cargo-edge" w={1.8} />
      <P d="M-18,-95 Q0,-108 18,-95 L14,-87 L-14,-87 Z" f="cabin" sw={1.8} />
      <R x={-15} y={-90} w={30} h={5} f="cargo-edge" rx={2} />
      <C x={0} y={-94} r={2.5} f="star" />
    </G>
  );
}

/** A politician with swept-back fair hair, a navy suit and a long red tie; (0, 0) is the waist. */
function Politician({ x, y }: { x: number; y: number }) {
  return (
    <G x={x} y={y}>
      <P d="M-30,0 Q-32,-40 -14,-44 L14,-44 Q32,-40 30,0 Z" f="agent-strong-shadow" s="text" sw={1.5} />
      <P d="M-9,-44 L9,-44 L0,-22 Z" f="cabin" />
      <P d="M-4,-42 L4,-42 L3,-36 L6,-6 L0,1 L-6,-6 L-3,-36 Z" f="bad" sw={1} />
      <P d="M-14,-62 Q-15,-44 0,-42 Q15,-44 14,-62 Q12,-76 0,-76 Q-12,-76 -14,-62 Z" f="cabin" sw={1.8} />
      <P d="M-14,-62 Q-15,-44 0,-42 Q15,-44 14,-62 Q12,-76 0,-76 Q-12,-76 -14,-62 Z" f="ops" o={0.4} />
      <P d="M-17,-58 Q-21,-74 -10,-80 Q4,-88 18,-80 Q24,-74 16,-70 Q4,-74 -8,-68 Q-13,-65 -13,-57 Z" f="star" s="ops" sw={1.8} />
      <L d="M-12,-74 Q0,-82 14,-77" s="ops" w={1.8} />
      <L d="M-9,-64 L-3,-63 M9,-64 L3,-63" s="ops" w={2.2} />
      <C x={-6} y={-59} r={1.6} f="cargo-edge" />
      <C x={6} y={-59} r={1.6} f="cargo-edge" />
      <C x={0} y={-50} r={2.8} f="cargo-edge" />
    </G>
  );
}

/** A percent sign, `s` 1 about 24 px tall. */
function Percent({ x, y, s = 1, f = 'cargo-edge' }: { x: number; y: number; s?: number; f?: string }) {
  return (
    <G x={x} y={y} s={s}>
      <L d="M-8,10 L8,-10" s={f} w={4} />
      <C x={-7} y={-6} r={4} f={f} />
      <C x={7} y={6} r={4} f={f} />
    </G>
  );
}

/** A four-pointed sparkle. */
function Sparkle({ x, y, s = 1, f = 'star' }: { x: number; y: number; s?: number; f?: string }) {
  return (
    <G x={x} y={y} s={s}>
      <P d="M0,-9 Q1.6,-1.6 9,0 Q1.6,1.6 0,9 Q-1.6,1.6 -9,0 Q-1.6,-1.6 0,-9 Z" f={f} />
    </G>
  );
}

/** A seagull sitting, facing right; (0, 0) is its feet. */
function Gull({ x, y, s = 1, flip = false }: { x: number; y: number; s?: number; flip?: boolean }) {
  return (
    <G x={x} y={y} s={s} flip={flip}>
      <L d="M-1,-4 L-1,0 M3,-4 L3,0" s="ops" w={1.8} />
      <P d="M-14,-11 Q-10,-17 0,-15 L8,-14 Q12,-6 4,-4 L-6,-4 Q-12,-6 -14,-11 Z" f="cabin" sw={1.2} />
      <C x={8} y={-18} r={5} f="cabin" sw={1.2} />
      <P d="M-12,-11 Q-4,-15 4,-12 Q-2,-7 -12,-11 Z" f="muted" />
      <P d="M12,-19 L18,-17 L12,-15 Z" f="ops" />
      <C x={9} y={-19} r={1.2} f="cargo-edge" />
    </G>
  );
}

const FlyingGull = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <G x={x} y={y} s={s}>
    <L d="M-12,-2 Q-6,-8 0,0 Q6,-8 12,-2" s="text" w={2.5} />
  </G>
);

// ---------- The 22 pictures, and those of second headlines ----------

/** A heavy sea's surface from x 0 to 420: swells `high` px tall, `long` px apart, their middle at `y`. */
const swellPath = (y: number, high: number, long: number) =>
  `M0,${y} ` + Array.from({ length: Math.ceil(420 / long) }, () => `q${long / 4},${-high} ${long / 2},0 q${long / 4},${high} ${long / 2},0`).join(' ');

/** A box adrift: tilted, its lower part under a swell's crest. */
function Adrift({ x, y, rot, f }: { x: number; y: number; rot: number; f: string }) {
  return (
    <G x={x} y={y} rot={rot}>
      <R x={-14} y={-12} w={28} h={17} f={f} sw={1.5} />
      <L d="M-7,-8 L-7,1 M0,-8 L0,1 M7,-8 L7,1" s="cargo-edge" w={1.1} />
    </G>
  );
}

const HEAD_PICTURES: Partial<Record<EventId, Record<string, () => ReactElement>>> = {
  accident: {
    // Heavy seas: a ship heeling on a tall swell, gaps in its top row, and the boxes it lost bobbing behind it.
    'ev.accident.head2': () => (
      <>
        <Sky />
        <G x={30} y={30} o={0.55}>
          <Cloud x={0} y={0} s={1.2} f="muted" />
        </G>
        <Cloud x={300} y={24} s={0.9} />
        <L d="M120,24 l26,-4 M136,36 l30,-5 M352,52 l24,-4" s="muted" w={2} o={0.6} />
        <P d={`${swellPath(84, 34, 140)} L420,140 L0,140 Z`} f="sea" />
        <Ship x={136} y={88} rot={-11} cells={[[-42, -30, 'cargo-1'], [-21, -30, 'cargo-2'], [0, -30, 'cargo-1'], [-42, -43, 'cargo-2']]} />
        <Adrift x={250} y={84} rot={-18} f="sales" />
        <Adrift x={304} y={98} rot={14} f="cargo-2" />
        <Adrift x={372} y={88} rot={-8} f="cargo-1" />
        <P d={`${swellPath(106, 22, 105)} L420,140 L0,140 Z`} f="sea" />
        <L d={swellPath(106, 22, 105)} s="wave" w={2.5} />
        {[[214, 72], [222, 64], [232, 70], [340, 84], [348, 78]].map(([x, y]) => (
          <C key={`${x},${y}`} x={x} y={y} r={3} f="wave" />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <L key={i} d={`M${30 + i * 104},${128 - (i % 2) * 6} q7,-6 14,0 q7,6 14,0`} s="wave" w={2.5} />
        ))}
      </>
    ),
  },
};

const PICTURES: Record<EventId, () => ReactElement> = {
  stuck: () => (
    <>
      <R x={0} y={0} w={420} h={140} f="sand" rx={0} />
      <R x={0} y={40} w={420} h={60} f="sea" rx={0} />
      <L d="M0,40 L420,40 M0,100 L420,100" s="tree-trunk" />
      {[30, 92, 340, 396].map((x, i) => (
        <L key={x} d={`M${x},${i % 2 ? 64 : 80} q6,-5 12,0 q6,5 12,0`} s="wave" w={2.5} />
      ))}
      <TopShip x={34} y={70} s={0.55} />
      <TopShip x={106} y={70} s={0.55} />
      <TopShip x={176} y={70} s={0.55} />
      <TopShip x={284} y={70} s={1.12} rot={52} />
      <G x={348} y={128}>
        <R x={-14} y={-10} w={28} h={9} f="cargo-edge" rx={4} />
        <R x={-9} y={-24} w={17} h={15} f="ops" rx={3} />
        <L d="M-8,-18 L-22,-30 L-30,-16" s="ops" w={4} />
      </G>
      <C x={52} y={18} r={8} f="tree" />
      <C x={64} y={22} r={6} f="tree-2" />
      <C x={206} y={122} r={7} f="tree" />
      <C x={392} y={20} r={8} f="tree-2" />
    </>
  ),

  drought: () => (
    <>
      <Sky />
      <C x={346} y={34} r={20} f="star" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <G key={a} x={346} y={34} rot={a}>
          <L d="M27,0 L35,0" s="star" w={4} />
        </G>
      ))}
      <P d="M0,56 L92,56 L112,140 L0,140 Z" f="sand" />
      <P d="M420,56 L328,56 L308,140 L420,140 Z" f="sand" />
      <P d="M106,114 L314,114 L308,140 L112,140 Z" f="sea" />
      <L d="M97,76 L108,76 M101,92 L112,92 M323,76 L312,76 M319,92 L308,92" s="tree-trunk" />
      <L
        d="M20,74 L34,88 L28,104 M34,88 L52,92 M60,112 L72,124 M372,78 L386,92 L380,110 M386,92 L402,96"
        s="tree-trunk"
        w={2.5}
      />
      <Ship x={210} y={119} s={1.05} cells={FULL.slice(0, 2)} />
    </>
  ),

  // Two warships fire at each other across the strait, and a container ship sails away from them.
  conflict: () => (
    <>
      <Sky />
      <Cloud x={110} y={26} s={0.8} />
      <Sea y={88} />
      <Ship x={62} y={104} s={0.72} />
      <L d="M112,124 L30,124 M40,117 L30,124 L40,131" s="cabin" w={3} dash="9 7" />
      <Warship x={206} y={100} s={0.72} flip />
      <Warship x={368} y={104} s={0.8} />
      <L d="M256,72 Q284,36 310,68" s="ops" w={3} dash="2 7" />
      <P d="M286,30 L291,40 L302,36 L298,47 L309,52 L298,57 L302,68 L291,64 L286,74 L281,64 L270,68 L274,57 L263,52 L274,47 L270,36 L281,40 Z" f="star" s="ops" sw={2.5} />
      <P d="M286,43 L289,49 L295,52 L289,55 L286,61 L283,55 L277,52 L283,49 Z" f="bad" />
    </>
  ),

  strike: () => (
    <>
      <Sky />
      <Cloud x={150} y={30} />
      <Sea y={92} />
      <Ship x={84} y={102} s={0.8} />
      <Quay x={206} y={96} w={214} />
      <Crane x={378} y={98} s={0.92} />
      <Worker x={232} y={122} f="agent" sign />
      <Worker x={268} y={126} f="sales" sign />
      <Worker x={304} y={121} f="accounting" sign />
      <Worker x={336} y={127} f="brand" sign={false} />
    </>
  ),

  // A queue of loaded ships waits off a full port.
  congestion: () => (
    <>
      <Sky />
      <Cloud x={46} y={28} />
      <Cloud x={196} y={22} s={0.8} />
      <Sea y={80} />
      <Quay x={300} y={92} w={120} />
      <Boxes
        cells={[
          [308, 80, 'cargo-1'],
          [328, 80, 'cargo-2'],
          [348, 80, 'sales'],
          [308, 68, 'cargo-2'],
          [328, 68, 'cargo-1'],
          [318, 56, 'sales'],
        ]}
      />
      <Crane x={394} y={94} s={0.88} />
      <Ship x={44} y={98} s={0.58} />
      <Ship x={126} y={98} s={0.58} />
      <Ship x={208} y={98} s={0.58} />
      <Ship x={74} y={128} s={0.72} />
      <Ship x={170} y={128} s={0.72} />
      <Ship x={262} y={128} s={0.72} />
    </>
  ),

  // A storm swirl over a rough sea; a palm bends in the wind and a ship waits at the quay.
  typhoon: () => (
    <>
      <Sky />
      <Sea y={96} />
      <L d="M6,112 q10,-12 20,0 M92,122 q10,-12 20,0 M176,114 q10,-12 20,0 M262,126 q10,-12 20,0" s="wave" w={3} />
      <Cloud x={34} y={30} s={1.25} />
      <Cloud x={92} y={24} s={1.1} />
      <L
        d="M40,52 L32,68 M58,54 L50,70 M76,52 L68,68 M94,50 L86,66 M112,48 L104,64 M130,50 L122,66"
        s="agent"
        w={2.5}
      />
      <G x={246} y={46} s={1.1}>
        <C x={0} y={0} r={9} f="brand-soft" s="muted" sw={5} />
        <L d="M9,0 C9,-20 -6,-30 -24,-26 M-9,0 C-9,20 6,30 24,26" s="muted" w={6} />
      </G>
      <L d="M290,34 q12,-7 24,0 q12,7 24,0 M298,58 q12,-7 24,0 M286,80 q12,-7 24,0 q12,7 24,0" s="cloud" w={3} />
      <Quay x={316} y={100} w={104} />
      <L d="M404,100 Q404,70 384,52" s="tree-trunk" w={5} />
      <P d="M384,52 Q360,40 340,48 Q362,46 384,52 Z" f="tree" sw={1.2} s="land-edge" />
      <P d="M384,52 Q366,58 348,72 Q370,62 384,52 Z" f="tree" sw={1.2} s="land-edge" />
      <P d="M384,52 Q368,28 350,26 Q366,36 384,52 Z" f="tree-2" sw={1.2} s="land-edge" />
      <P d="M384,52 Q390,34 380,22 Q384,38 384,52 Z" f="tree" sw={1.2} s="land-edge" />
      <Ship x={160} y={112} s={0.78} rot={-7} />
    </>
  ),

  // A small fire put out: smoke from the stern, a fireboat spraying water.
  accident: () => (
    <>
      <Sky />
      <Cloud x={34} y={30} />
      <Sea y={88} />
      <C x={232} y={42} r={10} f="muted" o={0.45} />
      <C x={244} y={28} r={13} f="muted" o={0.4} />
      <C x={262} y={16} r={15} f="muted" o={0.35} />
      <Ship x={180} y={102} />
      <P d="M224,54 Q216,44 222,32 Q226,40 230,38 Q236,46 228,54 Z" f="ops" />
      <P d="M224,54 Q221,47 225,42 Q229,48 228,54 Z" f="star" />
      <L d="M338,82 Q300,20 236,40 M338,82 Q306,36 240,52" s="agent" w={3} dash="6 6" />
      <G x={352} y={112}>
        <P d="M-30,-10 L30,-10 L24,6 L-26,6 Z" f="agent" sw={2} />
        <R x={-16} y={-26} w={22} h={16} f="cabin" rx={3} sw={1.5} />
        <R x={-12} y={-22} w={14} h={5} f="agent" rx={1} />
        <L d="M10,-12 L-10,-30" s="text" w={4} />
      </G>
    </>
  ),

  // A small pirate (a tricorn hat, an eye patch and a parrot) in a skiff, at the ladder up a ship many times the size.
  pirates: () => (
    <>
      <Sky />
      <Cloud x={34} y={30} />
      <Cloud x={132} y={20} s={0.7} />
      <Sea y={96} />
      <BigShip x={308} y={120} />
      <L
        d="M206,82 L214,124 M216,82 L224,124 M208,91 L218,91 M209,100 L219,100 M211,109 L221,109 M213,118 L223,118"
        s="cabin"
        w={2}
      />
      <G x={160} y={126} s={0.72}>
        <P d="M-42,-10 L42,-10 Q38,6 24,8 L-34,8 Z" f="tree-trunk" sw={2} />
        <R x={-50} y={-14} w={10} h={14} f="muted" rx={2} sw={1.5} />
        <R x={-8} y={-32} w={16} h={22} f="bad" rx={5} />
        <L d="M-8,-25 L8,-25 M-8,-18 L8,-18" s="cabin" w={2.5} />
        <C x={0} y={-40} r={8} f="sand" />
        <L d="M-8,-41 L8,-44" s="cargo-edge" w={1.8} />
        <C x={3} y={-42} r={3} f="cargo-edge" />
        <P d="M-16,-46 Q0,-40 16,-46 Q10,-60 0,-54 Q-10,-60 -16,-46 Z" f="cargo-edge" s="text" sw={1.5} />
        <L d="M8,-26 L22,-40" s="sand" w={4} />
        <G x={-12} y={-36}>
          <P d="M-4,8 Q-10,-2 -4,-8 Q4,-8 4,0 Q4,6 -4,8 Z" f="good" />
          <P d="M-4,8 L-8,16 L-2,10 Z" f="sales" />
          <C x={-1} y={-5} r={4} f="sales" />
          <P d="M-5,-6 L-10,-3 L-5,-2 Z" f="star" />
        </G>
      </G>
    </>
  ),

  // A carrier out of money: stacks of coins shrinking to none, its captain turning out empty pockets (a moth flies
  // out), and its ship at anchor with nothing aboard.
  bankrupt: () => (
    <>
      <Sky />
      <Cloud x={330} y={26} />
      <Sea y={92} />
      <Quay x={0} y={104} w={252} />
      {[5, 3, 1].flatMap((n, i) =>
        Array.from({ length: n }, (_, k) => (
          <R key={`${i}-${k}`} x={18 + i * 36} y={94 - k * 10} w={30} h={10} f="star" rx={4} sw={1.8} />
        )),
      )}
      <L d="M34,30 Q84,34 106,72 M92,68 L107,74 L111,58" s="bad" w={4.5} />
      <Captain x={176} y={112} />
      <L d="M211,66 Q222,60 224,46" s="muted" w={1.6} dash="2 4" />
      <G x={226} y={32} rot={15} s={0.8}>
        <P d="M0,0 Q-16,-14 -20,-2 Q-12,6 0,0 Z" f="muted" />
        <P d="M0,0 Q16,-14 20,-2 Q12,6 0,0 Z" f="muted" />
        <P d="M0,2 Q-10,4 -10,12 Q-4,12 0,2 Z" f="muted" o={0.7} />
        <P d="M0,2 Q10,4 10,12 Q4,12 0,2 Z" f="muted" o={0.7} />
        <R x={-2} y={-6} w={4} h={14} f="text" />
        <L d="M-1,-6 L-5,-12 M1,-6 L5,-12" s="text" w={1.5} />
      </G>
      <Ship x={336} y={108} cells={[]} />
      <L d="M378,106 L390,132" s="text" w={2} dash="3 3" />
      <L d="M382,131 Q390,139 398,131 M390,121 L390,134" s="text" w={2.5} />
    </>
  ),

  // Booking systems down: an error screen with a broken link and a bug crawling on it.
  cyber: () => (
    <>
      <Sky />
      <R x={14} y={18} w={96} h={70} f="panel" rx={6} sw={2} s="line" />
      <R x={20} y={24} w={84} h={58} f="sea" rx={3} />
      <Crane x={86} y={82} s={0.42} />
      <Ship x={50} y={78} s={0.36} />
      <R x={0} y={112} w={420} h={28} f="tree-trunk" rx={0} />
      <R x={154} y={8} w={190} h={96} f="muted" rx={10} />
      <R x={162} y={16} w={174} h={80} f="bad" rx={5} />
      <G x={249} y={56}>
        <R x={-46} y={-14} w={36} h={22} f="bad" rx={10} s="on-bad" sw={6} />
        <R x={10} y={-8} w={36} h={22} f="bad" rx={10} s="on-bad" sw={6} />
        <L d="M-4,-22 L-2,-14 M4,14 L6,22 M-10,16 L-4,10 M10,-20 L4,-12" s="on-bad" w={3} />
      </G>
      <R x={236} y={104} w={26} h={10} f="muted" rx={0} />
      <G x={312} y={88} rot={-30}>
        <L d="M-8,-6 L-12,-12 M0,-7 L0,-13 M8,-6 L12,-12 M-8,6 L-12,12 M0,7 L0,13 M8,6 L12,12" s="cargo-edge" w={2} />
        <C x={-12} y={0} r={6} f="tree-2" />
        <P d="M-6,-7 Q12,-8 14,0 Q12,8 -6,7 Z" f="tree" sw={1.5} />
        <C x={-14} y={-2} r={1.4} f="cabin" />
        <C x={-14} y={2} r={1.4} f="cabin" />
      </G>
      <R x={290} y={116} w={90} h={14} f="panel" rx={3} sw={1.5} s="line" />
      <L d="M298,123 L372,123" s="line" w={4} dash="6 4" />
    </>
  ),

  // Boxes stacked high, a fully loaded ship and a sign pointing up.
  peak: () => (
    <>
      <Sky />
      <Cloud x={344} y={30} s={0.9} />
      <Sea y={96} />
      <Quay x={0} y={96} w={196} />
      <Crane x={166} y={98} s={0.92} />
      <Boxes
        cells={[
          [74, 84, 'cargo-1'],
          [94, 84, 'sales'],
          [114, 84, 'cargo-2'],
          [74, 72, 'cargo-2'],
          [94, 72, 'cargo-1'],
          [114, 72, 'sales'],
          [84, 60, 'sales'],
          [104, 60, 'cargo-2'],
          [94, 48, 'cargo-1'],
        ]}
      />
      <ArrowSign x={36} y={46} f="good" up />
      <L d="M36,66 L36,96" s="tree-trunk" />
      <Ship
        x={290}
        y={112}
        s={0.95}
        cells={[
          ...FULL,
          [0, -43, 'cargo-2'],
          [-42, -56, 'sales'],
          [-21, -56, 'cargo-1'],
          [0, -56, 'sales'],
          [-31, -69, 'cargo-2'],
          [-10, -69, 'cargo-1'],
        ]}
      />
    </>
  ),

  // A phone with a shopping cart sends a stream of parcels to a ship.
  ecom: () => (
    <>
      <Sky />
      <Cloud x={186} y={24} s={0.8} />
      <Sea y={96} />
      <R x={30} y={12} w={70} h={120} f="accounting" rx={12} sw={2} />
      <R x={37} y={24} w={56} h={92} f="panel" rx={4} />
      <C x={65} y={124} r={3.5} f="panel" />
      <G x={65} y={58}>
        <L d="M-20,-14 L-13,-14 L-7,8 L15,8 M-11,-6 L19,-6 L15,4 L-8,4" s="brand" w={4} />
        <C x={-5} y={15} r={3.5} f="brand" />
        <C x={12} y={15} r={3.5} f="brand" />
      </G>
      <R x={44} y={92} w={42} h={14} f="brand" rx={7} />
      <L d="M104,64 Q190,10 270,62" s="tree-trunk" w={2} dash="2 7" />
      {[
        [132, 30, -12],
        [176, 18, 4],
        [222, 26, 14],
        [258, 50, 22],
      ].map(([x, y, r]) => (
        <G key={x} x={x} y={y} rot={r}>
          <R x={-10} y={-8} w={20} h={16} f="sand" rx={2} sw={1.5} />
          <L d="M0,-8 L0,8 M-10,-2 L10,-2" s="tree-trunk" w={2} />
        </G>
      ))}
      <Ship x={300} y={110} />
    </>
  ),

  // Boxes held at a barrier, each with a percent tag, while a politician at a podium shows a chart of higher rates.
  tariff: () => (
    <>
      <Sky />
      <Cloud x={176} y={26} s={0.8} />
      <R x={0} y={112} w={420} h={28} f="land" rx={0} />
      <BigBoxes
        cells={[
          [14, 82, 'cargo-1'],
          [70, 82, 'cargo-2'],
          [42, 52, 'sales'],
        ]}
      />
      {[
        [41, 98],
        [97, 98],
        [69, 68],
      ].map(([x, y]) => (
        <g key={x}>
          <C x={x} y={y} r={12} f="cabin" sw={1.8} />
          <Percent x={x} y={y} s={0.6} />
        </g>
      ))}
      <R x={136} y={62} w={11} h={52} f="text" rx={3} />
      {[0, 1, 2].map((i) => (
        <R key={i} x={147 + i * 18} y={70} w={18} h={9} f={i % 2 ? 'cabin' : 'bad'} rx={1} />
      ))}
      <Politician x={258} y={98} />
      <L d="M282,62 L312,58" s="text" w={13} />
      <L d="M282,62 L311,58" s="agent-strong-shadow" w={10} />
      <R x={310} y={14} w={92} h={84} f="cabin" rx={5} sw={2.2} />
      <Percent x={332} y={36} s={1.1} f="cargo-edge" />
      {[12, 24, 38].map((h, i) => (
        <R key={h} x={322 + i * 24} y={90 - h} w={17} h={h} f="hull" sw={1.5} />
      ))}
      <L d="M352,46 L388,26 M376,25 L389,25 L386,38" s="cargo-edge" w={3.5} />
      <C x={312} y={58} r={6} f="cabin" sw={1.5} />
      <C x={312} y={58} r={5.3} f="ops" o={0.4} />
      <P d="M222,100 L294,100 L287,138 L229,138 Z" f="tree-trunk" sw={2} />
      <R x={216} y={94} w={84} h={9} f="tree-trunk" rx={3} sw={2} />
      <L d="M236,94 L242,80" s="cabin" w={2.5} />
      <C x={243} y={78} r={4} f="cabin" />
    </>
  ),

  // A fuel pump with its gauge in the red, its hose running to a ship.
  fuel: () => (
    <>
      <Sky />
      <Cloud x={330} y={26} />
      <Sea y={92} />
      <Quay x={0} y={96} w={190} />
      <R x={46} y={24} w={66} h={86} f="bad" rx={8} sw={2} />
      <R x={40} y={104} w={78} h={10} f="muted" rx={3} />
      <G x={79} y={58}>
        <C x={0} y={0} r={22} f="cabin" sw={2} />
        <L d="M-15,8 A17,17 0 0 1 -12,-12" s="good" w={5} />
        <L d="M-9,-14 A17,17 0 0 1 9,-14" s="ops" w={5} />
        <L d="M12,-12 A17,17 0 0 1 15,8" s="bad" w={5} />
        <L d="M0,0 L14,-6" s="cargo-edge" w={3.5} />
        <C x={0} y={0} r={3.5} f="cargo-edge" />
      </G>
      <L d="M112,46 Q144,46 144,80 Q144,112 196,112 L236,104" s="text" w={5} />
      <P d="M232,98 L252,96 L254,104 L236,110 Z" f="muted" sw={1.5} />
      <G x={166} y={34}>
        <P d="M0,-20 Q14,-2 14,8 A14,14 0 0 1 -14,8 Q-14,-2 0,-20 Z" f="cargo-edge" s="text" sw={2} />
        <L d="M-6,4 A7,7 0 0 0 0,13" s="cloud" />
      </G>
      <Ship x={320} y={106} s={0.95} />
    </>
  ),

  rateWar: () => (
    <>
      <Sky />
      <Cloud x={330} y={26} />
      <Sea y={84} />
      <Ship x={250} y={88} s={0.62} cells={[]} />
      <Ship x={348} y={90} s={0.62} cells={[]} />
      <Ship x={202} y={108} s={0.74} cells={[]} />
      <Ship x={312} y={111} s={0.74} cells={[]} />
      <Ship x={252} y={131} s={0.86} cells={[]} />
      <Ship x={372} y={133} s={0.86} cells={[]} />
      <R x={0} y={96} w={128} h={44} f="sand" rx={0} />
      <R x={0} y={96} w={128} h={6} f="tree-trunk" rx={0} />
      <R x={76} y={80} w={26} h={17} f="cargo-1" sw={1.5} />
      <ArrowSign x={40} y={44} f="bad" up={false} />
    </>
  ),

  pandemic: () => (
    <>
      <Sky />
      <Cloud x={300} y={30} />
      <Sea y={104} />
      <R x={0} y={98} w={250} h={42} f="land" rx={0} />
      <P d="M24,98 L24,56 L52,40 L52,56 L80,40 L80,56 L108,40 L108,98 Z" f="accounting" />
      <R x={120} y={46} w={12} h={52} f="accounting" rx={1} />
      <R x={44} y={70} w={44} h={28} f="panel" />
      <L d="M46,77 L86,77 M46,84 L86,84 M46,91 L86,91" s="line" w={2.5} />
      <P d="M150,98 L150,62 L214,62 L214,98 Z" f="sales" />
      <P d="M144,62 L182,44 L220,62 Z" f="bad" />
      <R x={164} y={74} w={36} h={24} f="panel" />
      <L d="M166,80 L198,80 M166,87 L198,87" s="line" w={2.5} />
      <L d="M176,82 a6,6 0 0 1 12,0" s="text" />
      <R x={173} y={82} w={18} h={14} f="star" rx={3} />
      <L d="M60,80 a6,6 0 0 1 12,0" s="text" />
      <R x={57} y={80} w={18} h={14} f="star" rx={3} />
      <Ship x={334} y={116} s={0.8} cells={[]} />
      <L d="M300,118 L300,134 M293,129 Q300,138 307,129" s="text" />
    </>
  ),

  duck: () => (
    <>
      <Sky />
      <Cloud x={40} y={28} />
      <Cloud x={206} y={22} s={0.8} />
      <Sea y={78} />
      <Ship x={322} y={88} s={0.95} rot={-5} />
      <G x={244} y={92} rot={24}>
        <R x={-12} y={-9} w={26} h={16} f="cargo-2" sw={1.5} />
      </G>
      <Duck x={52} y={100} s={1.15} />
      <Duck x={112} y={122} s={1.35} />
      <Duck x={152} y={94} s={0.8} flip />
      <Duck x={196} y={122} s={1.05} />
      <Duck x={266} y={124} s={1.2} flip />
      <Duck x={24} y={130} s={0.9} />
      <Duck x={352} y={126} />
      <Duck x={398} y={116} s={0.8} flip />
    </>
  ),

  // The Wobblo: a round-bottomed toy rocking on its stand, sparkles and hearts around it, boxes of them waiting.
  toy: () => (
    <>
      <Sky />
      <Quay x={0} y={110} w={420} />
      <G x={150} y={108} s={0.88} rot={-8}>
        <P d="M0,-86 Q34,-86 38,-34 Q40,0 0,0 Q-40,0 -38,-34 Q-34,-86 0,-86 Z" f="accounting" sw={2} />
        <P d="M0,-50 Q24,-50 24,-22 Q22,-6 0,-6 Q-22,-6 -24,-22 Q-24,-50 0,-50 Z" f="cabin" />
        <C x={-12} y={-62} r={8} f="cabin" sw={1.5} />
        <C x={12} y={-62} r={8} f="cabin" sw={1.5} />
        <C x={-10} y={-61} r={3.5} f="cargo-edge" />
        <C x={14} y={-61} r={3.5} f="cargo-edge" />
        <L d="M-6,-46 Q0,-40 6,-46" s="cargo-edge" w={2.5} />
        <L d="M0,-86 Q-4,-96 4,-104" s="text" w={2.5} />
        <C x={4} y={-106} r={5} f="star" sw={1.5} />
      </G>
      <L d="M96,96 q-8,-14 0,-28 M204,96 q8,-14 0,-28" s="muted" w={3} />
      <Sparkle x={86} y={36} />
      <Sparkle x={222} y={28} s={1.3} />
      <Sparkle x={200} y={60} s={0.7} />
      <G x={240} y={56}>
        <P d="M0,6 Q-12,-2 -8,-8 Q-4,-12 0,-6 Q4,-12 8,-8 Q12,-2 0,6 Z" f="sales" />
      </G>
      <G x={60} y={62} s={0.8}>
        <P d="M0,6 Q-12,-2 -8,-8 Q-4,-12 0,-6 Q4,-12 8,-8 Q12,-2 0,6 Z" f="sales" />
      </G>
      {[
        [276, 82],
        [324, 82],
        [372, 82],
        [300, 54],
        [348, 54],
      ].map(([x, y]) => (
        <g key={`${x},${y}`}>
          <G x={x + 22} y={y + 4} s={0.3}>
            <P d="M0,-86 Q34,-86 38,-34 Q40,0 0,0 Q-40,0 -38,-34 Q-34,-86 0,-86 Z" f="accounting" />
            <C x={-12} y={-62} r={8} f="cabin" />
            <C x={12} y={-62} r={8} f="cabin" />
          </G>
          <R x={x} y={y} w={44} h={28} f="sand" rx={2} sw={1.5} />
          <L d={`M${x + 4},${y + 8} L${x + 40},${y + 8}`} s="tree-trunk" w={2} />
        </g>
      ))}
    </>
  ),

  // Seagulls sit all along a crane's boom; the ship waits offshore.
  gulls: () => (
    <>
      <Sky />
      <Cloud x={34} y={28} s={0.9} />
      <Sea y={96} />
      <Quay x={176} y={100} w={244} />
      <Ship x={78} y={110} s={0.72} />
      <G x={330} y={104}>
        <L d="M-18,0 L-18,-72 M18,0 L18,-72 M-18,-34 L18,-34 M-18,-34 L18,-72" s="ops" w={5} />
        <L d="M-112,-74 L34,-74 M0,-94 L-92,-74 M0,-94 L30,-74 M0,-94 L0,-74" s="ops" w={5} />
        <L d="M-80,-72 L-80,-52" s="text" w={2} />
      </G>
      {[228, 270, 292, 314, 340, 360].map((x, i) => (
        <Gull key={x} x={x} y={27.5} s={1.05} flip={i % 3 === 1} />
      ))}
      <Gull x={330} y={67.5} flip />
      <FlyingGull x={160} y={30} />
      <FlyingGull x={130} y={54} s={0.8} />
      <FlyingGull x={392} y={56} s={0.9} />
      <Gull x={260} y={100} s={1} flip />
      <Gull x={292} y={100} s={0.9} />
    </>
  ),

  // A ship half lost in fog, and a friendly ghost.
  ghost: () => (
    <>
      <Sky />
      <Sea y={96} />
      <Ship x={210} y={106} o={0.45} />
      <G x={0} y={0} o={0.85}>
        {[
          [4, 96, 1.2],
          [70, 100, 1],
          [150, 106, 1.3],
          [250, 104, 1.1],
          [330, 98, 1.2],
          [396, 102, 1],
          [40, 130, 1],
          [300, 132, 0.9],
        ].map(([x, y, s]) => (
          <Cloud key={x} x={x} y={y} s={s} />
        ))}
      </G>
      <G x={108} y={50} rot={-8}>
        <P
          d="M-20,22 L-20,-6 Q-20,-30 0,-30 Q20,-30 20,-6 L20,22 Q15,16 10,22 Q5,28 0,22 Q-5,16 -10,22 Q-15,28 -20,22 Z"
          f="cloud"
          sw={2}
        />
        <C x={-7} y={-8} r={3.5} f="cargo-edge" />
        <C x={7} y={-8} r={3.5} f="cargo-edge" />
        <C x={0} y={4} r={4} f="cargo-edge" />
      </G>
    </>
  ),

  // A friendly sea monster's humps across a strait; a ship waits for it to leave.
  monster: () => (
    <>
      <Sky />
      <Cloud x={190} y={24} s={0.8} />
      <P d="M0,86 L0,40 Q30,30 60,44 Q90,54 120,86 Z" f="land" />
      <P d="M420,86 L420,40 Q396,34 374,50 Q352,66 338,86 Z" f="land" />
      <C x={30} y={44} r={8} f="tree" />
      <C x={402} y={42} r={8} f="tree-2" />
      <Sea y={84} />
      <Ship x={64} y={116} s={0.7} />
      <P d="M146,108 Q164,64 182,108 Z" f="land-edge" sw={2} />
      <P d="M204,108 Q224,58 244,108 Z" f="land-edge" sw={2} />
      <C x={164} y={92} r={3} f="tree-2" />
      <C x={224} y={86} r={3.5} f="tree-2" />
      <L d="M268,110 Q272,72 292,58" s="cargo-edge" w={18} />
      <L d="M268,110 Q272,72 292,58" s="land-edge" w={14} />
      <G x={300} y={52}>
        <P d="M-12,4 Q-14,-14 4,-16 Q22,-16 26,-4 Q26,8 10,8 Q-6,10 -12,4 Z" f="land-edge" sw={2} />
        <P d="M-4,-14 L-6,-24 L2,-15 Z M6,-16 L8,-26 L12,-15 Z" f="star" />
        <C x={8} y={-6} r={3.5} f="panel" />
        <C x={9} y={-6} r={1.8} f="cargo-edge" />
        <L d="M14,2 Q20,4 24,0" s="cargo-edge" w={2} />
      </G>
      <L
        d="M136,110 q8,-6 16,0 M176,110 q8,-6 16,0 M196,110 q8,-6 16,0 M240,110 q8,-6 16,0 M262,112 q8,-6 16,0"
        s="wave"
        w={2.5}
      />
    </>
  ),

  // The company on a trade magazine's cover, with sparkles and camera flashes around it.
  cover: () => (
    <>
      <Sky />
      <G x={210} y={72} rot={-5}>
        <R x={-58} y={-60} w={116} h={128} f="line" rx={4} />
        <R x={-52} y={-64} w={112} h={128} f="cabin" rx={4} sw={2} />
        <R x={-44} y={-56} w={96} h={16} f="brand" rx={3} />
        <R x={-44} y={-34} w={96} h={58} f="sea" rx={3} />
        <R x={-44} y={-34} w={96} h={26} f="brand-soft" rx={3} />
        <C x={34} y={-22} r={7} f="star" />
        <Ship x={4} y={10} s={0.48} />
        <R x={-44} y={30} w={70} h={6} f="muted" rx={3} />
        <R x={-44} y={42} w={52} h={6} f="line" rx={3} />
        <R x={-44} y={52} w={60} h={6} f="line" rx={3} />
        <C x={44} y={44} r={14} f="star" s="ops" sw={2.5} />
        <P d="M44,35 L46.6,41 L53,41 L48,45 L50,52 L44,48 L38,52 L40,45 L35,41 L41.4,41 Z" f="ops" />
      </G>
      <Sparkle x={112} y={34} s={1.4} />
      <Sparkle x={92} y={96} s={0.9} />
      <Sparkle x={316} y={30} s={1.1} />
      <Sparkle x={334} y={104} s={1.5} />
      <Sparkle x={370} y={64} s={0.8} />
      <G x={54} y={60}>
        <R x={-22} y={-12} w={44} h={30} f="muted" rx={5} />
        <R x={-12} y={-18} w={14} h={8} f="muted" rx={2} />
        <C x={2} y={3} r={10} f="panel" />
        <C x={2} y={3} r={6} f="cargo-1" />
        <R x={12} y={-8} w={7} h={5} f="star" rx={1} />
        <L d="M14,-20 L22,-30 M22,-16 L34,-20 M10,-24 L10,-34" s="star" w={3} />
      </G>
    </>
  ),
};
