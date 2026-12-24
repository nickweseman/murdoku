import { useEffect, useRef, useState } from 'react';
import type { CustomObject } from '../model/customObjects.ts';
import { currentGrid, rememberedRooms, type Draft } from '../model/draft.ts';
import { FLOORS, floorType } from '../model/floors.ts';
import { neighborGrid } from '../model/grids.ts';
import {
  addObject,
  dropSquares,
  duplicateObject,
  isOccupiable,
  objectType,
  rotateObject,
  toggleOccupiable,
} from '../model/objects.ts';
import type { Grid, Puzzle, ReviewItem } from '../model/puzzle.ts';
import { claimRegion, joinArea, renameRoom, roomAt, type RoomContext } from '../model/rooms.ts';
import {
  copySelection,
  flipSelection,
  isEmpty,
  moveSelection,
  NOTHING,
  presentSelection,
  removeSelection,
  selectedObjects,
  selectRoom,
  type Selection,
} from '../model/selection.ts';
import { isUndrawn } from '../model/tracing.ts';
import type { DrawOptions, FillKind, LineKind } from '../model/strokes.ts';
import { checkItem, acceptBoard, openItems, reviewPlaces } from '../model/review.ts';
import { snap } from '../lib/feedback.ts';
import { useSettings } from '../lib/settings.ts';
import { readPref, writePref } from '../lib/prefs.ts';
import { Board, type BoardHandle, type QuickAction, type Tool } from './Board.tsx';
import { FloorSwatch } from './BoardArt.tsx';
import { GridSlot, GridTabs, useGridView } from './GridTabs.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Palette } from './Palette.tsx';
import { ReviewBar } from './ReviewBar.tsx';
import { RoomMenu } from './RoomMenu.tsx';
import { sheetOpen } from './Sheet.tsx';

const TOOLS: {
  tool: Exclude<Tool, 'stamp' | 'join'>;
  icon: IconName;
  label: string;
  key: string;
}[] = [
  { tool: 'select', icon: 'select', label: 'Select', key: 'v' },
  { tool: 'wall', icon: 'wall', label: 'Wall', key: 'w' },
  { tool: 'erase', icon: 'erase', label: 'Eraser', key: 'e' },
  { tool: 'brush', icon: 'brush', label: 'Brush', key: 'b' },
  { tool: 'rectangle', icon: 'rectangle', label: 'Room box', key: 'r' },
];

const LINES: { value: LineKind; label: string; help: string }[] = [
  {
    value: 'wall',
    label: 'Wall',
    help: 'Drag along the grid lines. Drag straight back to shorten.',
  },
  {
    value: 'light',
    label: 'Light line',
    help: 'Separates areas that have no solid wall between them.',
  },
  {
    value: 'door',
    label: 'Door',
    help: 'Tap a wall to put a door on it, the outer edge included.',
  },
  { value: 'window', label: 'Window', help: 'Tap a wall to put a window on it.' },
];
const FILLS: { value: FillKind; label: string }[] = [
  { value: 'room', label: 'Room' },
  { value: 'floor', label: 'Floor' },
  { value: 'cut', label: 'Cut away' },
];

function helpFor(tool: Tool, options: DrawOptions, several: boolean, stampType?: string): string {
  const box = tool === 'rectangle';
  switch (tool) {
    case 'stamp':
      return stampType ? `Tap squares to place: ${objectType(stampType).name}.` : '';
    case 'join':
      return 'Tap the area that belongs to the same room.';
    case 'select':
      return several
        ? 'Tap things, or drag a box around them. Tap a room name for the whole room.'
        : 'Tap or drag an object or a room name. Drag a bar on the edge to resize the board.';
    case 'erase':
      return 'Drag along a wall to remove it. A door or window goes first.';
    case 'wall':
      return LINES.find(({ value }) => value === options.line)!.help;
    default:
      if (options.fill === 'floor') {
        const name = options.floor ? floorType(options.floor).name.toLowerCase() : 'plain floor';
        return `Drag ${box ? 'a box' : 'over squares'} to lay ${name}.`;
      }
      if (options.fill === 'cut')
        return 'Drag to cut squares away. Start on a gap to put them back.';
      return box
        ? 'Drag from corner to corner to make a room.'
        : 'Drag over squares to make a room. Start in a room and drag out to grow it.';
  }
}

