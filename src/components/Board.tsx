import {
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { squareKey, type Side } from '../model/geometry.ts';
import { labelAt, nearestInside, roomLabels, type RoomLabel } from '../model/labels.ts';
import {
  dropSquares,
  objectAt,
  objectBounds,
  objectType,
  setObjectSquares,
  stackedObjects,
  stretchedSquares,
  type StretchHandle,
} from '../model/objects.ts';
import type { Grid, Room } from '../model/puzzle.ts';
import { changeRoom, clampResize, resizeBoard, roomAt, type RoomContext } from '../model/rooms.ts';
import {
  clampShift,
  isEmpty,
  moveSelection,
  NOTHING,
  outlineEdges,
  selectInBox,
  selectionSquares,
  selectRoom,
  squareBounds,
  toggleObject,
  type Selection,
} from '../model/selection.ts';
import {
  applyStroke,
  extendStroke,
  rectangleBounds,
  squareAtPoint,
  startStroke,
  type DrawOptions,
  type DrawTool,
  type Point,
  type Stroke,
} from '../model/strokes.ts';
import { PHOTO_MARGIN, useStraightened } from '../lib/pages.ts';
import { photoPlace } from '../model/tracing.ts';
import {
  BoardDefs,
  edgesPath,
  Floor,
  Mat,
  NameBox,
  squaresPath,
  Walls,
  LineNumbers,
} from './BoardArt.tsx';
import { useSettings } from '../lib/settings.ts';
import { Icon, type IconName } from './Icon.tsx';
import { PlacedArt } from './ObjectArt.tsx';
import { useViewport, ZoomButtons, type Pinch, type View } from './useViewport.tsx';

/** `join` waits for a tap on the area to join to a room. */
export type Tool = 'select' | DrawTool | 'stamp' | 'join';

export interface BoardHandle {
  /** Screen position to square units. */
  toBoard: (clientX: number, clientY: number) => Point;
  /** Screen pixels per square. */
  scale: () => number;
  /** Brings a place into view, in squares. */
  reveal: (x: number, y: number) => void;
  /** Whether a screen position is over this board's frame. */
  contains: (clientX: number, clientY: number) => boolean;
}

type Gesture =
  | { kind: 'draw'; label?: RoomLabel }
  | { kind: 'stamp' }
  | { kind: 'join' }
  | { kind: 'pan'; view: View; tap: boolean; label?: RoomLabel }
  | { kind: 'box'; from: Point; before: Selection }
  | { kind: 'move'; selection: Selection; from: Point; lift: number; tapped?: string }
  | { kind: 'label'; label: RoomLabel; dx: number; dy: number }
  | { kind: 'stretch'; id: string; handle: StretchHandle; from: Point }
  | { kind: 'resize'; side: Side; from: Point }
  | { kind: 'pinch'; start: Pinch }
  /** After a pinch, until every finger is up. */
  | { kind: 'done' };

/** Something being dragged, before it is let go. */
type Drag =
  | { kind: 'move'; selection: Selection; dx: number; dy: number; lift: number }
  | { kind: 'label'; roomId: string; at: Point }
  | { kind: 'stretch'; id: string; squares: string[] }
  | { kind: 'resize'; side: Side; by: number }
  | { kind: 'box'; from: Point; to: Point };

const MARGIN = 26;
const TAP_SLOP = 6;
/** Below this many pixels per square, drawing by finger shows a magnifier. */
const SMALL_SQUARE = 40;
const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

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
  options: DrawOptions;
  /** The object type being stamped. */
  stampType?: string;
  selection: Selection;
  /** Taps add to the selection, and drags select everything in a box. */
  several: boolean;
  selectedOccupiable: boolean;
  /** Squares lit up by a drag from the palette. */
  dropTarget?: string[];
  landedIds: string[];
  /** The page photo behind the board, and how strongly it shows, from 0 to 1. */
  photoStrength: number;
  /** Places from a page that should be looked at. */
  review: { id: string; squares: string[]; edges: string[] }[];
  /** The one being looked at. */
  reviewId?: string;
  rememberedRooms: () => Room[];
  /** Any press on this board, before it does anything. */
  onPress?: () => void;
  onEdit: (change: (grid: Grid) => Grid) => void;
  onSelect: (selection: Selection) => void;
  onStamp: (squares: string[]) => void;
  onJoin: (square: string) => void;
  onLand: (ids: string[]) => void;
  onQuickAction: (action: QuickAction) => void;
  onRename: (roomId: string, name: string) => void;
  onRoomMenu: (roomId: string) => void;
  /** Makes a room of a blank area and returns its id. */
  onClaim: (squares: string[]) => string;
}

