import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { parseSquare } from '../model/geometry.ts';
import {
  dropSquares,
  movedSquares,
  objectAt,
  objectBounds,
  stackedObjects,
} from '../model/objects.ts';
import type { BoardObject, Grid, Room } from '../model/puzzle.ts';
import { boardSquares, neighbors, type RoomContext } from '../model/rooms.ts';
import {
  applyStroke,
  extendStroke,
  rectangleBounds,
  squareAtPoint,
  startStroke,
  type DrawTool,
  type Point,
  type Stroke,
} from '../model/strokes.ts';
import { Icon, type IconName } from './Icon.tsx';
import { labelAt, roomLabels, type RoomLabel } from './labels.ts';
import { PlacedArt } from './ObjectArt.tsx';

export type Tool = 'select' | DrawTool | 'stamp';

export interface BoardHandle {
  /** Screen position to square units. */
  toBoard: (clientX: number, clientY: number) => Point;
  /** Screen pixels per square. */
  scale: () => number;
}

interface View {
  x: number;
  y: number;
  scale: number;
}

type Gesture =
  | { kind: 'draw'; label?: RoomLabel }
  | { kind: 'stamp' }
  | { kind: 'pan'; view: View; tap: boolean; label?: RoomLabel }
  | { kind: 'move'; id: string; grabX: number; grabY: number; lift: number }
  | { kind: 'pinch'; view: View; middle: Point; distance: number }
  /** After a pinch, until every finger is up. */
  | { kind: 'done' };

const INK = '#332b3b';
const MARGIN = 18;
const TAP_SLOP = 6;
const MAX_SCALE = 180;
const MIN_SCALE = 12;

const QUICK_ACTIONS: { action: QuickAction; icon: IconName; label: string }[] = [
  { action: 'rotate', icon: 'rotate', label: 'Rotate' },
  { action: 'flip', icon: 'flip', label: 'Flip' },
  { action: 'duplicate', icon: 'duplicate', label: 'Duplicate' },
  { action: 'delete', icon: 'delete', label: 'Delete' },
];
export type QuickAction = 'rotate' | 'flip' | 'duplicate' | 'delete' | 'occupy';

interface Props {
  ref?: Ref<BoardHandle>;
  grid: Grid;
  tool: Tool;
  /** The object type being stamped. */
  stampType?: string;
  selected?: BoardObject;
  selectedOccupiable: boolean;
  /** Squares lit up by a drag from the palette. */
  dropTarget?: string[];
  landedId?: string;
  rememberedRooms: () => Room[];
  onEdit: (change: (grid: Grid) => Grid) => void;
  onSelect: (id: string | undefined) => void;
  onStamp: (squares: string[]) => void;
  onMove: (id: string, top: number, left: number) => void;
  onQuickAction: (action: QuickAction) => void;
  onRename: (roomId: string, name: string) => void;
  /** Makes a room of a blank area and returns its id. */
  onClaim: (squares: string[]) => string;
}