const NO_PLACES: ReturnType<typeof reviewPlaces> = [];

const newContext = (draft: Draft, gridId: string): RoomContext => ({
  newId: () => crypto.randomUUID(),
  remembered: rememberedRooms(draft, gridId),
});

/** Build mode: the board or boards, the object palette and the drawing tools. */
export function Builder(props: {
  draft: Draft;
  /** False while a dialog is open, so typing there doesn't draw. */
  shortcuts: boolean;
  onEdit: (change: (grid: Grid) => Grid, gridId?: string) => void;
  onEditPuzzle: (change: (puzzle: Puzzle) => Puzzle) => void;
  onProblem: (text: string) => void;
  custom: CustomObject[];
  onSaveCustom: (object: CustomObject) => void;
  onPhotos: () => void;
  onRead: () => void;
  /** Opens a person, or the case details without one. */
  onDetails: (personId?: string) => void;
}) {
  const { draft } = props;
  const { grids } = draft.puzzle;
  const [tool, setTool] = useState<Tool>('wall');
  const [options, setOptions] = useState<DrawOptions>({
    line: 'wall',
    fill: 'room',
    floor: 'wood',
  });
  const [several, setSeveral] = useState(false);
  const [stampType, setStampType] = useState<string>();
  const [activeId, setActiveId] = useState(grids[0]!.id);
  const [gridView, setGridView] = useGridView();
  const [chosen, setChosen] = useState<Selection>(NOTHING);
  const [dropTarget, setDropTarget] = useState<{ gridId: string; squares: string[] }>();
  const [landedIds, setLandedIds] = useState<string[]>([]);
  const [roomMenu, setRoomMenu] = useState<string>();
  /** The last room named or furnished, for palette suggestions. */
  const [workingIn, setWorkingIn] = useState<string>();
  const [joining, setJoining] = useState<string>();
  const boards = useRef(new Map<string, BoardHandle>());
  const [photo, setPhoto] = useState(() => readPref('photo', { shown: true, strength: 50 }));
  const changePhoto = (next: typeof photo) => {
    setPhoto(next);
    writePref('photo', next);
  };
  const togglePhoto = () => changePhoto({ ...photo, shown: !photo.shown });

  const { guides } = useSettings();
  const items = openItems(draft.puzzle);
  const [reviewId, setReviewId] = useState<string>();
  const reviewing = items.find((item) => item.id === reviewId);
  const showItem = (item: ReviewItem | undefined) => {
    setReviewId(item?.id);
    setChosen(NOTHING);
    const on = grids.find((g) => g.id === item?.gridId);
    if (!item || !on) return;
    setActiveId(on.id);
    // The next tap should change it, whatever tool was used before.
    setTool('select');
    setStampType(undefined);
    if (item.kind === 'object') setChosen({ objectIds: [item.targetId!] });
    const place = reviewPlaces(draft.puzzle, on).find(({ id }) => id === item.id);
    const [axis, r, c] = (place?.edges[0] ?? '').split(':');
    const [row, column] = axis
      ? [Number(r), Number(c)]
      : (place?.squares[0] ?? '0,0').split(',').map(Number);
    boards.current.get(on.id)?.reveal(column! + 0.5, row! + 0.5);
  };
  /** Marks it as looked at and goes on to the next. */
  const checked = (item: ReviewItem) => {
    const next = items[items.indexOf(item) + 1] ?? items.find((other) => other !== item);
    props.onEditPuzzle((p) => checkItem(p, item.id));
    showItem(next);
  };

  const grid = currentGrid(draft, activeId);
  const selection = presentSelection(grid, chosen);
  const objects = selectedObjects(grid, selection);
  const selected = objects.length === 1 && !selection.roomId ? objects[0] : undefined;
  const edit = (change: (grid: Grid) => Grid) => props.onEdit(change, grid.id);
  const context = () => newContext(draft, grid.id);

  /** What is selected belongs to one grid, so it doesn't come along. */
  const activate = (id: string) => {
    if (id === grid.id) return;
    setActiveId(id);
    setChosen(NOTHING);
  };

  const chooseTool = (next: Tool) => {
    setTool(next);
    setStampType(undefined);
    if (next !== 'select') setChosen(NOTHING);
  };
  const select = (next: Selection) => {
    setChosen(next);
    if (isEmpty(next)) return;
    setTool('select');
    setStampType(undefined);
  };
  const land = (ids: string[]) => {
    setLandedIds(ids);
    snap();
  };

  const onQuickAction = (action: QuickAction) => {
    if (isEmpty(selection)) return;
    switch (action) {
      case 'rotate':
        if (selected && rotateObject(grid, selected.id) === grid) {
          return props.onProblem('There is no room to turn this here.');
        }
        return selected && edit((g) => rotateObject(g, selected.id));
      case 'occupy':
        return selected && edit((g) => toggleOccupiable(g, selected.id));
      case 'flip':
        return edit((g) => flipSelection(g, selection, context()));
      case 'delete':
        setChosen(NOTHING);
        return edit((g) => removeSelection(g, selection));
      case 'duplicate': {
        if (selected) {
          const id = crypto.randomUUID();
          edit((g) => duplicateObject(g, selected.id, id));
          setChosen({ objectIds: [id] });
          return land([id]);
        }
        const copy = copySelection(grid, selection, context());
        if (!copy) {
          return props.onProblem('There is no blank space big enough for a copy of this room.');
        }
        edit(() => copy.grid);
        setChosen(copy.selection);
        return land(copy.selection.objectIds);
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!props.shortcuts || sheetOpen() || event.altKey || event.ctrlKey || event.metaKey) return;
    if ((event.target as HTMLElement).matches('input:not([type=checkbox]), textarea, select'))
      return;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    const match = TOOLS.find((t) => t.key === key);
    if (match) return run(() => chooseTool(match.tool));
    if (key === 'p' && grids.some((g) => g.photo)) return run(togglePhoto);
    if (key === 'n' && items.length > 0) {
      const at = reviewing ? items.indexOf(reviewing) : -1;
      return run(() => showItem(items[(at + 1) % items.length]));
    }
    if ((key === '[' || key === ']') && grids.length > 1) {
      return run(() => activate(neighborGrid(grids, grid.id, key === '[' ? -1 : 1).id));
    }
    if (key === 'escape') {
      return run(() => {
        setSeveral(false);
        if (stampType || joining) chooseTool('select');
        setJoining(undefined);
        setChosen(NOTHING);
        setReviewId(undefined);
      });
    }
    if (isEmpty(selection)) return;
    const nudge = (dr: number, dc: number) =>
      run(() => edit((g) => moveSelection(g, selection, dr, dc, context())));
    switch (key) {
      case 'arrowup':
        return nudge(-1, 0);
      case 'arrowdown':
        return nudge(1, 0);
      case 'arrowleft':
        return nudge(0, -1);
      case 'arrowright':
        return nudge(0, 1);
      case 't':
        return run(() => onQuickAction('rotate'));
      case 'f':
        return run(() => onQuickAction('flip'));
      case 'd':
        return run(() => onQuickAction('duplicate'));
      case 'delete':
      case 'backspace':
        return run(() => onQuickAction('delete'));
    }
  };
  const keyHandler = useRef(onKeyDown);
  useEffect(() => {
    keyHandler.current = onKeyDown;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const squaresUnder = (type: string, x: number, y: number) => {
    for (const g of grids) {
      const board = boards.current.get(g.id);
      // The board can extend past its frame when zoomed in; a drop there is on something else.
      if (!board?.contains(x, y)) continue;
      const squares = dropSquares(type, board.toBoard(x, y), g);
      return squares && { gridId: g.id, squares };
    }
    return undefined;
  };

  const drawing = tool !== 'select' && tool !== 'stamp';
  const chips = <T extends string>(
    label: string,
    items: { value: T; label: string }[],
    value: T,
    onChange: (value: T) => void,
  ) => (
    <div className="chips" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          className="chip"
          aria-pressed={item.value === value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <main className="app-board">
        {draft.puzzle.review && (
          <ReviewBar
            puzzle={draft.puzzle}
            items={items}
            current={reviewing}
            onChoose={showItem}
            onChecked={checked}
            onOpen={(item) => props.onDetails(item.targetId)}
            onAccept={() => {
              showItem(undefined);
              props.onEditPuzzle(acceptBoard);
            }}
          />
        )}
        <GridTabs
          grids={grids}
          activeId={grid.id}
          view={gridView}
          onView={setGridView}
          onChoose={activate}
        />
        <div className="boards" data-view={gridView}>
          {grids.map((g) => (
            <GridSlot
              key={g.id}
              grids={grids}
              grid={g}
              activeId={grid.id}
              onChoose={() => activate(g.id)}
            >
              <Board
                ref={(handle) => {
                  if (handle) boards.current.set(g.id, handle);
                  else boards.current.delete(g.id);
                }}
                grid={g}
                tool={tool}
                options={options}
                stampType={stampType}
                selection={g.id === grid.id ? selection : NOTHING}
                several={several}
                selectedOccupiable={selected ? isOccupiable(selected) : false}
                dropTarget={dropTarget?.gridId === g.id ? dropTarget.squares : undefined}
                landedIds={landedIds}
                photoStrength={photo.shown ? photo.strength / 100 : 0}
                review={draft.puzzle.review ? reviewPlaces(draft.puzzle, g) : NO_PLACES}
                reviewId={reviewId}
                rememberedRooms={() => rememberedRooms(draft, g.id)}
                onPress={() => activate(g.id)}
                onEdit={(change) => props.onEdit(change, g.id)}
                onSelect={select}
                onStamp={(squares) => {
                  const id = crypto.randomUUID();
                  if (addObject(g, stampType!, squares, id) === g) return;
                  props.onEdit((now) => addObject(now, stampType!, squares, id), g.id);
                  land([id]);
                }}
                onJoin={(square) => {
                  props.onEdit((now) => joinArea(now, joining!, square), g.id);
                  setJoining(undefined);
                  chooseTool('select');
                }}
                onLand={land}
                onQuickAction={onQuickAction}
                onRename={(id, name) => {
                  setWorkingIn(id);
                  props.onEdit((now) => renameRoom(now, id, name), g.id);
                }}
                onRoomMenu={setRoomMenu}
                onClaim={(squares) => {
                  const id = crypto.randomUUID();
                  props.onEdit((now) => claimRegion(now, squares, id), g.id);
                  return id;
                }}
              />
            </GridSlot>
          ))}
        </div>
        {grids.some((g) => g.photo) && (
          <div className="photo-strength no-print">
            {grids.some((g) => g.photo && isUndrawn(g)) && (
              <button className="button primary px-3" onClick={props.onRead}>
                Read the page
              </button>
            )}
            <button
              className="button round"
              aria-label="Page photo"
              aria-pressed={photo.shown}
              title={photo.shown ? 'Hide the page photo (P)' : 'Show the page photo (P)'}
              onClick={togglePhoto}
            >
              <Icon name="photo" size={18} />
            </button>
            {photo.shown && (
              <input
                type="range"
                min="10"
                max="100"
                step="5"
                aria-label="Strength of the page photo"
                value={photo.strength}
                onChange={(event) =>
                  changePhoto({ ...photo, strength: Number(event.target.value) })
                }
              />
            )}
          </div>
        )}
      </main>

      <aside className={`app-palette no-print ${drawing ? 'shrunk' : ''}`}>
        <button className="palette-handle" onClick={() => chooseTool('select')}>
          Show objects
        </button>
        <Palette
          stampType={stampType}
          roomName={grid.rooms.find((room) => room.id === workingIn)?.name ?? ''}
          custom={props.custom}
          onSaveCustom={props.onSaveCustom}
          boardScale={() => boards.current.get(grid.id)?.scale() ?? 48}
          onStamp={(type) => {
            if (type === stampType) return chooseTool('select');
            setChosen(NOTHING);
            setStampType(type);
            setTool('stamp');
          }}
          onDrag={(type, x, y) => setDropTarget(squaresUnder(type, x, y))}
          onDragEnd={() => setDropTarget(undefined)}
          onDrop={(type, x, y) => {
            const found = squaresUnder(type, x, y);
            if (!found) return;
            const id = crypto.randomUUID();
            const target = grids.find((g) => g.id === found.gridId)!;
            if (addObject(target, type, found.squares, id) === target) return;
            props.onEdit((g) => addObject(g, type, found.squares, id), found.gridId);
            setActiveId(found.gridId);
            setWorkingIn(roomAt(target, found.squares[0]!)?.id);
            select({ objectIds: [id] });
            land([id]);
          }}
        />
      </aside>

      <nav className="app-tools no-print" aria-label="Tools">
        {guides && <p className="tool-help">{helpFor(tool, options, several, stampType)}</p>}
        <div className="tool-options">
          {tool === 'select' &&
            chips(
              'Selecting',
              [
                { value: 'one', label: 'One' },
                { value: 'several', label: 'Several' },
              ],
              several ? 'several' : 'one',
              (value) => {
                setSeveral(value === 'several');
                setChosen(NOTHING);
              },
            )}
          {tool === 'wall' &&
            chips('Line', LINES, options.line, (line) => setOptions({ ...options, line }))}
          {(tool === 'brush' || tool === 'rectangle') &&
            chips('Fill', FILLS, options.fill, (fill) => setOptions({ ...options, fill }))}
          {(tool === 'brush' || tool === 'rectangle') && options.fill === 'floor' && (
            <div className="floor-row" role="group" aria-label="Floor">
              {[{ id: '', name: 'Plain' }, ...FLOORS].map(({ id, name }) => (
                <button
                  key={id}
                  className="floor-button"
                  aria-pressed={options.floor === id}
                  onClick={() => setOptions({ ...options, floor: id })}
                >
                  <FloorSwatch id={id} />
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="tool-row">
          {TOOLS.map(({ tool: id, icon, label, key }) => (
            <button
              key={id}
              className="tool"
              aria-pressed={tool === id}
              title={`${label} (${key.toUpperCase()})`}
              onClick={() => chooseTool(id)}
            >
              <Icon name={icon} />
              <span>{label}</span>
              <kbd>{key.toUpperCase()}</kbd>
            </button>
          ))}
        </div>
        {!draft.puzzle.photos && (
          <div className="tool-secondary wide-only">
            <button className="button w-full px-2 text-sm" onClick={props.onPhotos}>
              <Icon name="photo" size={18} /> Start from a photo
            </button>
          </div>
        )}
      </nav>

      {roomMenu && (
        <RoomMenu
          grid={grid}
          roomId={roomMenu}
          onEdit={edit}
          onClose={() => setRoomMenu(undefined)}
          onJoin={() => {
            chooseTool('join');
            setJoining(roomMenu);
            setRoomMenu(undefined);
          }}
          onSelect={() => {
            select(selectRoom(grid, roomMenu));
            setRoomMenu(undefined);
          }}
        />
      )}
    </>
  );
}