export function Board(props: Props) {
  const { grid, tool, options, stampType, selection, onEdit, onSelect } = props;
  const { guides, lineNumbers } = useSettings();
  const viewport = useViewport(grid, lineNumbers ? MARGIN + NUMBERS : MARGIN);
  const { frame, size, view, toFrame, toBoard, pointers } = viewport;
  const artId = useId();
  const photo = useStraightened(grid.photo);

  const [stroke, setStrokeState] = useState<Stroke>();
  const strokeRef = useRef<Stroke>(undefined);
  const setStroke = (next: Stroke | undefined) => {
    strokeRef.current = next;
    setStrokeState(next);
  };
  /** Room ids stay the same through one stroke, so the preview and the result match. */
  const strokeRooms = useRef<{ ids: string[]; remembered: Room[] }>({ ids: [], remembered: [] });
  const [drag, setDragState] = useState<Drag>();
  /** The latest one, because a quick flick lets go before the screen has caught up. */
  const dragRef = useRef<Drag>(undefined);
  const setDrag = (next: Drag | undefined) => {
    dragRef.current = next;
    setDragState(next);
  };
  const [stampAt, setStampAt] = useState<Point>();
  const [naming, setNaming] = useState<string>();
  const [byFinger, setByFinger] = useState(false);

  const gesture = useRef<Gesture>(undefined);
  const pressed = useRef<Point>({ x: 0, y: 0 });
  const moved = useRef(false);
  const tappedLabel = useRef<RoomLabel>(undefined);

  useImperativeHandle(props.ref, () => ({
    toBoard,
    scale: () => view.scale,
    reveal: viewport.reveal,
    contains: (x, y) => {
      const box = frame.current!.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    },
  }));

  // --- What is on screen ------------------------------------------------------------------------

  // During a stroke or drag this is the board as it would be on release.
  const shown = useMemo(() => {
    const context = roomContext(strokeRooms.current);
    if (stroke) return applyStroke(grid, stroke, context);
    if (drag?.kind === 'stretch') return setObjectSquares(grid, drag.id, drag.squares);
    if (drag?.kind === 'label') return changeRoom(grid, drag.roomId, { label: drag.at });
    if (drag?.kind === 'resize') return resizeBoard(grid, drag.side, drag.by, context);
    return grid;
  }, [grid, stroke, drag]);
  const labels = useMemo(() => roomLabels(shown), [shown]);
  const objects = useMemo(() => stackedObjects(shown), [shown]);
  const moving = drag?.kind === 'move' ? drag : undefined;

  const target = useMemo(() => {
    if (props.dropTarget) return props.dropTarget;
    if (moving) {
      const { dr, dc } = clampShift(
        grid,
        moving.selection,
        Math.round(moving.dy),
        Math.round(moving.dx),
      );
      const squares = selectionSquares(grid, moving.selection).map((square) => {
        const [row, column] = square.split(',').map(Number) as [number, number];
        return squareKey(row + dr, column + dc) as string;
      });
      // Nothing can stand on a cut-away square, so letting go here changes nothing.
      return squares.some((square) => grid.missing.includes(square)) ? undefined : squares;
    }
    if (tool === 'stamp' && stampType && stampAt) return dropSquares(stampType, stampAt, grid);
    return undefined;
  }, [props.dropTarget, moving, tool, stampType, stampAt, grid]);

  const chosen = !isEmpty(selection);
  const single =
    selection.objectIds.length === 1 && !selection.roomId
      ? shown.objects.find((object) => object.id === selection.objectIds[0])
      : undefined;
  const handles = useMemo(
    () => (single && tool === 'select' ? stretchHandles(single, view.scale) : []),
    [single, tool, view.scale],
  );
  const canResize = tool === 'select' && !chosen;

  // --- Pointers ---------------------------------------------------------------------------------

  const cancel = () => {
    setStroke(undefined);
    setDrag(undefined);
    setStampAt(undefined);
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    props.onPress?.();
    const at = toBoard(event.clientX, event.clientY);
    const onBoard =
      at.x > -0.4 && at.y > -0.4 && at.x < grid.columns + 0.4 && at.y < grid.rows + 0.4;
    const inside = at.x >= 0 && at.y >= 0 && at.x < grid.columns && at.y < grid.rows;
    if (event.button === 2) {
      const object = inside && !gesture.current && objectAt(grid, squareAtPoint(at, grid));
      if (object && !selection.objectIds.includes(object.id)) onSelect({ objectIds: [object.id] });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, toFrame(event.clientX, event.clientY));
    const finger = event.pointerType !== 'mouse';
    setByFinger(finger);

    if (pointers.current.size === 2) {
      cancel();
      gesture.current = { kind: 'pinch', start: viewport.startPinch() };
      return;
    }
    if (pointers.current.size > 2) return;

    pressed.current = toFrame(event.clientX, event.clientY);
    moved.current = false;
    tappedLabel.current = undefined;
    strokeRooms.current = { ids: [], remembered: props.rememberedRooms() };
    const several = props.several || event.shiftKey;

    if (event.button === 1) {
      gesture.current = { kind: 'pan', view, tap: false };
      return;
    }
    if (tool === 'select') {
      const reach = finger ? 24 : 14;
      const handle = handles
        .map((h) => ({ h, distance: Math.hypot(h.x - at.x, h.y - at.y) * view.scale }))
        .filter(({ distance }) => distance <= reach)
        .sort((a, b) => a.distance - b.distance)[0]?.h;
      // Inside the object a drag still moves it, however small the squares are.
      if (handle && single && !single.squares.includes(squareAt(at))) {
        gesture.current = { kind: 'stretch', id: single.id, handle: handle.handle, from: at };
        return;
      }
      const side =
        canResize && !inside
          ? gripAt(at, grid, view.scale, finger ? 34 : 24, lineNumbers)
          : undefined;
      if (side) {
        gesture.current = { kind: 'resize', side, from: at };
        return;
      }
    }
    if (!onBoard && tool !== 'stamp') {
      gesture.current = { kind: 'pan', view, tap: true };
      return;
    }

    // A name box can lie across a wall, where it would be in the way of a door or window.
    const onWalls = tool === 'wall' && (options.line === 'door' || options.line === 'window');
    const label = tool === 'stamp' || tool === 'join' || onWalls ? undefined : labelAt(labels, at);
    if (tool === 'join') {
      gesture.current = { kind: 'join' };
    } else if (tool === 'stamp') {
      gesture.current = { kind: 'stamp' };
      setStampAt(at);
    } else if (tool === 'select') {
      if (label?.roomId && !several && !selection.roomId) {
        gesture.current = { kind: 'label', label, dx: label.x - at.x, dy: label.y - at.y };
        return;
      }
      const square = squareAtPoint(at, grid);
      const object = inside && !label ? objectAt(grid, square) : undefined;
      const inRoom = inside && selection.roomId && roomAt(grid, square)?.id === selection.roomId;
      // Raise it so a finger doesn't hide it. The squares that light up stay under the finger.
      const lift = finger ? 0.7 : 0.08;
      if (label?.roomId && several) {
        onSelect(selectRoom(grid, label.roomId));
        gesture.current = { kind: 'pan', view, tap: false };
      } else if (inRoom || (object && selection.objectIds.includes(object.id))) {
        const tapped = several ? object?.id : undefined;
        gesture.current = { kind: 'move', selection, from: at, lift, tapped };
      } else if (object) {
        const next = several ? toggleObject(selection, object.id) : { objectIds: [object.id] };
        onSelect(next);
        gesture.current = { kind: 'move', selection: next, from: at, lift };
      } else if (several) {
        gesture.current = { kind: 'box', from: at, before: selection };
      } else {
        gesture.current = { kind: 'pan', view, tap: true, label };
      }
    } else {
      gesture.current = { kind: 'draw', label };
      // On a name box, wait for a drag before drawing, because a tap there means naming.
      if (!label) setStroke(startStroke(tool, at, grid, options));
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
    if (current.kind === 'pinch') return viewport.movePinch(current.start);

    const dx = here.x - pressed.current.x;
    const dy = here.y - pressed.current.y;
    if (!moved.current && Math.hypot(dx, dy) < TAP_SLOP) return;
    moved.current = true;

    switch (current.kind) {
      case 'pan':
        return viewport.panFrom(current.view, dx, dy);
      case 'stamp':
        return setStampAt(at);
      case 'move':
        return setDrag({
          kind: 'move',
          selection: current.selection,
          dx: at.x - current.from.x,
          dy: at.y - current.from.y,
          lift: current.lift,
        });
      case 'label':
        return setDrag({
          kind: 'label',
          roomId: current.label.roomId!,
          at: nearestInside(current.label.squares, {
            x: at.x + current.dx,
            y: at.y + current.dy,
          }),
        });
      case 'stretch': {
        const object = grid.objects.find((o) => o.id === current.id);
        if (!object) return;
        const squares = stretchedSquares(
          object,
          current.handle,
          Math.round(at.x - current.from.x),
          Math.round(at.y - current.from.y),
          grid,
        );
        return setDrag({ kind: 'stretch', id: object.id, squares });
      }
      case 'resize': {
        const { side, from } = current;
        const out = {
          top: from.y - at.y,
          bottom: at.y - from.y,
          left: from.x - at.x,
          right: at.x - from.x,
        };
        return setDrag({ kind: 'resize', side, by: clampResize(grid, side, out[side]) });
      }
      case 'box':
        onSelect(selectInBox(grid, current.before, boxOf(current.from, at)));
        return setDrag({ kind: 'box', from: current.from, to: at });
      case 'draw': {
        if (tool === 'select' || tool === 'stamp' || tool === 'join') return;
        const from = {
          x: (pressed.current.x - view.x) / view.scale,
          y: (pressed.current.y - view.y) / view.scale,
        };
        const before = strokeRef.current ?? startStroke(tool, from, grid, options);
        return setStroke(extendStroke(before, at, grid));
      }
    }
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const current = gesture.current;
    const last = pointers.current.size === 0;
    gesture.current = last ? undefined : { kind: 'done' };
    if (!current || !last) return;
    const at = toBoard(event.clientX, event.clientY);
    const context = () => roomContext(strokeRooms.current);
    const dropped = dragRef.current;
    setDrag(undefined);

    switch (current.kind) {
      case 'pan':
        if (!current.tap || moved.current) return;
        if (current.label) tappedLabel.current = current.label;
        else onSelect(NOTHING);
        return;
      case 'box':
        if (!moved.current && !event.shiftKey) onSelect(NOTHING);
        return;
      case 'stamp': {
        const squares = stampType && dropSquares(stampType, at, grid);
        if (squares) props.onStamp(squares);
        if (event.pointerType !== 'mouse') setStampAt(undefined);
        return;
      }
      case 'join':
        if (!moved.current) props.onJoin(squareAtPoint(at, grid));
        return;
      case 'label':
        if (!moved.current) tappedLabel.current = current.label;
        else if (dropped?.kind === 'label') {
          const { roomId, at: place } = dropped;
          onEdit((g) => changeRoom(g, roomId, { label: place }));
        }
        return;
      case 'move': {
        if (!moved.current) {
          if (current.tapped) onSelect(toggleObject(selection, current.tapped));
          return;
        }
        const dr = Math.round(at.y - current.from.y);
        const dc = Math.round(at.x - current.from.x);
        if (moveSelection(grid, current.selection, dr, dc, context()) === grid) return;
        onEdit((g) => moveSelection(g, current.selection, dr, dc, context()));
        props.onLand(current.selection.objectIds);
        return;
      }
      case 'stretch':
        if (dropped?.kind === 'stretch') {
          const { id, squares } = dropped;
          onEdit((g) => setObjectSquares(g, id, squares));
        }
        return;
      case 'resize':
        if (dropped?.kind === 'resize') {
          const { side, by } = dropped;
          onEdit((g) => resizeBoard(g, side, by, context()));
        }
        return;
      case 'draw': {
        const done = strokeRef.current;
        if (done) onEdit((g) => applyStroke(g, done, context(), true));
        else if (current.label) tappedLabel.current = current.label;
        setStroke(undefined);
      }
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
  const outline = useMemo(
    () =>
      selection.roomId ? outlineEdges(selectionSquares(grid, { ...selection, objectIds: [] })) : [],
    [grid, selection],
  );
  const chosenIds = new Set(selection.objectIds);
  const slide =
    drag?.kind === 'resize'
      ? { x: drag.side === 'left' ? -drag.by : 0, y: drag.side === 'top' ? -drag.by : 0 }
      : { x: 0, y: 0 };

  return (
    <div ref={frame} className="board-frame relative h-full w-full overflow-hidden">
      <svg
        role="img"
        aria-label={`Board${grid.name ? ` ${grid.name}` : ''}, ${grid.rows} rows by ${grid.columns} columns, ${grid.rooms.length} rooms, ${grid.objects.length} objects`}
        className={`board absolute inset-0 h-full w-full tool-${tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => pointers.current.size === 0 && setStampAt(undefined)}
        onClick={onClick}
        onContextMenu={(event) => event.preventDefault()}
      >
        <BoardDefs id={artId} />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <g transform={`translate(${slide.x} ${slide.y})`}>
            <Mat grid={shown} scale={view.scale} />
          </g>
          <g id={artId} transform={`translate(${slide.x} ${slide.y})`}>
            <Floor grid={shown} defs={artId} />
            {photo && props.photoStrength > 0 && (
              <TracedPhoto grid={shown} address={photo} strength={props.photoStrength} />
            )}
            {target && (
              <path d={squaresPath(target)} fill="#ffcf3f" fillOpacity=".55" className="target" />
            )}
            {objects.map((object) => {
              const lifted = moving && moving.selection.objectIds.includes(object.id);
              const { top, left, width, height } = objectBounds(object);
              return (
                <g key={object.id}>
                  {chosenIds.has(object.id) && !lifted && (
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
                  <g
                    transform={
                      lifted ? `translate(${moving.dx} ${moving.dy - moving.lift})` : undefined
                    }
                    filter={`url(#${artId}-${lifted ? 'lifted' : 'resting'})`}
                  >
                    <g
                      className={
                        props.landedIds.includes(object.id) && !lifted ? 'landed' : undefined
                      }
                    >
                      <PlacedArt object={object} />
                    </g>
                  </g>
                </g>
              );
            })}
            <Walls grid={shown} />
            <LineNumbers grid={shown} scale={view.scale} />
            {erasing.length > 0 && (
              <path
                d={edgesPath(erasing)}
                stroke="#d2553f"
                strokeWidth=".08"
                strokeDasharray=".12 .1"
                fill="none"
              />
            )}
            {stroke && guides && <StrokeGuide stroke={stroke} grid={grid} />}
          </g>
          {outline.length > 0 && !moving && (
            <path
              d={edgesPath(outline)}
              stroke="#2f6fb3"
              strokeWidth=".09"
              strokeDasharray=".2 .1"
              fill="none"
            />
          )}
          {labels.map(
            (label) =>
              (label.roomId === undefined || label.roomId !== naming) && (
                <g
                  key={label.roomId ?? label.squares[0]}
                  transform={`translate(${slide.x} ${slide.y})`}
                >
                  <NameBox label={label} defs={artId} />
                </g>
              ),
          )}
          {!stroke && !drag && <ReviewMarks places={props.review} currentId={props.reviewId} />}
          {drag?.kind === 'box' && <SelectBox {...boxOf(drag.from, drag.to)} />}
          {!moving &&
            handles.map((h) => (
              <circle
                key={h.key}
                cx={h.x}
                cy={h.y}
                r={5.5 / view.scale}
                fill="#fff"
                stroke="#2f6fb3"
                strokeWidth={2 / view.scale}
              />
            ))}
          {canResize && !stroke && (
            <Grips
              grid={shown}
              slide={slide}
              scale={view.scale}
              active={drag?.kind === 'resize' ? drag.side : undefined}
            />
          )}
        </g>
      </svg>

      {namingLabel && namingRoom && (
        <NameInput
          key={namingRoom.id}
          name={namingRoom.name}
          x={clampTo(view.x + namingLabel.x * view.scale, 130, size.width - 130)}
          y={clampTo(view.y + namingLabel.y * view.scale, 24, size.height - 24)}
          onDone={(name) => {
            if (name !== undefined) props.onRename(namingRoom.id, name);
            setNaming(undefined);
          }}
          onMore={() => props.onRoomMenu(namingRoom.id)}
        />
      )}

      {chosen && !drag && !stroke && !naming && tool === 'select' && (
        <QuickActions
          grid={grid}
          selection={selection}
          single={single !== undefined}
          gap={handles.length > 0 ? 30 : 8}
          occupiable={props.selectedOccupiable}
          view={view}
          size={size}
          onAction={props.onQuickAction}
        />
      )}
      {stroke && byFinger && view.scale < SMALL_SQUARE && (
        <Magnifier
          artId={artId}
          at={stroke.at}
          view={view}
          onRight={view.x + stroke.at.x * view.scale < size.width / 2}
        />
      )}
      {drag?.kind === 'resize' && guides && (
        <p className="size-note">
          {shown.rows} × {shown.columns}
        </p>
      )}
      <ZoomButtons viewport={viewport} />
    </div>
  );
}

function roomContext({ ids, remembered }: { ids: string[]; remembered: Room[] }): RoomContext {
  let used = 0;
  return { remembered, newId: () => (ids[used++] ??= crypto.randomUUID()) };
}

const clampTo = (value: number, min: number, max: number) =>
  Math.min(Math.max(min, max), Math.max(min, value));

const squareAt = ({ x, y }: Point) => `${Math.floor(y)},${Math.floor(x)}`;

const boxOf = (a: Point, b: Point) => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
});

