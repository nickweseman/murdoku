import { useEffect, useRef, useState } from 'react';
import { Board, type BoardHandle, type QuickAction, type Tool } from './components/Board.tsx';
import { CaseDetails } from './components/CaseDetails.tsx';
import { Icon, type IconName } from './components/Icon.tsx';
import { Library } from './components/Library.tsx';
import { NewBoard } from './components/NewBoard.tsx';
import { Palette } from './components/Palette.tsx';
import { checkHealth } from './lib/health.ts';
import { useDraft } from './lib/useDraft.ts';
import { currentGrid, rememberedRooms } from './model/draft.ts';
import { redoTarget, undoTarget } from './model/history.ts';
import {
  addObject,
  dropSquares,
  duplicateObject,
  flipObject,
  isOccupiable,
  moveObject,
  objectBounds,
  objectType,
  removeObject,
  rotateObject,
  toggleOccupiable,
} from './model/objects.ts';
import { puzzleTitle } from './model/library.ts';
import { createPuzzle } from './model/puzzle.ts';
import { claimRegion, renameRoom } from './model/rooms.ts';

const TOOLS: {
  tool: Exclude<Tool, 'stamp'>;
  icon: IconName;
  label: string;
  key: string;
  help: string;
}[] = [
  {
    tool: 'select',
    icon: 'select',
    label: 'Select',
    key: 'v',
    help: 'Tap or drag an object. Drag the floor to move around.',
  },
  {
    tool: 'wall',
    icon: 'wall',
    label: 'Wall',
    key: 'w',
    help: 'Drag along the grid lines. Drag straight back to shorten.',
  },
  {
    tool: 'erase',
    icon: 'erase',
    label: 'Eraser',
    key: 'e',
    help: 'Drag along a wall to remove it.',
  },
  {
    tool: 'brush',
    icon: 'brush',
    label: 'Brush',
    key: 'b',
    help: 'Drag over squares to make a room. Start in a room and drag out to grow it.',
  },
  {
    tool: 'rectangle',
    icon: 'rectangle',
    label: 'Room box',
    key: 'r',
    help: 'Drag from corner to corner to make a room.',
  },
];

/** Asks for a new sign-in when the old one has expired. Checked again whenever the app reopens. */
function useSignedOut(): boolean {
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void checkHealth().then((health) => {
        // Being offline says nothing about the sign-in, so leave the notice as it was.
        if (health.state !== 'unavailable') setSignedOut(health.state === 'signed-out');
      });
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  return signedOut;
}

