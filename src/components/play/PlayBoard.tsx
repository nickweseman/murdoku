import { memo, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Assets } from '../../model/assets.ts';
import type { BoardState, SquareMarks, Symbol } from '../../model/attempt.ts';
import { parseSquare } from '../../model/geometry.ts';
import { labelAt, roomLabels, type RoomLabel } from '../../model/labels.ts';
import { objectBounds, stackedObjects } from '../../model/objects.ts';
import {
  blockedSquares,
  furnishedSquares,
  gridSquare,
  marginTexts,
  markLayout,
  markSquares,
  openSquares,
  shownMarks,
  squaresBetween,
  startAction,
  type MarkAction,
  type MarkTool,
} from '../../model/play.ts';
import type { Grid, Person } from '../../model/puzzle.ts';
import { boardSquares } from '../../model/rooms.ts';
import { outlineEdges } from '../../model/selection.ts';
import {
  BoardDefs,
  delay,
  edgesPath,
  Floor,
  INK,
  Mat,
  NameBox,
  squaresPath,
  Walls,
  LineNumbers,
} from '../BoardArt.tsx';
import { factor, useSettings } from '../../lib/settings.ts';
import { fontCss } from '../../model/fonts.ts';
import { PlacedArt } from '../ObjectArt.tsx';
import { PortraitArt } from '../Portrait.tsx';
import { useViewport, ZoomButtons, type Pinch, type View } from '../useViewport.tsx';

/** Whoever a mark can belong to: a person, or a custom row with its symbol. */
export interface Owner {
  id: string;
  /** Initial or symbol. */
  mark: string;
  name: string;
  color: string;
  person?: Person;
}

/** What to light up, for a clue, a rule or the squares and places being chosen. */
export interface Lit {
  squares: Set<string>;
  rooms: Set<string>;
  objects: Set<string>;
  /** The whole grid, when its name is in the clue. */
  isWhole: boolean;
}

interface Props {
  grid: Grid;
  /** Custom objects can finish loading after the board, and decide which squares are open. */
  assets: Assets;
  board: BoardState;
  owners: Map<string, Owner>;
  ownerId?: string;
  /** `tap` reports a tapped square and marks nothing. `squares` chooses squares. */
  tool: MarkTool | 'tap' | 'squares';
  /** Choosing for a rule or a fill, when the right button does nothing. */
  busy: boolean;
  /** The tool to show on the square under the mouse. */
  ghost?: MarkTool | 'place' | 'squares';
  symbol: Symbol;
  /** For the eraser: only the chosen owner's marks. */
  eraseOwner: boolean;
  shaded: Set<string>;
  lit: Lit;
  chosen: Set<string>;
  cursor?: string;
  /** Rooms with a note. */
  noted: Set<string>;
  /** Looking only, for a preview or a second try. */
  still?: boolean;
  onPress?: () => void;
  onMark?: (squares: string[], action: MarkAction) => void;
  onChoose?: (squares: string[], on: boolean) => void;
  /** Also called when the tool had nothing to do there. `point` is 0..1 inside the square. */
  onTap?: (square: string, shift: boolean, point?: { x: number; y: number }) => void;
  onHold?: (square: string) => void;
  onBlocked?: (name: string) => void;
  /** Whether room names can be tapped. Otherwise a tap goes to the square underneath. */
  namesOpen: boolean;
  onRoom?: (roomId: string, shift: boolean) => void;
  onMargin?: (side: 'rows' | 'columns', line: number, shift: boolean) => void;
  /** How the board puts itself together, the first time it is played. */
  opening?: 'pop' | 'falling';
}

/** Everybody a mark can belong to: the people, and the custom rows of the board that is shown. */
export function ownersOf(people: Person[], custom: BoardState['lists']['custom']) {
  const all = new Map<string, Owner>();
  for (const person of people) {
    const { id, initial, name, color } = person;
    all.set(id, { id, mark: initial || '?', name: name || 'No name', color, person });
  }
  for (const { id, symbol: mark, name, color } of custom) {
    all.set(id, { id, mark, name: name || 'Unnamed row', color });
  }
  return all;
}

const MARGIN = 30;
const SLOP = 7;
const HOLD_MS = 480;

