import { memo, useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import { parseSquare } from '../model/geometry.ts';
import { factor, useSettings } from '../lib/settings.ts';
import { floorTransform, floorType, FLOORS, readFloor } from '../model/floors.ts';
import { fontCss } from '../model/fonts.ts';
import type { RoomLabel } from '../model/labels.ts';
import { stackedObjects } from '../model/objects.ts';
import type { Grid } from '../model/puzzle.ts';
import { boardSquares, neighbors } from '../model/rooms.ts';
import { PlacedArt } from './ObjectArt.tsx';

/** Drawing shared by the board on screen and its thumbnails. One unit is one square. */
export const INK = '#221e27';

/** Pixels of paper around a board. The numbers and labels beside the rows sit on it. */
const MAT = 22;

/**
 * The sheet a board lies on. Its shadow is a few wide, faint lines: a blur over the whole board is slow
 * on a phone. Not for printing.
 */
export const Mat = memo(function Mat({ grid, scale }: { grid: Grid; scale: number }) {
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  const px = 1 / scale;
  const line = (color: string, extra: number, opacity: number, down = 0) => (
    <path
      d={paper}
      stroke={color}
      strokeWidth={(2 * MAT + extra) * px}
      strokeOpacity={opacity}
      transform={down ? `translate(0 ${down * px})` : undefined}
    />
  );
  return (
    <g fill="none" strokeLinejoin="round" pointerEvents="none">
      {line('var(--shade)', 14, 0.04, 6)}
      {line('var(--shade)', 7, 0.06, 4)}
      {line('var(--shade)', 2, 0.1, 2)}
      {line('var(--mat-edge)', 2, 1)}
      {line('var(--mat)', 0, 1)}
    </g>
  );
});

export function squaresPath(squares: string[]): string {
  return squares
    .map((square) => {
      const { row, column } = parseSquare(square);
      return `M${column} ${row}h1v1h-1z`;
    })
    .join('');
}

export function edgesPath(edges: string[]): string {
  return edges
    .map((edge) => {
      const [axis, row, column] = edge.split(':');
      return `M${column} ${row}${axis === 'h' ? 'h1' : 'v1'}`;
    })
    .join('');
}

/** When a part arrives in the opening animation, from 0 to 1. */
export const delay = (share: number) => ({ '--at': share.toFixed(3) }) as CSSProperties;

const stroke = (d: string, color: string, width = 0.02, opacity = 0.35) => (
  <path
    d={d}
    fill="none"
    stroke={color}
    strokeWidth={width}
    strokeOpacity={opacity}
    strokeLinecap="round"
  />
);

/** One square of each floor, drawn over its color. */
const TEXTURES: Record<string, ReactNode> = {
  wood: stroke('M0 .25H1M0 .5H1M0 .75H1M0 0H1M.3 0V.25M.75 .25V.5M.15 .5V.75M.6 .75V1', '#5b3d1e'),
  // Worn, or the joints would look just like the lines between squares.
  tile: (
    <>
      <path d="M.5 0H1V.5H.5z" fill="#5f5a55" fillOpacity=".07" />
      <path d="M0 .5H.13L.09 .58L0 .62zM.5 1V.9L.58 .94L.62 1z" fill="#5f5a55" fillOpacity=".22" />
      {stroke('M0 0H1M0 .5H1M0 0V1M.5 0V1', '#5f5a55', 0.018, 0.26)}
      {stroke(
        'M.14 0L.2 .13L.15 .24L.27 .35L.25 .5M.2 .13L.32 .17M1 .68L.86 .72L.8 .84L.66 .87M.8 .84L.84 1M.62 .1L.7 .19M.12 .8L.24 .74',
        '#5f5a55',
        0.02,
        0.45,
      )}
    </>
  ),
  checker: <path d="M0 0h.5v.5H0zM.5 .5H1V1H.5z" fill="#6d5a86" fillOpacity=".3" />,
  carpet: stroke(
    'M.1 .12h.06M.35 .3h.06M.6 .1h.06M.85 .32h.06M.12 .58h.06M.4 .75h.06M.65 .55h.06M.88 .8h.06',
    '#5a2b2b',
    0.04,
  ),
  stone: stroke(
    'M0 .3L.28 .22L.4 0M.28 .22L.42 .55L.12 .72L0 .62M.42 .55L.75 .5L.88 .2L1 .3M.88 .2L.72 0M.75 .5L.85 .8L1 .62M.85 .8L.7 1M.12 .72L.4 1',
    '#4f4a48',
    0.025,
    0.45,
  ),
  concrete: stroke('M.2 .2v.01M.7 .35v.01M.4 .7v.01M.85 .8v.01M.1 .9v.01', '#55534f', 0.04),
  grass: stroke(
    'M.15 .3l.03 -.1M.21 .3l.05 -.08M.62 .2l.02 -.1M.68 .2l.05 -.07M.42 .68l.02 -.11M.48 .68l.06 -.08M.82 .82l.02 -.1M.88 .82l.05 -.07M.1 .9l.03 -.1',
    '#3f7a2c',
    0.028,
    0.6,
  ),
  flowers: (
    <>
      {[
        [0.2, 0.22, '#d8538f'],
        [0.68, 0.16, '#f7e3ee'],
        [0.44, 0.52, '#c93f7d'],
        [0.86, 0.58, '#d8538f'],
        [0.16, 0.78, '#f7e3ee'],
        [0.62, 0.86, '#d8538f'],
      ].map(([x, y, fill]) => (
        <circle key={`${x}`} cx={x} cy={y} r=".075" fill={`${fill}`} fillOpacity=".75" />
      ))}
    </>
  ),
  wheat: stroke(
    'M.1 .4l.1 -.25M.3 .3l.08 -.22M.55 .42l.1 -.26M.8 .3l.08 -.22M.2 .85l.1 -.25M.45 .92l.08 -.24M.7 .85l.1 -.25M.92 .95l.06 -.2',
    '#a87410',
    0.04,
    0.5,
  ),
  dirt: stroke('M.15 .2h.1M.6 .3h.14M.3 .6h.12M.75 .75h.1M.1 .88h.08', '#6b4524', 0.035),
  sand: stroke('M0 .3Q.25 .2 .5 .3T1 .3M0 .75Q.25 .65 .5 .75T1 .75', '#a8812f', 0.02),
  snow: stroke(
    'M.2 .25v.01M.6 .15v.01M.85 .45v.01M.4 .6v.01M.12 .8v.01M.7 .85v.01',
    '#7fa6bf',
    0.06,
  ),
  ice: stroke('M.1 .35L.35 .1M.2 .4L.4 .2M.6 .85L.9 .55M.75 .9L.92 .73', '#5a9dbb', 0.025, 0.55),
  water: stroke(
    'M.05 .25Q.15 .15 .25 .25T.45 .25M.55 .5Q.65 .4 .75 .5T.95 .5M.1 .8Q.2 .7 .3 .8T.5 .8',
    '#fff',
    0.035,
    0.75,
  ),
  road: stroke('M.3 .2v.01M.75 .3v.01M.2 .65v.01M.6 .75v.01M.9 .9v.01', '#3b3b45', 0.045, 0.3),
  lava: stroke('M0 .4Q.2 .2 .45 .4T1 .35M.3 1Q.35 .7 .65 .75T1 .8', '#fbd35a', 0.05, 0.8),
  planks: stroke(
    'M0 0H1M0 .5H1M.35 0V.5M.8 .5V1M.1 .2H.25M.5 .3H.75M.2 .75H.5',
    '#5b3d1e',
    0.022,
    0.4,
  ),
  boards: stroke(
    'M0 .02H.6L1 0M0 .34L.5 .32L1 .35M0 .68L.4 .66L1 .67M.22 .02L.24 .33M.7 .33L.68 .67M.4 .66L.42 1M.08 .16H.16M.5 .48L.6 .52M.8 .84H.92',
    '#3f2c1c',
    0.028,
    0.45,
  ),
  smalltile: (
    <>
      <path
        d="M.25 0H.5V.25H.25zM.75 .25H1V.5H.75zM0 .5H.25V.75H0zM.5 .75H.75V1H.5z"
        fill="#4f6462"
        fillOpacity=".1"
      />
      <path d="M.5 .25H.62L.5 .36zM.25 1V.9L.34 1z" fill="#4f6462" fillOpacity=".3" />
      {stroke('M0 0H1M0 .25H1M0 .5H1M0 .75H1M0 0V1M.25 0V1M.5 0V1M.75 0V1', '#4f6462', 0.015, 0.26)}
      {stroke(
        'M.06 0L.11 .1L.07 .17L.14 .25M.75 .08L.86 .13L.9 .25M.25 .4L.34 .36L.41 .43L.5 .41M.55 .5L.61 .6L.57 .67L.64 .75M.75 .9L.85 .85L.91 .92L1 .88M.05 .75L.1 .86L.2 .9',
        '#4f6462',
        0.018,
        0.5,
      )}
    </>
  ),
  diamond: stroke('M0 .5L.5 0L1 .5L.5 1Z', '#6a5740', 0.022, 0.4),
  lozenge: stroke('M0 0L.5 1L1 0M0 1L.5 0L1 1', '#5e4a6a', 0.02, 0.35),
  cracked: stroke(
    'M0 0H1M0 .5H1M0 0V1M.5 0V1M.08 .1L.2 .2L.17 .3L.34 .44M.62 .56L.7 .72L.86 .76L.92 .94M.8 0L.74 .14L.84 .24',
    '#4f4a45',
    0.02,
    0.4,
  ),
  ornate: (
    <>
      <path d="M.5 .14L.86 .5L.5 .86L.14 .5Z" fill="#8f3a3a" fillOpacity=".3" />
      {stroke(
        'M.5 .14L.86 .5L.5 .86L.14 .5ZM.5 .32Q.68 .5 .5 .68Q.32 .5 .5 .32ZM0 .16Q.16 .16 .16 0M.84 0Q.84 .16 1 .16M0 .84Q.16 .84 .16 1M.84 1Q.84 .84 1 .84',
        '#6b2f2a',
        0.022,
        0.55,
      )}
    </>
  ),
  brick: stroke(
    'M0 0H1M0 .25H1M0 .5H1M0 .75H1M.5 0V.25M0 .25V.5M.5 .5V.75M0 .75V1',
    '#fff3e6',
    0.03,
    0.6,
  ),
  paving: stroke('M0 0H1M0 .6H1M.6 0V.6M0 0V.6M.3 .6V1', '#6d6452', 0.025, 0.4),
  cobble: (
    <g fill="#c6c3c0" stroke="#55514f" strokeOpacity=".5" strokeWidth=".022">
      {[
        [0.2, 0.18],
        [0.55, 0.16],
        [0.84, 0.24],
        [0.16, 0.5],
        [0.48, 0.48],
        [0.8, 0.56],
        [0.24, 0.82],
        [0.58, 0.82],
        [0.88, 0.86],
      ].map(([x, y]) => (
        <ellipse key={`${x}`} cx={x} cy={y} rx=".14" ry=".12" />
      ))}
    </g>
  ),
  tallgrass: stroke(
    'M.1 .45L.06 .12M.14 .45V.05M.18 .45L.26 .14M.6 .4L.55 .08M.64 .4L.66 .03M.68 .4L.78 .12M.32 .92L.27 .58M.36 .92V.52M.4 .92L.5 .6M.8 .97L.75 .64M.84 .97L.86 .58M.88 .97L.95 .68',
    '#33691f',
    0.032,
    0.6,
  ),
  leaves: (
    <>
      {[
        [0.2, 0.2, '#c0562a', 20],
        [0.66, 0.14, '#d9822b', -40],
        [0.46, 0.46, '#a8452a', 70],
        [0.84, 0.52, '#c0562a', -10],
        [0.16, 0.74, '#d9822b', -60],
        [0.62, 0.84, '#a8452a', 35],
      ].map(([x, y, fill, turn]) => (
        <ellipse
          key={`${x}`}
          rx=".085"
          ry=".045"
          fill={`${fill}`}
          fillOpacity=".75"
          transform={`translate(${x} ${y}) rotate(${turn})`}
        />
      ))}
    </>
  ),
  mud: stroke(
    'M.1 .25Q.25 .15 .4 .25M.55 .5Q.7 .4 .85 .5M.15 .75Q.3 .65 .45 .75M.75 .15v.01M.75 .85v.01',
    '#4a2e1e',
    0.04,
    0.45,
  ),
  marsh: (
    <>
      <ellipse cx=".3" cy=".3" rx=".2" ry=".1" fill="#5b93a6" fillOpacity=".7" />
      <ellipse cx=".72" cy=".78" rx=".2" ry=".1" fill="#5b93a6" fillOpacity=".7" />
      {stroke(
        'M.66 .4L.62 .16M.7 .4V.12M.74 .4L.8 .18M.18 .9L.14 .64M.22 .9V.6M.26 .9L.32 .66',
        '#3f6233',
        0.03,
        0.7,
      )}
    </>
  ),
  waves: stroke(
    'M0 .18Q.125 .04 .25 .18T.5 .18T.75 .18T1 .18M0 .5Q.125 .36 .25 .5T.5 .5T.75 .5T1 .5M0 .83Q.125 .69 .25 .83T.5 .83T.75 .83T1 .83',
    '#fff',
    0.035,
    0.65,
  ),
  track: stroke(
    'M0 .5H.35M.65 .5H1M.2 .2v.01M.75 .25v.01M.3 .8v.01M.85 .8v.01',
    '#fbfaf5',
    0.05,
    0.7,
  ),
};

/**
 * Textures and shadows for one board. Their names start with `id`, because the page can hold several
 * boards, and a name that leads into a hidden one draws nothing.
 */
export function BoardDefs({ id: board }: { id: string }) {
  const shadow = useSettings().shadow / 50;
  return (
    <defs>
      <pattern id={`${board}-planks`} width="1" height="1" patternUnits="userSpaceOnUse">
        <path
          d="M0 .25H1M0 .5H1M0 .75H1M.3 0V.25M.75 .25V.5M.15 .5V.75M.6 .75V1"
          stroke="#5b3d1e"
          strokeOpacity=".07"
          strokeWidth=".015"
        />
      </pattern>
      {FLOORS.map(({ id }) => (
        <pattern
          key={id}
          id={`${board}-floor-${id}`}
          width="1"
          height="1"
          patternUnits="userSpaceOnUse"
        >
          {TEXTURES[id]}
        </pattern>
      ))}
      <filter id={`${board}-resting`} x="-20%" y="-20%" width="150%" height="150%">
        <feDropShadow
          dx=".04"
          dy=".06"
          stdDeviation=".035"
          floodColor={INK}
          floodOpacity={0.35 * shadow}
        />
      </filter>
      <filter id={`${board}-label`} x="-15%" y="-30%" width="130%" height="190%">
        <feDropShadow
          dx="0"
          dy=".035"
          stdDeviation=".03"
          floodColor={INK}
          floodOpacity={Math.min(1, 0.35 * shadow)}
        />
      </filter>
      <filter id={`${board}-lifted`} x="-30%" y="-30%" width="170%" height="190%">
        <feDropShadow
          dx=".08"
          dy=".22"
          stdDeviation=".09"
          floodColor={INK}
          floodOpacity={Math.min(1, 0.4 * shadow)}
        />
      </filter>
    </defs>
  );
}

/** Squares of each painted floor. */
function floorAreas(grid: Grid) {
  const areas = new Map<string, string[]>();
  for (const [square, floor] of Object.entries(grid.floors)) {
    areas.set(floor, [...(areas.get(floor) ?? []), square]);
  }
  return [...areas].map(([floor, squares]) => ({
    ...floorType(floor),
    path: squaresPath(squares),
    transform: floorTransform(floor),
    /** Ends the name of its pattern. One that isn't scaled or turned uses that of the type. */
    pattern: floorTransform(floor) ? floor.replace('~', '-') : readFloor(floor).base,
  }));
}

/** Drawn a second time when it should be stronger than it was made. */
function Texture(props: { d: string; pattern: string; strength: number }) {
  const { d, pattern, strength } = props;
  return (
    <>
      {strength > 0 && <path d={d} fill={`url(#${pattern})`} fillOpacity={Math.min(1, strength)} />}
      {strength > 1 && <path d={d} fill={`url(#${pattern})`} fillOpacity={strength - 1} />}
    </>
  );
}

/**
 * `defs` is the id of the board's `BoardDefs`. Without tints, rooms are white, for printing in gray.
 * On paper the grid lines need more ink than on a screen. `solid` leaves out all patterns.
 */
export function Floor(props: {
  grid: Grid;
  defs: string;
  tints?: boolean;
  onPaper?: boolean;
  solid?: boolean;
}) {
  const { grid, defs, tints = true, onPaper = false } = props;
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  const floors = useMemo(() => floorAreas(grid), [grid]);
  const { texture } = useSettings();
  const strength = props.solid ? 0 : texture / 50;
  return (
    <>
      <path d={paper} fill={tints ? '#fffdf6' : '#fff'} />
      {(tints ? grid.rooms : []).map((room, i) => {
        // Squares with their own floor get that texture instead of the plain boards.
        const plain = squaresPath(room.squares.filter((square) => !grid.floors[square]));
        const area = squaresPath(room.squares);
        return (
          <g key={room.id} className="room-floor" style={delay(i / grid.rooms.length)}>
            {/* The thin outline hides hairline gaps between neighboring squares. */}
            <path d={area} fill={room.tint} stroke={room.tint} strokeWidth=".02" />
            <Texture d={plain} pattern={`${defs}-planks`} strength={strength} />
          </g>
        );
      })}
      {floors.map(({ id, path, color, tinted, transform, pattern }) => (
        <g key={id}>
          {transform && (
            <pattern
              id={`${defs}-floor-${pattern}`}
              href={`#${defs}-floor-${readFloor(id).base}`}
              patternTransform={transform}
            />
          )}
          <path
            d={path}
            fill={color}
            fillOpacity={tinted ? 0.45 : 1}
            stroke={color}
            strokeWidth={tinted ? 0 : 0.02}
          />
          <Texture d={path} pattern={`${defs}-floor-${pattern}`} strength={strength} />
        </g>
      ))}
      <path
        d={paper}
        fill="none"
        stroke="#5d5245"
        strokeOpacity={onPaper ? 0.5 : 0.24}
        strokeWidth=".02"
      />
    </>
  );
}

/** Squares of a floor type, for its button. */
export function FloorSwatch({ id }: { id: string }) {
  const pattern = useId();
  return (
    <svg viewBox="0 0 1 1" className="h-9 w-9 rounded-md" aria-hidden="true">
      <rect width="1" height="1" fill={id ? floorType(id).color : '#fffdf6'} />
      <pattern
        id={pattern}
        width="1"
        height="1"
        patternUnits="userSpaceOnUse"
        patternTransform={floorTransform(id) || undefined}
      >
        {TEXTURES[readFloor(id).base]}
      </pattern>
      <rect width="1" height="1" fill={`url(#${pattern})`} />
      <rect
        width="1"
        height="1"
        rx=".17"
        fill="none"
        stroke={INK}
        strokeOpacity=".45"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const OPENING = { door: '#c98a4b', window: '#d6eef7' };

export function Walls({ grid }: { grid: Grid }) {
  const { wallSize, shadow } = useSettings();
  const size = factor(wallSize, 0.5, 1.8);
  const { solid, light, openings } = useMemo(() => {
    const squares = boardSquares(grid);
    const onBoard = new Set(squares);
    const border = squares.flatMap((square) =>
      neighbors(square, onBoard)
        .filter((next) => !next.square)
        .map((next) => next.edge),
    );
    const edges = Object.entries(grid.edges);
    const inner = edges.filter(([, type]) => type !== 'light').map(([edge]) => edge);
    return {
      solid: edgesPath([...border, ...inner]),
      light: edgesPath(edges.filter(([, type]) => type === 'light').map(([edge]) => edge)),
      openings: edges.filter(([, type]) => type === 'door' || type === 'window'),
    };
  }, [grid]);
  return (
    <g fill="none" strokeLinecap="round">
      {light && (
        <>
          <path d={light} stroke="#fff" strokeWidth=".07" />
          <path d={light} stroke="#c2564a" strokeWidth=".07" strokeDasharray=".09 .16" />
        </>
      )}
      <path
        d={solid}
        stroke={INK}
        strokeOpacity={(0.1 * shadow) / 50}
        strokeWidth={0.15 * size}
        transform="translate(.05 .075)"
      />
      <path
        d={solid}
        stroke={INK}
        strokeOpacity={(0.16 * shadow) / 50}
        strokeWidth={0.1 * size}
        transform="translate(.03 .045)"
      />
      <path d={solid} stroke={INK} strokeWidth={0.1 * size} />
      {openings.map(([edge, type]) => {
        const [axis, row, column] = edge.split(':');
        const turn = axis === 'v' ? ' rotate(90)' : '';
        return (
          <g key={edge} transform={`translate(${column} ${row})${turn}`} strokeLinecap="butt">
            <rect
              x=".17"
              y="-.085"
              width=".66"
              height=".17"
              rx=".03"
              fill={OPENING[type as 'door' | 'window']}
              stroke={INK}
              strokeWidth=".035"
            />
            {type === 'door' ? (
              <circle cx=".72" cy="0" r=".035" fill={INK} />
            ) : (
              <path d="M.17 0H.83M.5 -.08V.08" stroke={INK} strokeWidth=".025" />
            )}
          </g>
        );
      })}
    </g>
  );
}

export function NameBox(props: {
  label: RoomLabel;
  lit?: boolean;
  /** With the dot for a note. */
  noted?: boolean;
  /** The id of the board's `BoardDefs`, for the shadow. Left out for printing. */
  defs?: string;
}) {
  const { label, lit = false } = props;
  const { x, y, width, height } = label;
  const look = useSettings();
  const size = factor(look.labelSize, 0.6, 1.5);
  const font = label.font ?? look.labelFont;
  return (
    <g transform={`translate(${x} ${y}) scale(${size}) translate(${-x} ${-y})`}>
      <g className={label.named ? undefined : 'name-hint'}>
        <rect
          x={x - width / 2}
          y={y - height / 2}
          width={width}
          height={height}
          rx={height / 2}
          filter={props.defs && label.named ? `url(#${props.defs}-label)` : undefined}
          fill={lit ? '#ffeaa8' : '#fff'}
          stroke={lit ? '#f0a500' : INK}
          strokeWidth={lit ? 0.04 : label.named ? 0.022 : 0.014}
          strokeDasharray={label.named ? undefined : '.05 .04'}
        />
        <text
          x={x}
          y={y}
          dy=".35em"
          textAnchor="middle"
          fontSize={label.fontSize}
          fontFamily={fontCss(font)}
          // Wider letters than the box was measured for are squeezed into it.
          textLength={font === 'sans' ? undefined : label.text.length * label.fontSize * 0.54}
          lengthAdjust="spacingAndGlyphs"
          fontWeight={label.named ? 700 : 500}
          letterSpacing={label.named ? '-.012em' : undefined}
          fill={label.named ? INK : '#6b6272'}
        >
          {label.text}
        </text>
        {props.noted && (
          <circle
            cx={x + width / 2}
            cy={y - height / 2}
            r=".08"
            fill="#d2553f"
            stroke="#fff"
            strokeWidth=".02"
          />
        )}
      </g>
    </g>
  );
}

/** A small still picture of a board, for the library. */
export function Thumbnail(props: { grid: Grid; className?: string; children?: ReactNode }) {
  const { grid, className } = props;
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  return (
    <svg
      viewBox={`-0.1 -0.1 ${grid.columns + 0.2} ${grid.rows + 0.2}`}
      className={className}
      aria-hidden="true"
    >
      <path d={paper} fill="#fffdf6" />
      {grid.rooms.map((room) => (
        <path
          key={room.id}
          d={squaresPath(room.squares)}
          fill={room.tint}
          stroke={room.tint}
          strokeWidth=".02"
        />
      ))}
      {floorAreas(grid).map(({ id, path, color, tinted }) => (
        <path key={id} d={path} fill={color} fillOpacity={tinted ? 0.45 : 1} />
      ))}
      <path d={paper} fill="none" stroke="#5d5245" strokeOpacity=".3" strokeWidth=".02" />
      {stackedObjects(grid).map((object) => (
        <PlacedArt key={object.id} object={object} />
      ))}
      <Walls grid={grid} />
      {props.children}
    </svg>
  );
}

/** Numbers for rows and columns, on the sides where the player's own labels aren't. */
export function LineNumbers({ grid, scale }: { grid: Grid; scale: number }) {
  if (!useSettings().lineNumbers) return null;
  const px = 1 / scale;
  const look = { fontSize: Math.min(12 * px, 0.5), fontWeight: 600, fill: 'currentColor' };
  return (
    <g opacity=".8" pointerEvents="none">
      {Array.from({ length: grid.rows }, (_, i) => (
        <text key={i} x={grid.columns + 9 * px} y={i + 0.5} dy=".35em" {...look}>
          {i + 1}
        </text>
      ))}
      {Array.from({ length: grid.columns }, (_, i) => (
        <text key={i} x={i + 0.5} y={grid.rows + 9 * px} dy=".75em" textAnchor="middle" {...look}>
          {i + 1}
        </text>
      ))}
    </g>
  );
}