/** Handles sit just outside the object, so they never cover it. */
function stretchHandles(object: Grid['objects'][number], scale: number) {
  const stretch = objectType(object.type).stretch;
  if (!stretch) return [];
  const { top, left, width, height } = objectBounds(object);
  const gap = 11 / scale;
  const xs = { left: left - gap, right: left + width + gap };
  const ys = { top: top - gap, bottom: top + height + gap };
  const handles: { key: string; x: number; y: number; handle: StretchHandle }[] = SIDES.map(
    (side) => ({
      key: side,
      x: side === 'left' || side === 'right' ? xs[side] : left + width / 2,
      y: side === 'top' || side === 'bottom' ? ys[side] : top + height / 2,
      handle: { kind: 'side', side },
    }),
  );
  if (stretch === 'shape') {
    for (const vertical of ['top', 'bottom'] as const) {
      for (const horizontal of ['left', 'right'] as const) {
        const row = vertical === 'top' ? top : top + height - 1;
        const column = horizontal === 'left' ? left : left + width - 1;
        if (!object.squares.includes(squareKey(row, column))) continue;
        handles.push({
          key: `${vertical} ${horizontal}`,
          x: xs[horizontal],
          y: ys[vertical],
          handle: { kind: 'corner', vertical, horizontal },
        });
      }
    }
  }
  return handles;
}