type Gesture =
  | {
      kind: 'stroke';
      action: MarkAction | undefined;
      tool: MarkTool;
      label?: RoomLabel;
      point?: { x: number; y: number };
    }
  | { kind: 'choose'; on: boolean; label?: RoomLabel }
  | {
      kind: 'tap';
      square?: string;
      point?: { x: number; y: number };
      label?: RoomLabel;
      margin?: ['rows' | 'columns', number];
    }
  | { kind: 'pan'; view: View }
  | { kind: 'pinch'; start: Pinch }
  | { kind: 'done' };

export function PlayBoard(props: Props) {
  const { grid, assets, board, owners, ownerId, tool, still } = props;
  const look = useSettings();
  const viewport = useViewport(grid, MARGIN);
  const { frame, view, toFrame, toBoard, pointers } = viewport;
  const [stroke, setStrokeState] = useState<{ squares: string[]; action?: MarkAction }>();
  const strokeRef = useRef(stroke);
  const setStroke = (next: typeof stroke) => {
    strokeRef.current = next;
    setStrokeState(next);
  };
  const [hover, setHover] = useState<string>();
  /** The room whose name is under the mouse. */
  const [pointedRoom, setPointedRoom] = useState<string>();
  const stopHovering = () => {
    setHover(undefined);
    setPointedRoom(undefined);
  };
  const gesture = useRef<Gesture>(undefined);
  const pressed = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  /** Shift was down when it was pressed. It may be let go before the button. */
  const shifted = useRef(false);
  const holding = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => () => clearTimeout(holding.current), []);

  // Only names that show. The others would take taps without being seen.
  const labels = useMemo(() => roomLabels(grid).filter((label) => label.named), [grid]);
  const open = useMemo(() => openSquares(grid), [grid, assets]);
  const blocked = useMemo(() => blockedSquares(grid), [grid, assets]);
  const furnished = useMemo(() => furnishedSquares(grid), [grid]);

  // During a stroke this is the board as it would be on release.
  const shown = useMemo(
    () => (stroke?.action ? markSquares(board, grid, stroke.squares, stroke.action).board : board),
    [board, grid, stroke, assets],
  );

  const squareOf = (x: number, y: number) => {
    const row = Math.floor(y);
    const column = Math.floor(x);
    const inside = row >= 0 && column >= 0 && row < grid.rows && column < grid.columns;
    return inside ? `${row},${column}` : undefined;
  };

  const stopHolding = () => clearTimeout(holding.current);
  const cancel = () => {
    stopHolding();
    setStroke(undefined);
  };

  const begin = (markTool: MarkTool, square: string) => {
    const options = {
      ownerId: markTool === 'erase' && !props.eraseOwner ? undefined : ownerId,
      onlyOwner: props.eraseOwner,
      symbol: props.symbol,
    };
    return startAction(board, grid, square, markTool, options);
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    props.onPress?.();
    stopHovering();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, toFrame(event.clientX, event.clientY));
    if (pointers.current.size === 2) {
      cancel();
      gesture.current = { kind: 'pinch', start: viewport.startPinch() };
      return;
    }
    if (pointers.current.size > 2) return;
    pressed.current = toFrame(event.clientX, event.clientY);
    moved.current = false;
    shifted.current = event.shiftKey;
    const at = toBoard(event.clientX, event.clientY);
    const square = squareOf(at.x, at.y);
    if (still || event.button === 1) {
      gesture.current = { kind: 'pan', view };
      return;
    }
    if (props.busy && event.button === 2) {
      gesture.current = { kind: 'done' };
      return;
    }
    if (!square) {
      const reach = MARGIN / view.scale;
      const row = Math.floor(at.y);
      const column = Math.floor(at.x);
      if (at.x < 0 && at.x > -reach && row >= 0 && row < grid.rows) {
        gesture.current = { kind: 'tap', margin: ['rows', row] };
      } else if (at.y < 0 && at.y > -reach && column >= 0 && column < grid.columns) {
        gesture.current = { kind: 'tap', margin: ['columns', column] };
      } else gesture.current = { kind: 'pan', view };
      return;
    }
    const names = event.button === 0 && (props.namesOpen || event.shiftKey);
    const label = names ? labelAt(labels, at) : undefined;
    const point = { x: at.x - Math.floor(at.x), y: at.y - Math.floor(at.y) };
    if ((tool === 'tap' || event.shiftKey) && event.button === 0) {
      gesture.current = { kind: 'tap', square, point, label };
      return;
    }
    if (tool === 'squares' && event.button === 0) {
      gesture.current = { kind: 'choose', on: !props.chosen.has(square), label };
      if (!label) setStroke({ squares: [square] });
      return;
    }
    // The right button puts an X down whatever the tool is.
    const markTool: MarkTool = event.button === 2 ? 'x' : (tool as MarkTool);
    const action = begin(markTool, square);
    gesture.current = { kind: 'stroke', action, tool: markTool, label, point };
    if (!label) setStroke({ squares: [square], action });
    if (event.button === 0 && (markTool === 'mark' || markTool === 'strike') && ownerId) {
      holding.current = setTimeout(() => {
        gesture.current = { kind: 'done' };
        setStroke(undefined);
        latest.current.onHold?.(square);
      }, HOLD_MS);
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) {
      if (event.pointerType === 'mouse' && !still) {
        const at = toBoard(event.clientX, event.clientY);
        setHover(squareOf(at.x, at.y));
        setPointedRoom(labelAt(labels, at)?.roomId);
      }
      return;
    }
    const here = toFrame(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, here);
    const current = gesture.current;
    if (!current) return;
    if (current.kind === 'pinch') return viewport.movePinch(current.start);
    const dx = here.x - pressed.current.x;
    const dy = here.y - pressed.current.y;
    if (!moved.current && Math.hypot(dx, dy) < SLOP) return;
    moved.current = true;
    stopHolding();
    if (current.kind === 'pan') return viewport.panFrom(current.view, dx, dy);
    if (current.kind !== 'stroke' && current.kind !== 'choose') return;

    const at = toBoard(event.clientX, event.clientY);
    const start = squareOf(
      (pressed.current.x - view.x) / view.scale,
      (pressed.current.y - view.y) / view.scale,
    )!;
    const before = strokeRef.current?.squares ?? [start];
    // Past the edge the stroke keeps to the nearest square.
    const to = squareOf(
      Math.max(0, Math.min(grid.columns - 0.01, at.x)),
      Math.max(0, Math.min(grid.rows - 0.01, at.y)),
    )!;
    const squares = [...new Set([...before, ...squaresBetween(before.at(-1)!, to), to])];
    // Keep the latest square last, so the next line starts there.
    squares.splice(squares.indexOf(to), 1);
    squares.push(to);
    if (current.kind === 'stroke' && !current.action) {
      // The first square had nothing to strike, so the first one that does decides.
      for (const square of squares) {
        current.action = begin(current.tool, square);
        if (current.action) break;
      }
    }
    setStroke({ squares, action: current.kind === 'stroke' ? current.action : undefined });
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    stopHolding();
    const current = gesture.current;
    const last = pointers.current.size === 0;
    gesture.current = last ? undefined : { kind: 'done' };
    if (!current || !last) return;
    const done = strokeRef.current;
    const shift = shifted.current || event.shiftKey;
    setStroke(undefined);
    if ('label' in current && current.label?.roomId && !moved.current) {
      return props.onRoom?.(current.label.roomId, shift);
    }
    switch (current.kind) {
      case 'tap':
        if (moved.current) return;
        if (current.margin) return props.onMargin?.(...current.margin, shift);
        return current.square && props.onTap?.(current.square, shift, current.point);
      case 'choose':
        return done && props.onChoose?.(done.squares, current.on);
      case 'stroke': {
        if (!done) return;
        const [first] = done.squares;
        const name = blocked.get(first!);
        const reachesObjects = current.tool === 'x' || current.tool === 'erase';
        if (name && done.squares.length === 1 && !reachesObjects) {
          return props.onBlocked?.(name);
        }
        if (done.action) props.onMark?.(done.squares, done.action);
        else if (
          !grid.missing.includes(first!) &&
          (done.squares.length === 1 || current.tool === 'erase')
        ) {
          props.onTap?.(first!, false, current.point);
        }
      }
    }
  };

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    cancel();
    gesture.current = pointers.current.size === 0 ? undefined : { kind: 'done' };
  };

  // --- Drawing ----------------------------------------------------------------------------------

  const placed = Object.entries(shown.placements).flatMap(([personId, place]) => {
    const square = gridSquare(grid, place.square);
    const owner = owners.get(personId);
    return place.gridId === grid.id && open.has(square) && owner ? [{ square, owner }] : [];
  });
  const placedSquares = new Set(placed.map(({ square }) => square));
  /** Whether a click there would do something, so the tool shows on that square. */
  const reaches = (ghost: NonNullable<Props['ghost']>, square: string) => {
    const there = placed.find((place) => place.square === square)?.owner;
    if (there) return ghost === 'erase' && (!props.eraseOwner || there.id === ownerId);
    if (open.has(square)) return true;
    return blocked.has(square) && (ghost === 'x' || ghost === 'erase' || ghost === 'squares');
  };
  const marked = shownMarks(shown, grid);
  const mine = ownerId ? owners.get(ownerId) : undefined;
  const possible = mine
    ? marked
        .filter(({ marks }) => marks.owners[mine.id] === 'possible' && !marks.x)
        .map(({ square }) => square)
    : [];
  const choosing =
    stroke && !stroke.action && gesture.current?.kind === 'choose'
      ? { squares: stroke.squares, on: gesture.current.on }
      : undefined;
  const chosen = [...props.chosen].filter(
    (s) => !choosing || choosing.on || !choosing.squares.includes(s),
  );
  if (choosing?.on) chosen.push(...choosing.squares);
  const isLit = (id: string) => id === pointedRoom || props.lit.rooms.has(id);
  const litRooms = grid.rooms.filter((room) => isLit(room.id));
  const litSquares = [...props.lit.squares];
  const margins = marginTexts(board, grid);
  const defs = useId();
  const clip = `${defs}-clip`;

  return (
    <div ref={frame} className="board-frame relative h-full w-full overflow-hidden">
      <svg
        role="img"
        aria-label={`Board${grid.name ? ` ${grid.name}` : ''}, ${marked.length} marked squares, ${placed.length} people placed`}
        className={`board play absolute inset-0 h-full w-full ${props.opening ? `opening-${props.opening}` : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={stopHovering}
        onContextMenu={(event) => event.preventDefault()}
      >
        <BoardDefs id={defs} />
        <FaceClip id={clip} />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <Mat grid={grid} scale={view.scale} />
          <Scenery grid={grid} assets={assets} defs={defs} lit={props.lit.objects} />
          {props.shaded.size > 0 && (
            <path d={squaresPath([...props.shaded])} fill="#33507a" fillOpacity=".2" />
          )}
          {props.lit.isWhole && (
            <path
              d={edgesPath(outlineEdges(boardSquares(grid)))}
              stroke="#f0a500"
              strokeWidth=".2"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {litRooms.map((room) => (
            <path
              key={room.id}
              d={edgesPath(outlineEdges(room.squares))}
              stroke="#f0a500"
              strokeWidth=".13"
              strokeLinecap="round"
              fill="none"
            />
          ))}
          {litSquares.length > 0 && (
            <path d={squaresPath(litSquares)} fill="#ffcf3f" fillOpacity=".5" />
          )}
          {mine && possible.length > 0 && (
            <path d={squaresPath(possible)} fill={mine.color} fillOpacity=".2" />
          )}
          {labels.map((label) => (
            <g
              key={label.roomId}
              className="piece"
              style={delay(1)}
              opacity={isLit(label.roomId!) ? 1 : 0.85}
            >
              <NameBox
                label={label}
                defs={defs}
                lit={isLit(label.roomId!)}
                noted={props.noted.has(label.roomId!)}
              />
            </g>
          ))}
          {marked.map(({ square, marks }) =>
            // A person covers what is on their square. It shows again when they leave.
            placedSquares.has(square) ? null : (
              <Marks
                key={square}
                square={square}
                marks={marks}
                owners={owners}
                ownerId={ownerId}
                lightX={furnished.has(square)}
              />
            ),
          )}
          {placed.map(({ square, owner }) =>
            look.placedLook === 'letter' ? (
              <Letter key={owner.id} square={square} owner={owner} chosen={ownerId} />
            ) : (
              <Face key={owner.id} square={square} owner={owner} chosen={ownerId} clip={clip} />
            ),
          )}
          {chosen.length > 0 && (
            <path
              d={squaresPath(chosen)}
              fill="#2f6fb3"
              fillOpacity=".22"
              stroke="#2f6fb3"
              strokeWidth=".05"
            />
          )}
          {hover && !stroke && props.ghost && reaches(props.ghost, hover) && (
            <Ghost square={hover} tool={props.ghost} owner={mine} symbol={props.symbol} />
          )}
          {props.cursor && <Cursor square={props.cursor} />}
          <LineNumbers grid={grid} scale={view.scale} />
          <MarginLabels texts={margins.rows} side="rows" scale={view.scale} />
          <MarginLabels texts={margins.columns} side="columns" scale={view.scale} />
        </g>
      </svg>
      <ZoomButtons viewport={viewport} />
    </div>
  );
}

/** Everything that stays the same while marking, so a stroke doesn't draw it again. */
const Scenery = memo(function Scenery(props: {
  grid: Grid;
  /** Drawing looks custom objects up by id, so this is only here to draw again when they change. */
  assets: Assets;
  defs: string;
  lit: Set<string>;
}) {
  const { grid, defs, lit } = props;
  return (
    <>
      <Floor grid={grid} defs={defs} />
      {stackedObjects(grid).map((object) => {
        const { top, left, width, height } = objectBounds(object);
        return (
          <g
            key={object.id}
            className="piece"
            style={delay(0.35 + (0.6 * (top + left)) / (grid.rows + grid.columns))}
          >
            {lit.has(object.id) && (
              <rect
                x={left + 0.03}
                y={top + 0.03}
                width={width - 0.06}
                height={height - 0.06}
                rx=".14"
                fill="#ffcf3f"
                fillOpacity=".7"
                stroke="#f0a500"
                strokeWidth=".06"
              />
            )}
            <g filter={`url(#${defs}-resting)`}>
              <PlacedArt object={object} />
            </g>
          </g>
        );
      })}
      <Walls grid={grid} />
    </>
  );
});