export function Board(props: Props) {
  const { grid, tool, stampType, selected, onEdit, onSelect } = props;
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 40 });
  /** False once the player has zoomed or panned, so resizing doesn't undo it. */
  const fitted = useRef(true);

  const [stroke, setStrokeState] = useState<Stroke>();
  const strokeRef = useRef<Stroke>(undefined);
  const setStroke = (next: Stroke | undefined) => {
    strokeRef.current = next;
    setStrokeState(next);
  };
  /** Room ids stay the same through one stroke, so the preview and the result match. */
  const strokeRooms = useRef<{ ids: string[]; remembered: Room[] }>({ ids: [], remembered: [] });
  const [moving, setMoving] = useState<{ id: string; top: number; left: number; lift: number }>();
  const [stampAt, setStampAt] = useState<Point>();
  const [naming, setNaming] = useState<string>();

  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>(undefined);
  const pressed = useRef<Point>({ x: 0, y: 0 });
  const moved = useRef(false);
  const tappedLabel = useRef<RoomLabel>(undefined);

  // --- View -------------------------------------------------------------------------------------

  const fit = useCallback(() => {
    fitted.current = true;
    const { width, height } = frame.current!.getBoundingClientRect();
    const scale = Math.max(
      MIN_SCALE,
      Math.min(110, (width - 2 * MARGIN) / grid.columns, (height - 2 * MARGIN) / grid.rows),
    );
    setSize({ width, height });
    setView({
      scale,
      x: (width - grid.columns * scale) / 2,
      y: (height - grid.rows * scale) / 2,
    });
  }, [grid.rows, grid.columns]);

  useLayoutEffect(() => {
    fit();
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (fitted.current) fit();
      else setSize({ width, height });
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, [fit]);

  const zoomAt = useCallback((at: Point, factor: number) => {
    fitted.current = false;
    setView((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
      const ratio = scale / v.scale;
      return { scale, x: at.x - (at.x - v.x) * ratio, y: at.y - (at.y - v.y) * ratio };
    });
  }, []);

  // React's own wheel listener can't stop the page from zooming.
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const pixels = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      zoomAt(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        Math.exp(-Math.max(-120, Math.min(120, pixels)) * (event.ctrlKey ? 0.01 : 0.002)),
      );
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const toFrame = (clientX: number, clientY: number): Point => {
    const box = frame.current!.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const toBoard = (clientX: number, clientY: number): Point => {
    const { x, y } = toFrame(clientX, clientY);
    return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
  };
  useImperativeHandle(props.ref, () => ({ toBoard, scale: () => view.scale }));

  // --- What is on screen ------------------------------------------------------------------------

  // During a stroke this is the board as it would be on release.
  const shown = useMemo(
    () => (stroke ? applyStroke(grid, stroke, roomContext(strokeRooms.current)) : grid),
    [grid, stroke],
  );
  const labels = useMemo(() => roomLabels(shown), [shown]);
  const objects = useMemo(() => stackedObjects(shown), [shown]);

  const target = useMemo(() => {
    if (props.dropTarget) return props.dropTarget;
    if (moving) {
      const object = grid.objects.find((o) => o.id === moving.id);
      return object && movedSquares(object, Math.round(moving.top), Math.round(moving.left), grid);
    }
    if (tool === 'stamp' && stampType && stampAt) return dropSquares(stampType, stampAt, grid);
    return undefined;
  }, [props.dropTarget, moving, tool, stampType, stampAt, grid]);

  // --- Pointers ---------------------------------------------------------------------------------

  const cancel = () => {
    setStroke(undefined);
    setMoving(undefined);
    setStampAt(undefined);
  };

  const pinchPoints = () => {
    const [a, b] = [...pointers.current.values()] as [Point, Point];
    return {
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const at = toBoard(event.clientX, event.clientY);
    const onBoard =
      at.x > -0.4 && at.y > -0.4 && at.x < grid.columns + 0.4 && at.y < grid.rows + 0.4;
    const inside = at.x >= 0 && at.y >= 0 && at.x < grid.columns && at.y < grid.rows;
    if (event.button === 2) {
      if (inside && !gesture.current) onSelect(objectAt(grid, squareAtPoint(at, grid))?.id);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, toFrame(event.clientX, event.clientY));

    if (pointers.current.size === 2) {
      cancel();
      fitted.current = false;
      gesture.current = { kind: 'pinch', view, ...pinchPoints() };
      return;
    }
    if (pointers.current.size > 2) return;

    pressed.current = toFrame(event.clientX, event.clientY);
    moved.current = false;
    tappedLabel.current = undefined;
    const label = tool === 'stamp' ? undefined : labelAt(labels, at);

    if (event.button === 1 || (!onBoard && tool !== 'stamp')) {
      gesture.current = { kind: 'pan', view, tap: event.button !== 1 };
    } else if (tool === 'select') {
      const object = inside && !label ? objectAt(grid, squareAtPoint(at, grid)) : undefined;
      if (object) {
        const { top, left } = objectBounds(object);
        onSelect(object.id);
        gesture.current = {
          kind: 'move',
          id: object.id,
          grabX: at.x - left,
          grabY: at.y - top,
          // Raise it so a finger doesn't hide it. The squares that light up stay under the finger.
          lift: event.pointerType === 'mouse' ? 0.08 : 0.7,
        };
      } else {
        gesture.current = { kind: 'pan', view, tap: true, label };
      }
    } else if (tool === 'stamp') {
      gesture.current = { kind: 'stamp' };
      setStampAt(at);
    } else {
      strokeRooms.current = { ids: [], remembered: props.rememberedRooms() };
      gesture.current = { kind: 'draw', label };
      // On a name box, wait for a drag before drawing, because a tap there means naming.
      if (!label) setStroke(startStroke(tool, at, grid));
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const at = toBoard(event.clientX, event.clientY);
    if (!pointers.current.has(event.pointerId)) {
      if (tool === 'stamp' && event.pointerType === 'mouse') setStampAt(at);
      return;
    }
    const here = toFrame(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, here);
    const current = gesture.current;
    if (!current) return;

    if (current.kind === 'pinch') {
      if (pointers.current.size !== 2) return;
      const { middle, distance } = pinchPoints();
      const start = current.view;
      const scale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, (start.scale * distance) / current.distance),
      );
      const ratio = scale / start.scale;
      setView({
        scale,
        x: middle.x - (current.middle.x - start.x) * ratio,
        y: middle.y - (current.middle.y - start.y) * ratio,
      });
      return;
    }

    const dx = here.x - pressed.current.x;
    const dy = here.y - pressed.current.y;
    if (!moved.current && Math.hypot(dx, dy) < TAP_SLOP) return;
    moved.current = true;

    if (current.kind === 'pan') {
      fitted.current = false;
      setView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy });
    } else if (current.kind === 'stamp') {
      setStampAt(at);
    } else if (current.kind === 'move') {
      const { id, lift } = current;
      setMoving({ id, lift, top: at.y - current.grabY, left: at.x - current.grabX });
    } else if (current.kind === 'draw' && tool !== 'select' && tool !== 'stamp') {
      const before =
        strokeRef.current ??
        startStroke(
          tool,
          {
            x: (pressed.current.x - view.x) / view.scale,
            y: (pressed.current.y - view.y) / view.scale,
          },
          grid,
        );
      setStroke(extendStroke(before, at, grid));
    }
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const current = gesture.current;
    const last = pointers.current.size === 0;
    gesture.current = last ? undefined : { kind: 'done' };
    if (!current || !last) return;
    const at = toBoard(event.clientX, event.clientY);

    if (current.kind === 'pan' && current.tap && !moved.current) {
      if (current.label) tappedLabel.current = current.label;
      else onSelect(undefined);
    } else if (current.kind === 'stamp') {
      const squares = stampType && dropSquares(stampType, at, grid);
      if (squares) props.onStamp(squares);
      if (event.pointerType !== 'mouse') setStampAt(undefined);
    } else if (current.kind === 'move' && moved.current) {
      props.onMove(current.id, Math.round(at.y - current.grabY), Math.round(at.x - current.grabX));
      setMoving(undefined);
    } else if (current.kind === 'draw') {
      const done = strokeRef.current;
      if (done) onEdit((g) => applyStroke(g, done, roomContext(strokeRooms.current), true));
      else if (current.label) tappedLabel.current = current.label;
      setStroke(undefined);
    }
  };

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    cancel();
    gesture.current = pointers.current.size === 0 ? undefined : { kind: 'done' };
  };

  // Naming opens on the click that follows a tap. Any earlier and the browser would move the
  // keyboard focus away again; any later and an iPhone wouldn't show its keyboard.
  const onClick = () => {
    const label = tappedLabel.current;
    tappedLabel.current = undefined;
    if (!label) return;
    flushSync(() => setNaming(label.roomId ?? props.onClaim(label.squares)));
  };

  // --- Drawing ----------------------------------------------------------------------------------

  const namingLabel = naming ? labels.find((label) => label.roomId === naming) : undefined;
  const namingRoom = shown.rooms.find((room) => room.id === naming);
  const erasing = stroke?.tool === 'erase' ? stroke.edges : [];

  return (
    <div ref={frame} className="board-frame relative h-full w-full overflow-hidden">
      <svg
        ref={svg}
        role="img"
        aria-label={`Board, ${grid.rows} rows by ${grid.columns} columns, ${grid.rooms.length} rooms, ${grid.objects.length} objects`}
        className={`board absolute inset-0 h-full w-full tool-${tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => pointers.current.size === 0 && setStampAt(undefined)}
        onClick={onClick}
        onContextMenu={(event) => event.preventDefault()}
      >
        <BoardDefs />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <Floor grid={shown} />
          {target && (
            <path d={squaresPath(target)} fill="#ffcf3f" fillOpacity=".55" className="target" />
          )}
          {objects.map((object) => {
            const lifted = moving?.id === object.id ? moving : undefined;
            const { top, left, width, height } = objectBounds(object);
            const picture = (
              <g className={object.id === props.landedId && !lifted ? 'landed' : undefined}>
                <PlacedArt object={object} />
              </g>
            );
            return (
              <g key={object.id}>
                {object.id === selected?.id && !lifted && (
                  <rect
                    x={left + 0.02}
                    y={top + 0.02}
                    width={width - 0.04}
                    height={height - 0.04}
                    rx=".12"
                    fill="#fff"
                    fillOpacity=".55"
                    stroke="#2f6fb3"
                    strokeWidth=".05"
                    strokeDasharray=".14 .08"
                  />
                )}
                {lifted ? (
                  <g
                    transform={`translate(${lifted.left - left} ${lifted.top - top - lifted.lift})`}
                    filter="url(#lifted)"
                  >
                    {picture}
                  </g>
                ) : (
                  <g filter="url(#resting)">{picture}</g>
                )}
              </g>
            );
          })}
          <Walls grid={shown} />
          {erasing.length > 0 && (
            <path
              d={edgesPath(erasing)}
              stroke="#d2553f"
              strokeWidth=".08"
              strokeDasharray=".12 .1"
              fill="none"
            />
          )}
          {labels.map(
            (label) =>
              (label.roomId === undefined || label.roomId !== naming) && (
                <NameBox key={label.roomId ?? label.squares[0]} label={label} />
              ),
          )}
          {stroke && <StrokeGuide stroke={stroke} grid={grid} />}
        </g>
      </svg>

      {namingLabel && namingRoom && (
        <NameInput
          key={namingRoom.id}
          name={namingRoom.name}
          x={clampTo(view.x + namingLabel.x * view.scale, 100, size.width - 100)}
          y={clampTo(view.y + namingLabel.y * view.scale, 24, size.height - 24)}
          onDone={(name) => {
            if (name !== undefined) props.onRename(namingRoom.id, name);
            setNaming(undefined);
          }}
        />
      )}

      {selected && !moving && !stroke && !naming && (
        <QuickActions
          object={selected}
          occupiable={props.selectedOccupiable}
          view={view}
          size={size}
          onAction={props.onQuickAction}
        />
      )}

      <div className="absolute right-2 bottom-2 flex gap-1 min-[56rem]:flex-col">
        {(
          [
            ['plus', 'Zoom in', () => zoomAt({ x: size.width / 2, y: size.height / 2 }, 1.3)],
            ['minus', 'Zoom out', () => zoomAt({ x: size.width / 2, y: size.height / 2 }, 1 / 1.3)],
            ['fit', 'Fit the whole board', fit],
          ] as const
        ).map(([icon, label, action]) => (
          <button
            key={icon}
            className="button round"
            aria-label={label}
            title={label}
            onClick={action}
          >
            <Icon name={icon} size={18} />
          </button>
        ))}
      </div>
    </div>
  );
}

function roomContext({ ids, remembered }: { ids: string[]; remembered: Room[] }): RoomContext {
  let used = 0;
  return { remembered, newId: () => (ids[used++] ??= crypto.randomUUID()) };
}

const clampTo = (value: number, min: number, max: number) =>
  Math.min(Math.max(min, max), Math.max(min, value));

function squaresPath(squares: string[]): string {
  return squares
    .map((square) => {
      const { row, column } = parseSquare(square);
      return `M${column} ${row}h1v1h-1z`;
    })
    .join('');
}

function edgesPath(edges: string[]): string {
  return edges
    .map((edge) => {
      const [axis, row, column] = edge.split(':');
      return `M${column} ${row}${axis === 'h' ? 'h1' : 'v1'}`;
    })
    .join('');
}

function BoardDefs() {
  return (
    <defs>
      <pattern id="planks" width="1" height="1" patternUnits="userSpaceOnUse">
        <path
          d="M0 .25H1M0 .5H1M0 .75H1M.3 0V.25M.75 .25V.5M.15 .5V.75M.6 .75V1"
          stroke="#5b3d1e"
          strokeOpacity=".07"
          strokeWidth=".015"
        />
      </pattern>
      <filter id="resting" x="-20%" y="-20%" width="150%" height="150%">
        <feDropShadow dx=".04" dy=".06" stdDeviation=".035" floodColor={INK} floodOpacity=".35" />
      </filter>
      <filter id="lifted" x="-30%" y="-30%" width="170%" height="190%">
        <feDropShadow dx=".08" dy=".22" stdDeviation=".09" floodColor={INK} floodOpacity=".4" />
      </filter>
    </defs>
  );
}

function Floor({ grid }: { grid: Grid }) {
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  return (
    <>
      <path d={paper} fill="#fffdf6" />
      {grid.rooms.map((room) => {
        const area = squaresPath(room.squares);
        return (
          <g key={room.id} className="room-floor">
            {/* The thin outline hides hairline gaps between neighboring squares. */}
            <path d={area} fill={room.tint} stroke={room.tint} strokeWidth=".02" />
            <path d={area} fill="url(#planks)" />
          </g>
        );
      })}
      <path d={paper} fill="none" stroke="#7d7160" strokeOpacity=".65" strokeWidth=".02" />
    </>
  );
}

function Walls({ grid }: { grid: Grid }) {
  const path = useMemo(() => {
    const squares = boardSquares(grid);
    const onBoard = new Set(squares);
    const border = squares.flatMap((square) =>
      neighbors(square, onBoard)
        .filter((next) => !next.square)
        .map((next) => next.edge),
    );
    return edgesPath([...border, ...Object.keys(grid.edges)]);
  }, [grid]);
  return (
    <g fill="none" strokeLinecap="round">
      <path
        d={path}
        stroke={INK}
        strokeOpacity=".22"
        strokeWidth=".1"
        transform="translate(.05 .07)"
      />
      <path d={path} stroke={INK} strokeWidth=".1" />
    </g>
  );
}

function NameBox({ label }: { label: RoomLabel }) {
  const { x, y, width, height } = label;
  return (
    <g opacity={label.named ? 1 : 0.75}>
      <rect
        x={x - width / 2}
        y={y - height / 2}
        width={width}
        height={height}
        rx={height / 2.6}
        fill="#fff"
        stroke={INK}
        strokeWidth=".02"
        strokeDasharray={label.named ? undefined : '.06 .05'}
      />
      <text
        x={x}
        y={y}
        dy=".35em"
        textAnchor="middle"
        fontSize={label.fontSize}
        fontWeight={label.named ? 700 : 500}
        fill={label.named ? INK : '#6b6272'}
      >
        {label.text}
      </text>
    </g>
  );
}

/** Shows where a stroke is heading: the end of a wall, or the size of a rectangle. */
function StrokeGuide({ stroke, grid }: { stroke: Stroke; grid: Grid }) {
  if (stroke.tool === 'wall') {
    const last = stroke.path.at(-1)!;
    const dx = clampTo(stroke.at.x, 0, grid.columns) - last.x;
    const dy = clampTo(stroke.at.y, 0, grid.rows) - last.y;
    const end =
      Math.abs(dx) >= Math.abs(dy) ? { x: last.x + dx, y: last.y } : { x: last.x, y: last.y + dy };
    return (
      <>
        <path
          d={`M${last.x} ${last.y}L${end.x} ${end.y}`}
          stroke="#2f6fb3"
          strokeWidth=".08"
          strokeLinecap="round"
        />
        <circle cx={last.x} cy={last.y} r=".1" fill="#2f6fb3" />
      </>
    );
  }
  if (stroke.tool !== 'rectangle') return null;
  const { top, left, rows, columns } = rectangleBounds(stroke, grid);
  return (
    <>
      <rect
        x={left}
        y={top}
        width={columns}
        height={rows}
        fill="none"
        stroke="#2f6fb3"
        strokeWidth=".06"
        strokeDasharray=".16 .1"
      />
      <text
        x={left + columns / 2}
        y={top + rows / 2}
        dy=".35em"
        textAnchor="middle"
        fontSize=".34"
        fontWeight="700"
        fill="#2f6fb3"
      >
        {columns} × {rows}
      </text>
    </>
  );
}

function NameInput(props: {
  name: string;
  x: number;
  y: number;
  onDone: (name: string | undefined) => void;
}) {
  const finished = useRef(false);
  const finish = (name: string | undefined) => {
    if (finished.current) return;
    finished.current = true;
    props.onDone(name);
  };
  return (
    <input
      autoFocus
      defaultValue={props.name}
      maxLength={80}
      aria-label="Room name"
      placeholder="Room name"
      enterKeyHint="done"
      autoComplete="off"
      className="name-input"
      style={{ left: props.x, top: props.y }}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finish(event.currentTarget.value);
        if (event.key === 'Escape') finish(undefined);
      }}
    />
  );
}

function QuickActions(props: {
  object: BoardObject;
  occupiable: boolean;
  view: View;
  size: { width: number; height: number };
  onAction: (action: QuickAction) => void;
}) {
  const { view, size } = props;
  const { top, left, width, height } = objectBounds(props.object);
  const barWidth = 232;
  const barHeight = 88;
  const above = view.y + top * view.scale - barHeight - 8;
  const below = view.y + (top + height) * view.scale + 8;
  const y = below + barHeight <= size.height ? below : above;
  return (
    <div
      role="toolbar"
      aria-label="Object actions"
      className="quick-actions"
      style={{
        width: barWidth,
        left: clampTo(
          view.x + (left + width / 2) * view.scale - barWidth / 2,
          6,
          size.width - barWidth - 6,
        ),
        top: clampTo(y, 6, size.height - barHeight - 6),
      }}
    >
      <div className="flex justify-between">
        {QUICK_ACTIONS.map(({ action, icon, label }) => (
          <button
            key={action}
            className="button flex-1 border-0"
            aria-label={label}
            title={label}
            onClick={() => props.onAction(action)}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
      <label className="flex h-10 cursor-pointer items-center gap-2 px-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={props.occupiable}
          onChange={() => props.onAction('occupy')}
        />
        Can be occupied
      </label>
    </div>
  );
}