const GRIP_GAP = 14;
/** Pixels that the line numbers take on the right and below. The grips go outside them. */
const NUMBERS = 16;

function gripPlaces(grid: Grid, scale: number, lineNumbers: boolean): Record<Side, Point> {
  const near = GRIP_GAP / scale;
  const far = (lineNumbers ? GRIP_GAP + NUMBERS : GRIP_GAP) / scale;
  return {
    top: { x: grid.columns / 2, y: -near },
    bottom: { x: grid.columns / 2, y: grid.rows + far },
    left: { x: -near, y: grid.rows / 2 },
    right: { x: grid.columns + far, y: grid.rows / 2 },
  };
}

function gripAt(
  at: Point,
  grid: Grid,
  scale: number,
  reach: number,
  lineNumbers: boolean,
): Side | undefined {
  const middle = gripPlaces(grid, scale, lineNumbers);
  return SIDES.find(
    (side) => Math.hypot(middle[side].x - at.x, middle[side].y - at.y) * scale <= reach,
  );
}

/** One small bar per side of the board. Dragging it adds or removes rows or columns. */
function Grips(props: { grid: Grid; slide: Point; scale: number; active?: Side }) {
  const { grid, slide, scale } = props;
  const px = 1 / scale;
  const places = gripPlaces(grid, scale, useSettings().lineNumbers);
  return (
    <g transform={`translate(${slide.x} ${slide.y})`}>
      {SIDES.map((side) => {
        const across = side === 'top' || side === 'bottom';
        const { x, y } = places[side];
        const w = (across ? 36 : 7) * px;
        const h = (across ? 7 : 36) * px;
        return (
          <rect
            key={side}
            className={across ? 'grip-row' : 'grip-column'}
            x={x - w / 2}
            y={y - h / 2}
            width={w}
            height={h}
            rx={3.5 * px}
            fill={props.active === side ? '#2f6fb3' : '#8d8496'}
          />
        );
      })}
    </g>
  );
}