const WEIGHTS = { light: 350, normal: 500, bold: 700 };

export function Marks(props: {
  square: string;
  marks: SquareMarks;
  owners: Map<string, Owner>;
  ownerId?: string;
  /** Lets the object under an X show through. */
  lightX?: boolean;
}) {
  const { marks, owners, ownerId } = props;
  const { row, column } = parseSquare(props.square);
  // In the order of the list, so everybody keeps their place from square to square.
  const look = useSettings();
  const { struckAs, xSize } = look;
  const crossSize = factor(xSize, 0.55, 1.45);
  const shows = (id: string) =>
    marks.owners[id] && (struckAs === 'struck' || marks.owners[id] === 'possible');
  const shown = marks.x ? [] : [...owners.values()].filter(({ id }) => shows(id));
  const { across, position } = markLayout(shown.length, marks.symbols.length > 0);
  // Small letters, because these are only possible. Whoever is placed gets a large capital.
  const size = [0, 0.46, 0.37, 0.29, 0.23][across]! * factor(look.markSize, 0.65, 1.5);
  return (
    <g transform={`translate(${column} ${row})`}>
      {marks.x && (
        <g
          transform={`translate(.5 .5) scale(${crossSize}) translate(-.5 -.5)`}
          opacity={props.lightX ? 0.5 : undefined}
        >
          <path
            d="M.22 .22L.78 .78M.78 .22L.22 .78"
            stroke="#fff"
            strokeWidth=".17"
            strokeLinecap="round"
          />
          <path
            d="M.22 .22L.78 .78M.78 .22L.22 .78"
            stroke="#b3261e"
            strokeWidth=".1"
            strokeLinecap="round"
          />
        </g>
      )}
      {shown.map((owner, i) => {
        const { x, y } = position(i);
        const gone = marks.owners[owner.id] === 'eliminated';
        const style = marks.styles?.[owner.id];
        const sizeScale = style?.size === 'small' ? 0.78 : style?.size === 'large' ? 1.28 : 1;
        const fontSize = (owner.mark.length > 1 ? size * 0.74 : size) * sizeScale;
        const fill =
          marks.colors?.[owner.id] ?? (look.markColor === 'own' ? owner.color : look.markColor);
        const baseWeight = WEIGHTS[look.markWeight] + (owner.id === ownerId ? 200 : 0);
        const fontWeight = style?.bold
          ? Math.min(900, Math.max(800, baseWeight + 300))
          : baseWeight;
        const underHalf = fontSize * (owner.mark.length > 1 ? 0.46 : 0.34);
        const underY = y + fontSize * 0.42;
        return (
          <g key={owner.id} opacity={gone ? 0.5 : 1}>
            {style?.underline && (
              <>
                <line
                  x1={x - underHalf}
                  y1={underY}
                  x2={x + underHalf}
                  y2={underY}
                  stroke="#fff"
                  strokeWidth={fontSize * 0.24}
                  strokeLinecap="round"
                />
                <line
                  x1={x - underHalf}
                  y1={underY}
                  x2={x + underHalf}
                  y2={underY}
                  stroke={fill}
                  strokeWidth={fontSize * (style.bold ? 0.12 : 0.09)}
                  strokeLinecap="round"
                />
              </>
            )}
            <text
              x={x}
              y={y}
              dy=".35em"
              textAnchor="middle"
              fontSize={fontSize}
              fontFamily={fontCss(look.markFont)}
              fontWeight={fontWeight}
              fontStyle={style?.italic ? 'italic' : undefined}
              fill={fill}
              stroke="#fff"
              strokeWidth={fontSize * 0.2}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {owner.mark.toLowerCase()}
            </text>
            {gone && (
              <path
                d={`M${x - size * 0.42} ${y + size * 0.24}L${x + size * 0.42} ${y - size * 0.24}`}
                stroke={INK}
                strokeWidth={size * 0.14}
                strokeLinecap="round"
              />
            )}
          </g>
        );
      })}
      {marks.symbols.map((symbol, i) => (
        <g key={symbol} transform={`translate(${0.16 + i * 0.22} .88) scale(.09)`}>
          <SymbolShape symbol={symbol} />
        </g>
      ))}
    </g>
  );
}