export function App() {
  const { draft, saveState, damaged, canSave, library, edit, editPuzzle, undo, redo } = useDraft();
  const signedOut = useSignedOut();
  const [tool, setTool] = useState<Tool>('wall');
  const [stampType, setStampType] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<string[]>();
  const [landedId, setLandedId] = useState<string>();
  const [dialog, setDialog] = useState<'library' | 'new' | 'details'>();
  const [problem, setProblem] = useState<string>();
  const board = useRef<BoardHandle>(null);

  const grid = draft && currentGrid(draft);
  const selected = grid?.objects.find((object) => object.id === selectedId);

  const chooseTool = (next: Tool) => {
    setTool(next);
    setStampType(undefined);
    if (next !== 'select') setSelectedId(undefined);
  };
  const startBoard = () => {
    setSelectedId(undefined);
    chooseTool('wall');
  };
  const land = (id: string) => {
    setLandedId(id);
    navigator.vibrate?.(10);
  };

  const onQuickAction = (action: QuickAction) => {
    if (!selected) return;
    const { id } = selected;
    switch (action) {
      case 'rotate':
        return edit((g) => rotateObject(g, id));
      case 'flip':
        return edit((g) => flipObject(g, id));
      case 'occupy':
        return edit((g) => toggleOccupiable(g, id));
      case 'delete':
        setSelectedId(undefined);
        return edit((g) => removeObject(g, id));
      case 'duplicate': {
        const copy = crypto.randomUUID();
        edit((g) => duplicateObject(g, id, copy));
        setSelectedId(copy);
        return land(copy);
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!grid || dialog || event.altKey) return;
    if ((event.target as HTMLElement).matches('input:not([type=checkbox])')) return;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (event.ctrlKey || event.metaKey) {
      if (key === 'z') run(event.shiftKey ? redo : undo);
      else if (key === 'y') run(redo);
      return;
    }
    const match = TOOLS.find((t) => t.key === key);
    if (match) return run(() => chooseTool(match.tool));
    if (key === 'escape')
      return run(() => (stampType ? chooseTool('select') : setSelectedId(undefined)));
    if (!selected) return;
    const { top, left } = objectBounds(selected);
    const nudge = (dr: number, dc: number) =>
      run(() => edit((g) => moveObject(g, selected.id, top + dr, left + dc)));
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
    const frame = document.querySelector('.board-frame')?.getBoundingClientRect();
    if (!grid || !board.current || !frame) return undefined;
    // The board can extend past its frame when zoomed in; a drop there is a drop on something else.
    if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) return undefined;
    return dropSquares(type, board.current.toBoard(x, y), grid);
  };

  const help =
    tool === 'stamp' && stampType
      ? `Tap squares to place: ${objectType(stampType).name}.`
      : TOOLS.find((t) => t.tool === tool)?.help;
  const drawing = tool !== 'select' && tool !== 'stamp';

  return (
    <div className="app">
      <header className="app-header no-print">
        <h1 className="mr-auto min-w-0 text-lg font-bold">
          <button
            className="min-h-11 w-full truncate text-left"
            title="Case details"
            disabled={!draft}
            onClick={() => setDialog('details')}
          >
            {draft ? puzzleTitle(draft.puzzle) : 'Murdoku Board'}
          </button>
        </h1>
        <button
          className="button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!draft || undoTarget(draft.history) === undefined}
          onClick={undo}
        >
          <Icon name="undo" />
        </button>
        <button
          className="button"
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          disabled={!draft || redoTarget(draft.history) === undefined}
          onClick={redo}
        >
          <Icon name="redo" />
        </button>
        <button
          className="button"
          aria-label="Boards"
          title="Boards"
          disabled={!canSave}
          onClick={() => setDialog('library')}
        >
          <Icon name="library" />
        </button>
        <button className="button px-3" onClick={() => setDialog('new')} disabled={!grid}>
          <Icon name="new" size={18} />
          New
        </button>
      </header>

      <div className="notices" role="status">
        {signedOut && (
          <p>
            Your sign-in has expired. This board is kept on this device.{' '}
            <button className="underline" onClick={() => window.location.reload()}>
              Sign in again
            </button>
          </p>
        )}
        {saveState === 'failed' && (
          <p>
            Changes aren’t being saved on this device. Close other copies of the app and reload.
          </p>
        )}
        {problem && (
          <p>
            {problem}{' '}
            <button className="underline" onClick={() => setProblem(undefined)}>
              OK
            </button>
          </p>
        )}
        {damaged && (
          <p>The board you had open couldn’t be read. It was kept, and another one was opened.</p>
        )}
      </div>

      <main className="app-board">
        {grid && draft && (
          <Board
            key={`${draft.puzzle.id} ${grid.id}`}
            ref={board}
            grid={grid}
            tool={tool}
            stampType={stampType}
            selected={selected}
            selectedOccupiable={selected ? isOccupiable(selected) : false}
            dropTarget={dropTarget}
            landedId={landedId}
            rememberedRooms={() => rememberedRooms(draft)}
            onEdit={edit}
            onSelect={(id) => {
              setSelectedId(id);
              if (id) {
                setTool('select');
                setStampType(undefined);
              }
            }}
            onStamp={(squares) => {
              const id = crypto.randomUUID();
              edit((g) => addObject(g, stampType!, squares, id));
              land(id);
            }}
            onMove={(id, top, left) => {
              edit((g) => moveObject(g, id, top, left));
              land(id);
            }}
            onQuickAction={onQuickAction}
            onRename={(id, name) => edit((g) => renameRoom(g, id, name))}
            onClaim={(squares) => {
              const id = crypto.randomUUID();
              edit((g) => claimRegion(g, squares, id));
              return id;
            }}
          />
        )}
        <footer className="no-print build">
          Build {__BUILD_SHA__} ·{' '}
          {saveState === 'failed' ? 'Not saved' : saveState === 'saving' ? 'Saving…' : 'Saved here'}
        </footer>
      </main>

      <aside className={`app-palette no-print ${drawing ? 'shrunk' : ''}`}>
        <button className="palette-handle" onClick={() => chooseTool('select')}>
          Show objects
        </button>
        <Palette
          stampType={stampType}
          boardScale={() => board.current?.scale() ?? 48}
          onStamp={(type) => {
            if (type === stampType) return chooseTool('select');
            setSelectedId(undefined);
            setStampType(type);
            setTool('stamp');
          }}
          onDrag={(type, x, y) => setDropTarget(squaresUnder(type, x, y))}
          onDragEnd={() => setDropTarget(undefined)}
          onDrop={(type, x, y) => {
            const squares = squaresUnder(type, x, y);
            if (!squares) return;
            const id = crypto.randomUUID();
            edit((g) => addObject(g, type, squares, id));
            chooseTool('select');
            setSelectedId(id);
            land(id);
          }}
        />
      </aside>

      <nav className="app-tools no-print" aria-label="Tools">
        <p className="tool-help">{help}</p>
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
      </nav>

      {dialog === 'new' && (
        <NewBoard
          title="New board"
          note={
            canSave
              ? 'The board you’re working on stays in Boards.'
              : 'This replaces the board you’re working on. Undo brings it back.'
          }
          onClose={() => setDialog(undefined)}
          onCreate={(rows, columns) => {
            setDialog(undefined);
            if (canSave) {
              library
                .create(rows, columns)
                .then(startBoard, () =>
                  setProblem('This board isn’t saved yet, so a new one wasn’t started.'),
                );
            } else {
              edit(() => createPuzzle(rows, columns).grids[0]!);
              startBoard();
            }
          }}
        />
      )}
      {dialog === 'library' && (
        <Library
          openId={draft?.puzzle.id}
          actions={library}
          onNew={() => setDialog('new')}
          onOpened={() => {
            setDialog(undefined);
            setSelectedId(undefined);
          }}
          onClose={() => setDialog((now) => (now === 'library' ? undefined : now))}
        />
      )}
      {dialog === 'details' && draft && (
        <CaseDetails
          puzzle={draft.puzzle}
          onSave={editPuzzle}
          onClose={() => setDialog(undefined)}
        />
      )}
    </div>
  );
}