/** Above the floors and below everything else, so what has been drawn covers it. */
function TracedPhoto(props: { grid: Grid; address: string; strength: number }) {
  const { x, y } = photoPlace(props.grid);
  const { rows, columns } = props.grid.photo!;
  return (
    <image
      href={props.address}
      x={x - PHOTO_MARGIN}
      y={y - PHOTO_MARGIN}
      width={columns + 2 * PHOTO_MARGIN}
      height={rows + 2 * PHOTO_MARGIN}
      preserveAspectRatio="none"
      opacity={props.strength}
    />
  );
}

/** Amber outlines around what the app isn't sure about. */
function ReviewMarks(props: { places: Props['review']; currentId?: string }) {
  const { places, currentId } = props;
  // The current one last, so it lies on top.
  const sorted = [...places].sort(
    (a, b) => Number(a.id === currentId) - Number(b.id === currentId),
  );
  return (
    <g fill="none" strokeLinecap="round" pointerEvents="none">
      {sorted.map(({ id, squares, edges }) => {
        const d = edgesPath(edges.length > 0 ? edges : outlineEdges(squares));
        const now = id === currentId;
        return (
          <g key={id}>
            {now && squares.length > 0 && (
              <path d={squaresPath(squares)} fill="#f0a500" fillOpacity=".25" />
            )}
            <path d={d} stroke="#fff" strokeWidth={now ? 0.2 : 0.12} />
            <path
              d={d}
              stroke="#e08a00"
              strokeWidth={now ? 0.13 : 0.07}
              strokeDasharray={now ? undefined : '.16 .14'}
            />
          </g>
        );
      })}
    </g>
  );
}