/** The rounded corners of every `Face` on one board. */
export const FaceClip = ({ id }: { id: string }) => (
  <clipPath id={id}>
    <rect width="100" height="100" rx="16" />
  </clipPath>
);

/** A placed person as their portrait. `clip` is the id of the board's `FaceClip`. */
export function Face(props: { square: string; owner: Owner; chosen?: string; clip: string }) {
  const { owner } = props;
  const { row, column } = parseSquare(props.square);
  return (
    <g transform={`translate(${column} ${row})`}>
      <g transform="translate(.09 .09) scale(.0082)">
        <rect width="100" height="100" rx="16" fill="#fffdf6" />
        <g clipPath={`url(#${props.clip})`}>
          <PortraitArt person={owner.person!} />
        </g>
        <rect
          width="100"
          height="100"
          rx="16"
          fill="none"
          stroke={owner.color}
          strokeWidth={owner.id === props.chosen ? 11 : 7}
        />
      </g>
      <circle cx=".79" cy=".79" r=".2" fill={owner.color} stroke="#fff" strokeWidth=".03" />
      <text
        x=".79"
        y=".79"
        dy=".35em"
        textAnchor="middle"
        fontSize={owner.mark.length > 1 ? 0.2 : 0.27}
        fontWeight="700"
        fill="#fff"
      >
        {owner.mark}
      </text>
    </g>
  );
}

/** A placed person as a large capital. */
export function Letter(props: {
  square: string;
  owner: Pick<Owner, 'mark' | 'color' | 'id'>;
  chosen?: string;
}) {
  const { owner } = props;
  const { row, column } = parseSquare(props.square);
  const { placedFont, placedSize, placedColor } = useSettings();
  return (
    <g transform={`translate(${column} ${row})`}>
      <rect
        x=".06"
        y=".06"
        width=".88"
        height=".88"
        rx=".16"
        fill={placedColor === 'own' ? owner.color : placedColor}
        stroke={owner.id === props.chosen ? '#f0a500' : '#fff'}
        strokeWidth=".05"
      />
      <text
        x=".5"
        y=".5"
        dy=".35em"
        textAnchor="middle"
        fontFamily={fontCss(placedFont)}
        fontSize={(owner.mark.length > 1 ? 0.52 : 0.78) * factor(placedSize, 0.6, 1.2)}
        fontWeight="900"
        fill="#fff"
      >
        {owner.mark.toUpperCase()}
      </text>
    </g>
  );
}

/** Two units wide, around its middle. */
export function SymbolShape({ symbol }: { symbol: Symbol }) {
  const look = { fill: '#fff', stroke: INK, strokeWidth: 0.35, strokeLinejoin: 'round' } as const;
  switch (symbol) {
    case 'triangle':
      return <path d="M0 -1L1 .8H-1Z" {...look} />;
    case 'circle':
      return <circle r=".95" {...look} />;
    case 'square':
      return <path d="M-.85 -.85H.85V.85H-.85Z" {...look} />;
    case 'star':
      return (
        <path
          d="M0 -1.100L.32 -.4L1.080 -.32L.5 .2L.68 .95L0 .55L-.68 .95L-.5 .2L-1.080 -.32L-.32 -.4Z"
          {...look}
        />
      );
  }
}