function SelectBox({ x0, y0, x1, y1 }: ReturnType<typeof boxOf>) {
  return (
    <rect
      x={x0}
      y={y0}
      width={x1 - x0}
      height={y1 - y0}
      fill="#2f6fb3"
      fillOpacity=".15"
      stroke="#2f6fb3"
      strokeWidth=".04"
    />
  );
}

/** The board around the finger, enlarged, in a corner the finger isn't covering. */
function Magnifier(props: { artId: string; at: Point; view: View; onRight: boolean }) {
  const SIZE = 132;
  const zoom = 62;
  return (
    <svg
      className={`magnifier ${props.onRight ? 'right-2' : 'left-2'}`}
      width={SIZE}
      height={SIZE}
      aria-hidden="true"
    >
      <g
        transform={`translate(${SIZE / 2 - props.at.x * zoom} ${SIZE / 2 - props.at.y * zoom}) scale(${zoom})`}
      >
        <use href={`#${props.artId}`} />
      </g>
      <path
        d={`M${SIZE / 2 - 8} ${SIZE / 2}h16M${SIZE / 2} ${SIZE / 2 - 8}v16`}
        stroke="#d2553f"
        strokeWidth="2"
      />
    </svg>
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
  if (stroke.tool === 'brush' && stroke.fill.kind === 'cut') {
    return <path d={squaresPath(stroke.squares)} fill="#2f6fb3" fillOpacity=".18" />;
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
        stroke="#fff"
        strokeWidth=".05"
        paintOrder="stroke"
      >
        {rows} × {columns}
      </text>
    </>
  );
}

function NameInput(props: {
  name: string;
  x: number;
  y: number;
  onDone: (name: string | undefined) => void;
  onMore: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const finish = (name: string | undefined) => {
    if (finished.current) return;
    finished.current = true;
    props.onDone(name);
  };
  return (
    <div className="name-input" style={{ left: props.x, top: props.y }}>
      <input
        ref={input}
        autoFocus
        defaultValue={props.name}
        maxLength={80}
        aria-label="Room name"
        placeholder="Room name"
        enterKeyHint="done"
        autoComplete="off"
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => finish(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(event.currentTarget.value);
          if (event.key === 'Escape') finish(undefined);
        }}
      />
      <button
        type="button"
        aria-label="More about this room"
        title="Color, floor, type and more"
        // Keeps the name box from closing before the click arrives.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          finish(input.current!.value);
          props.onMore();
        }}
      >
        <Icon name="more" size={20} />
      </button>
    </div>
  );
}