/** The chosen person or tool, faintly, where a click would land. */
function Ghost(props: {
  square: string;
  tool: NonNullable<Props['ghost']>;
  owner?: Owner;
  symbol: Symbol;
}) {
  const { tool, owner } = props;
  const { row, column } = parseSquare(props.square);
  const { markFont, placedFont } = useSettings();
  const text =
    tool === 'x'
      ? '×'
      : tool === 'mark'
        ? owner?.mark.toLowerCase()
        : tool === 'place'
          ? owner?.mark.toUpperCase()
          : undefined;
  const size = tool === 'x' ? 0.9 : tool === 'mark' ? 0.46 : text && text.length > 1 ? 0.52 : 0.78;
  return (
    <g transform={`translate(${column} ${row})`} opacity=".4" pointerEvents="none">
      {text ? (
        <text
          x=".5"
          y=".5"
          dy=".35em"
          textAnchor="middle"
          fontFamily={tool === 'x' ? undefined : fontCss(tool === 'mark' ? markFont : placedFont)}
          fontSize={size}
          fontWeight={tool === 'mark' ? 500 : 800}
          fill={tool === 'x' ? '#b3261e' : owner!.color}
        >
          {text}
        </text>
      ) : tool === 'symbol' ? (
        <g transform="translate(.5 .5) scale(.2)">
          <SymbolShape symbol={props.symbol} />
        </g>
      ) : (
        <rect
          x=".08"
          y=".08"
          width=".84"
          height=".84"
          rx=".1"
          fill="none"
          stroke={INK}
          strokeWidth=".04"
          strokeDasharray=".12 .08"
        />
      )}
    </g>
  );
}

function Cursor({ square }: { square: string }) {
  const { row, column } = parseSquare(square);
  return (
    <rect
      x={column + 0.05}
      y={row + 0.05}
      width=".9"
      height=".9"
      rx=".1"
      fill="none"
      stroke="#2f6fb3"
      strokeWidth=".07"
    />
  );
}

/** The player's text beside each row or column. Empty ones show a faint place to tap. */
function MarginLabels(props: { texts: string[]; side: 'rows' | 'columns'; scale: number }) {
  const { texts, side, scale } = props;
  const px = 1 / scale;
  const fontSize = Math.min(13 * px, 0.6);
  return (
    <>
      {texts.map((text, i) => {
        const x = side === 'rows' ? -9 * px : i + 0.5;
        const y = side === 'rows' ? i + 0.5 : -10 * px;
        if (!text) return <circle key={i} cx={x} cy={y} r={2 * px} fill="#8d8496" opacity=".7" />;
        return (
          <text
            key={i}
            x={side === 'rows' ? -6 * px : x}
            y={side === 'rows' ? y : -6 * px}
            dy={side === 'rows' ? '.35em' : 0}
            textAnchor={side === 'rows' ? 'end' : 'middle'}
            fontSize={text.length > 3 ? fontSize * 0.75 : fontSize}
            fontWeight="700"
            fill="currentColor"
          >
            {text}
          </text>
        );
      })}
    </>
  );
}