function QuickActions(props: {
  grid: Grid;
  selection: Selection;
  single: boolean;
  /** Pixels between the selection and the bar. */
  gap: number;
  occupiable: boolean;
  view: View;
  size: { width: number; height: number };
  onAction: (action: QuickAction) => void;
}) {
  const { view, size, single, gap } = props;
  const squares = selectionSquares(props.grid, props.selection);
  if (squares.length === 0) return null;
  const { top, left, width, height } = squareBounds(squares);
  const barWidth = single ? 232 : 186;
  const barHeight = single ? 88 : 48;
  const above = view.y + top * view.scale - barHeight - gap;
  const below = view.y + (top + height) * view.scale + gap;
  const y = below + barHeight <= size.height ? below : above;
  return (
    <div
      role="toolbar"
      aria-label={props.selection.roomId ? 'Room actions' : 'Object actions'}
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
        {QUICK_ACTIONS.filter(({ action }) => single || action !== 'rotate').map(
          ({ action, icon, label }) => (
            <button
              key={action}
              className="button ghost flex-1"
              aria-label={label}
              title={label}
              onClick={() => props.onAction(action)}
            >
              <Icon name={icon} />
            </button>
          ),
        )}
      </div>
      {single && (
        <label className="flex h-10 cursor-pointer items-center gap-2 px-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={props.occupiable}
            onChange={() => props.onAction('occupy')}
          />
          Can be occupied
        </label>
      )}
    </div>
  );
}
