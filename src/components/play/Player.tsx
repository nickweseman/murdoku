import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { AttemptState } from '../../lib/useAttempt.ts';
import { readPref, writePref } from '../../lib/prefs.ts';
import { SYMBOLS, type BoardState, type RuleTarget, type Symbol } from '../../model/attempt.ts';
import { parseSquare } from '../../model/geometry.ts';
import { typedInitial } from '../../model/initials.ts';
import { roomCodes } from '../../model/lists.ts';
import {
  clearBoard,
  columnTarget,
  fillSquares,
  marginTexts,
  markKey,
  markSquares,
  marksAt,
  namedInClue,
  openSquares,
  placedAt,
  placePerson,
  rowTarget,
  setMargin,
  shadedSquares,
  startAction,
  targetSquares,
  type MarkAction,
  type MarkTool,
} from '../../model/play.ts';
import type { Grid, Puzzle } from '../../model/puzzle.ts';
import { roomAt } from '../../model/rooms.ts';
import { targetName, toggleTarget } from '../../model/rules.ts';
import { annotate, boardAt, boardOfTry, jumpTo, play } from '../../model/session.ts';
import { GridTabs, gridTitle } from '../GridTabs.tsx';
import { Icon, type IconName } from '../Icon.tsx';
import { Sheet } from '../Sheet.tsx';
import { CluesTab } from './CluesTab.tsx';
import { roomsOf, type PlayContext, type PlayTab } from './context.ts';
import { HistoryTab, type Point } from './HistoryTab.tsx';
import { ListsTab } from './ListsTab.tsx';
import { NotesTab } from './NotesTab.tsx';
import { PlayBoard, SymbolShape, type Lit, type Owner } from './PlayBoard.tsx';
import { RulesTab } from './RulesTab.tsx';
import { Timer } from './Timer.tsx';

type Tool = MarkTool | 'place' | 'squares';

const TOOLS: { tool: Tool; icon: IconName; label: string; help: string }[] = [
  {
    tool: 'mark',
    icon: 'mark',
    label: 'Mark',
    help: 'Tap or drag to add the chosen person. Hold a square to place them.',
  },
  {
    tool: 'strike',
    icon: 'strike',
    label: 'Strike',
    help: 'Tap or drag over the chosen person’s initials to strike them out, or bring them back.',
  },
  { tool: 'x', icon: 'cross', label: 'X', help: 'Tap or drag to cross squares out.' },
  { tool: 'place', icon: 'place', label: 'Place', help: 'Tap where the chosen person is.' },
  { tool: 'erase', icon: 'erase', label: 'Erase', help: 'Tap or drag to clear squares.' },
  {
    tool: 'squares',
    icon: 'squares',
    label: 'Squares',
    help: 'Choose squares first, then tap people to add or remove them.',
  },
  {
    tool: 'symbol',
    icon: 'symbols',
    label: 'Symbols',
    help: 'Your own signs. They stand for whatever you like.',
  },
];
const TABS: { tab: PlayTab; label: string }[] = [
  { tab: 'clues', label: 'Clues' },
  { tab: 'lists', label: 'Lists' },
  { tab: 'notes', label: 'Notes' },
  { tab: 'rules', label: 'Rules' },
  { tab: 'history', label: 'History' },
];

const squaresText = (count: number) => (count === 1 ? '1 square' : `${count} squares`);
function describe(action: MarkAction, count: number, name: string): string {
  const where = squaresText(count);
  switch (action.tool) {
    case 'mark':
      return action.on ? `Marked ${name} in ${where}` : `Removed ${name} from ${where}`;
    case 'strike':
      return `${action.on ? 'Struck out' : 'Brought back'} ${name} in ${where}`;
    case 'x':
      return action.on ? `X on ${where}` : `Removed X from ${where}`;
    case 'symbol':
      return `${action.on ? 'Added' : 'Removed'} a ${action.symbol} in ${where}`;
    case 'erase':
      return action.ownerId ? `Erased ${name} from ${where}` : `Erased ${where}`;
  }
}

const NOTHING_LIT: Lit = { squares: new Set(), rooms: new Set(), objects: new Set() };
const NO_SQUARES = new Set<string>();
/** Phone panel heights, as a share of the screen. */
const LEVELS = [0.08, 0.3, 0.7] as const;

type Dialog =
  | { kind: 'room'; roomId: string }
  | { kind: 'margin'; gridId: string; side: 'rows' | 'columns'; line: number }
  | { kind: 'clear' | 'restart' };

/** Play mode: the player marks the board by hand. Nothing here adds a mark they didn't ask for. */
export function Player(props: {
  puzzle: Puzzle;
  state: AttemptState;
  /** False while a dialog is open. */
  shortcuts: boolean;
  onLabel: (stepId: string | null) => void;
}) {
  const { puzzle, state } = props;
  const attempt = state.attempt!;
  const [tool, setTool] = useState<Tool>('mark');
  const [symbol, setSymbol] = useState<Symbol>('triangle');
  const [eraseOwner, setEraseOwner] = useState(false);
  /** The next tap fills this around the square. */
  const [filling, setFilling] = useState<'room' | 'row' | 'column'>();
  const [chosenOwner, setOwnerId] = useState<string>();
  const [activeId, setActiveId] = useState(puzzle.grids[0]!.id);
  const [tab, setTab] = useState<PlayTab>('clues');
  const [noteFocus, setNoteFocus] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [targets, setTargets] = useState<RuleTarget[]>([]);
  const [shownRule, showRule] = useState<string>();
  /** Chosen squares, by grid. */
  const [chosen, setChosen] = useState(new Map<string, Set<string>>());
  const [cursor, setCursor] = useState<string>();
  const [preview, setPreview] = useState<Point>();
  const [compare, setCompare] = useState<string>();
  const [dialog, setDialog] = useState<Dialog>();
  const [message, setMessage] = useState<string>();
  const [celebrating, setCelebrating] = useState(false);
  const [level, setLevel] = useState(1);
  const [dragHeight, setDragHeight] = useState<number>();
  const [side, setSide] = useState(() => readPref('play side', 340));
  const [timer, setTimer] = useState(() => readPref('timer', false));
  const typed = useRef({ text: '', at: 0 });

  const owners = useMemo(() => {
    const all = new Map<string, Owner>();
    for (const person of puzzle.people) {
      const { id, initial, name, color } = person;
      all.set(id, { id, mark: initial || '?', name: name || 'No name', color, person });
    }
    for (const { id, symbol: mark, name, color } of attempt.board.lists.custom) {
      all.set(id, { id, mark, name: name || 'Unnamed row', color });
    }
    return all;
  }, [puzzle.people, attempt.board.lists.custom]);
  const codes = useMemo(() => roomCodes(puzzle, attempt.roomCodes), [puzzle, attempt.roomCodes]);

  const grid = puzzle.grids.find((g) => g.id === activeId) ?? puzzle.grids[0]!;
  const owner = chosenOwner ? owners.get(chosenOwner) : undefined;
  const ownerId = owner?.id;
  // A point can disappear when another attempt is opened.
  const looking =
    preview !== undefined &&
    (preview === null || attempt.history.steps.some((step) => step.id === preview));
  const board = useMemo(
    () => (looking ? boardAt(attempt, preview!) : attempt.board),
    [attempt, looking, preview],
  );
  const shaded = useMemo(() => shadedSquares(puzzle, board), [puzzle, board]);
  const compared = attempt.tries.find((t) => t.id === compare && t.id !== attempt.openTry);
  const other = useMemo(
    () => (compared ? boardOfTry(attempt, compared.id) : undefined),
    [attempt, compared],
  );
  const otherShaded = useMemo(() => other && shadedSquares(puzzle, other), [puzzle, other]);

  const rule = attempt.board.rules.find((r) => r.id === shownRule);
  const litTargets = picking ? targets : rule?.targets;
  const clue = owner?.person?.clue;
  const lit = useMemo((): Map<string, Lit> => {
    if (!litTargets) {
      if (!clue) return new Map();
      const named = namedInClue(puzzle, clue);
      const all = { ...NOTHING_LIT, rooms: new Set(named.rooms), objects: new Set(named.objects) };
      return new Map(puzzle.grids.map((g) => [g.id, all]));
    }
    const places = litTargets.flatMap((target) => targetSquares(puzzle, target));
    const rooms = new Set(litTargets.flatMap((t) => (t.kind === 'room' ? [t.roomId] : [])));
    return new Map(
      puzzle.grids.map((g) => [
        g.id,
        {
          rooms,
          objects: NO_SQUARES,
          squares: new Set(places.filter((p) => p.grid === g).flatMap((p) => p.squares)),
        },
      ]),
    );
  }, [litTargets, clue, puzzle]);
  const noted = useMemo(
    () =>
      new Set(
        Object.entries(attempt.notes.rooms).flatMap(([id, text]) => (text.trim() ? [id] : [])),
      ),
    [attempt.notes.rooms],
  );

  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(undefined), 4000);
    return () => clearTimeout(timeout);
  }, [message]);
  useEffect(() => {
    if (!celebrating) return;
    const timeout = setTimeout(() => setCelebrating(false), 2600);
    return () => clearTimeout(timeout);
  }, [celebrating]);

  // --- Changing the board -----------------------------------------------------------------------

  const step = (change: (board: BoardState) => BoardState, text: string) => {
    setPreview(undefined);
    state.change((a) => play(a, change(a.board), text));
  };

  const mark = (on: Grid, squares: string[], action: MarkAction) => {
    const { board: next, count } = markSquares(attempt.board, on, squares, action);
    const name = 'ownerId' in action ? (owners.get(action.ownerId ?? '')?.name ?? '') : '';
    if (count) step(() => next, describe(action, count, name));
  };

  const place = (on: Grid, square: string) => {
    if (!owner) return setMessage('Choose a person first.');
    if (!owner.person) return setMessage('Your own rows can be marked, but not placed.');
    const { board: next, result } = placePerson(attempt.board, on, owner.id, square);
    if (result === 'taken') {
      const there = owners.get(placedAt(attempt.board, on, square)!)?.name ?? 'Someone';
      return setMessage(`${there} is on that square.`);
    }
    if (result === 'blocked') return setMessage('Nobody can be on that square.');
    const { row, column } = parseSquare(square);
    step(
      () => next,
      result === 'removed'
        ? `Took ${owner.name} off the board`
        : `Placed ${owner.name} in row ${row + 1}, column ${column + 1}`,
    );
  };

  const fill = (on: Grid, square: string) => {
    const { row, column } = parseSquare(square);
    const roomId = roomAt(on, square)?.id;
    setFilling(undefined);
    if (!owner) return setMessage('Choose a person first.');
    if (filling === 'room' && !roomId) return setMessage('That square isn’t in a room.');
    const target: RuleTarget =
      filling === 'row'
        ? rowTarget(on, row)
        : filling === 'column'
          ? columnTarget(on, column)
          : { kind: 'room', roomId: roomId! };
    step(
      (now) => fillSquares(now, targetSquares(puzzle, target), owner.id).board,
      `Added ${owner.name} to every open square in ${targetName(puzzle, target)}`,
    );
  };

  const apply = (on: Grid, square: string, markTool: MarkTool) => {
    const action = startAction(attempt.board, on, square, markTool, {
      ownerId: markTool === 'erase' && !eraseOwner ? undefined : ownerId,
      symbol,
    });
    if (action) mark(on, [square], action);
    else if (!ownerId && (markTool === 'mark' || markTool === 'strike')) {
      setMessage('Choose a person first.');
    }
  };

  // --- Choosing ---------------------------------------------------------------------------------

  const openTab = (next: PlayTab) => {
    setTab(next);
    setLevel((now) => Math.max(1, now));
  };
  const startPicking = (on: boolean) => {
    setPicking(on);
    if (on) {
      showRule(undefined);
      openTab('rules');
    }
  };
  const pick = (target: RuleTarget) => {
    if (!picking) startPicking(true);
    setTargets((now) => toggleTarget(now, target));
  };
  const chooseTool = (next: Tool) => {
    setTool(next);
    setFilling(undefined);
    setMessage(undefined);
    if (next !== 'squares') setChosen(new Map());
  };
  const chosenCount = [...chosen.values()].reduce((sum, set) => sum + set.size, 0);

  /** Does the same thing to every chosen square, as one step. */
  const markChosen = (action: MarkAction, name = '') => {
    let next = attempt.board;
    let count = 0;
    for (const g of puzzle.grids) {
      const done = markSquares(next, g, chosen.get(g.id) ?? [], action);
      next = done.board;
      count += done.count;
    }
    if (count) step(() => next, describe(action, count, name));
  };

  const tapOwner = (id: string, shift = false) => {
    const tapped = owners.get(id)!;
    if (picking || shift) {
      if (tapped.person) pick({ kind: 'person', personId: id });
      else setMessage('Rules are about people and places.');
      return;
    }
    if (tool === 'squares' && chosenCount > 0) {
      const usable = puzzle.grids.flatMap((g) => {
        const open = openSquares(g);
        return [...(chosen.get(g.id) ?? [])]
          .filter((s) => open.has(s) && !placedAt(attempt.board, g, s))
          .map((s) => marksAt(attempt.board, g, s))
          .filter((marks) => !marks?.x);
      });
      const on = usable.some((marks) => marks?.owners[id] !== 'possible');
      markChosen({ tool: 'mark', ownerId: id, on, restore: true }, tapped.name);
      return;
    }
    setMessage(undefined);
    showRule(undefined);
    setOwnerId(id === ownerId ? undefined : id);
    if (tool === 'x' || tool === 'symbol' || (tool === 'place' && !tapped.person)) setTool('mark');
  };

  const openNote = (id: string) => {
    openTab('notes');
    setNoteFocus(id);
  };

  // --- Keyboard ---------------------------------------------------------------------------------

  const onKeyDown = (event: KeyboardEvent) => {
    if (!props.shortcuts || dialog || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.matches('input:not([type=checkbox]), textarea, select')) return;
    const { key } = event;
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (steps[key]) {
      event.preventDefault();
      // Otherwise Space and Enter would press the last button clicked.
      if (target.matches('button')) target.blur();
      const { row, column } = cursor ? parseSquare(cursor) : { row: 0, column: 0 };
      const [down, right] = cursor ? steps[key] : [0, 0];
      const clamp = (value: number, size: number) => Math.max(0, Math.min(size - 1, value));
      setCursor(`${clamp(row + down, grid.rows)},${clamp(column + right, grid.columns)}`);
      return;
    }
    if (key === 'Escape') {
      if (looking) setPreview(undefined);
      else if (chosenCount) setChosen(new Map());
      else if (cursor) setCursor(undefined);
      else setOwnerId(undefined);
      return;
    }
    if (key === ' ' || key === 'Enter' || key === 'Delete' || key === 'Backspace') {
      if (!cursor || target.matches('button, input, summary') || looking) return;
      event.preventDefault();
      if (key === 'Enter' || (key === ' ' && tool === 'place')) return place(grid, cursor);
      if (key !== ' ') return mark(grid, [cursor], { tool: 'erase' });
      if (tool === 'squares') return choose(grid, [cursor], !chosen.get(grid.id)?.has(cursor));
      return apply(grid, cursor, tool as MarkTool);
    }
    if (!/^[\p{L}\p{N}]$/u.test(key)) return;
    const now = Date.now();
    const before = now - typed.current.at < 900 ? typed.current.text : '';
    const found = typedInitial([...owners.values()], before, key, event.shiftKey);
    typed.current = { text: found.text, at: now };
    if (found.x) chooseTool('x');
    else if (found.id && found.id !== ownerId) tapOwner(found.id);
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

  const choose = (on: Grid, squares: string[], add: boolean) => {
    const open = openSquares(on);
    const next = new Set(chosen.get(on.id));
    for (const square of squares) {
      if (add && open.has(square)) next.add(square);
      if (!add) next.delete(square);
    }
    setChosen(new Map(chosen).set(on.id, next));
  };

  // --- Panel size -------------------------------------------------------------------------------

  const grab = useRef<{ y: number; height: number; moved: boolean }>(undefined);
  const onGrab = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const { height } = event.currentTarget.parentElement!.getBoundingClientRect();
    grab.current = { y: event.clientY, height, moved: false };
  };
  const onPull = (event: PointerEvent) => {
    const from = grab.current;
    if (!from) return;
    const dy = from.y - event.clientY;
    if (Math.abs(dy) > 6) from.moved = true;
    if (from.moved) setDragHeight(from.height + dy);
  };
  const onLetGo = () => {
    const from = grab.current;
    grab.current = undefined;
    setDragHeight(undefined);
    if (!from) return;
    if (!from.moved || dragHeight === undefined) return setLevel(level === 0 ? 1 : 0);
    const share = dragHeight / window.innerHeight;
    const distance = LEVELS.map((value) => Math.abs(value - share));
    setLevel(distance.indexOf(Math.min(...distance)));
  };
  const onDivide = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setSide(Math.max(260, Math.min(window.innerWidth * 0.5, event.clientX)));
  };

  // --- Drawing ----------------------------------------------------------------------------------

  const context: PlayContext = {
    puzzle,
    attempt,
    owners,
    ownerId,
    codes,
    step,
    change: state.change,
    tapOwner,
    picking,
    setPicking: startPicking,
    targets,
    setTargets,
    shownRule,
    showRule,
    openNote,
  };
  const boards = (shown: BoardState, tint: Map<string, Set<string>>, still: boolean) =>
    puzzle.grids.map((g, i) => (
      <section
        key={g.id}
        className="board-slot"
        data-active={g.id === grid.id}
        aria-label={gridTitle(g, i)}
      >
        <PlayBoard
          grid={g}
          board={shown}
          owners={owners}
          ownerId={ownerId}
          tool={picking || filling || tool === 'place' ? 'tap' : tool}
          namesOpen={picking || (!ownerId && (tool === 'mark' || tool === 'strike'))}
          ghost={picking ? undefined : tool}
          symbol={symbol}
          eraseOwner={eraseOwner}
          shaded={tint.get(g.id) ?? NO_SQUARES}
          lit={lit.get(g.id) ?? NOTHING_LIT}
          chosen={(still ? undefined : chosen.get(g.id)) ?? NO_SQUARES}
          cursor={!still && g.id === grid.id ? cursor : undefined}
          noted={noted}
          still={still}
          onPress={() => {
            setActiveId(g.id);
            setCursor(undefined);
            setMessage(undefined);
          }}
          onMark={(squares, action) => mark(g, squares, action)}
          onChoose={(squares, on) => choose(g, squares, on)}
          onTap={(square, shift) => {
            if (picking || shift) {
              return pick({ kind: 'square', gridId: g.id, square: markKey(g, square) });
            }
            if (filling) return fill(g, square);
            if (tool === 'place') return place(g, square);
            const there = placedAt(attempt.board, g, square);
            if (there && owners.has(there)) {
              setOwnerId(there);
              return openNote(there);
            }
            if (!ownerId) setMessage('Choose a person first.');
          }}
          onHold={(square) => place(g, square)}
          onBlocked={(name) => setMessage(`${name}: nobody can be here.`)}
          onRoom={(roomId, shift) => {
            if (picking || shift) pick({ kind: 'room', roomId });
            else setDialog({ kind: 'room', roomId });
          }}
          onMargin={(edge, line, shift) => {
            if (picking || shift) {
              return pick(edge === 'rows' ? rowTarget(g, line) : columnTarget(g, line));
            }
            setDialog({ kind: 'margin', gridId: g.id, side: edge, line });
          }}
        />
      </section>
    ));

  const chip = (label: string, pressed: boolean, onClick: () => void) => (
    <button className="chip" aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
  const openTryName = attempt.tries.find((t) => t.id === attempt.openTry)?.name;
  const previewStep = attempt.history.steps.find((s) => s.id === preview);
  const help =
    message ??
    (picking
      ? 'Choosing for a rule: tap people, rooms, rows, columns or squares.'
      : filling
        ? `Tap any square of the ${filling} to fill.`
        : TOOLS.find((t) => t.tool === tool)!.help);

  return (
    <>
      <main className="app-board play-area">
        <div className="owner-strip" role="group" aria-label="People">
          {[...owners.values()].map(({ id, mark: text, name, color }) => (
            <button
              key={id}
              className="owner"
              style={{ '--owner': color } as React.CSSProperties}
              aria-label={name}
              title={name}
              aria-pressed={id === ownerId}
              data-picked={targets.some((t) => t.kind === 'person' && t.personId === id)}
              data-struck={attempt.struckPeople.includes(id)}
              data-placed={attempt.board.placements[id] !== undefined}
              onClick={(event) => tapOwner(id, event.shiftKey)}
            >
              {text}
            </button>
          ))}
        </div>
        <GridTabs grids={puzzle.grids} activeId={grid.id} onChoose={setActiveId} />
        {looking ? (
          <div className="board-note">
            <span className="min-w-0 flex-1 truncate">
              Looking at: {previewStep ? previewStep.text || 'A change' : 'The start'}
            </span>
            <button
              className="button primary px-3"
              onClick={() => {
                state.change((a) => jumpTo(a, preview));
                setPreview(undefined);
              }}
            >
              Go back here
            </button>
            <button className="button px-3" onClick={() => setPreview(undefined)}>
              Close
            </button>
          </div>
        ) : (
          openTryName && !compared && <p className="try-name">{openTryName}</p>
        )}
        <div className="boards">
          {compared && other ? (
            <>
              <div className="try-side">
                <p className="try-name">{openTryName ?? 'This board'}</p>
                <div className="boards">{boards(board, shaded, looking)}</div>
              </div>
              <div className="try-side wide-only">
                <p className="try-name">{compared.name} (to look at)</p>
                <div className="boards">{boards(other, otherShaded!, true)}</div>
              </div>
            </>
          ) : (
            boards(board, shaded, looking)
          )}
        </div>
        {timer && (
          <Timer
            key={attempt.id}
            seconds={attempt.elapsedSeconds}
            stopped={attempt.status === 'finished'}
            onTime={(seconds) =>
              state.change((a) =>
                // Another device may have added time.
                annotate(a, { elapsedSeconds: Math.max(a.elapsedSeconds, seconds) }),
              )
            }
          />
        )}
        {celebrating && (
          <div className="celebration" role="status">
            <p>Case closed</p>
          </div>
        )}
      </main>

      <aside
        className="play-panel no-print"
        style={
          {
            '--panel': dragHeight === undefined ? `${LEVELS[level]! * 100}dvh` : `${dragHeight}px`,
            '--side': `${side}px`,
          } as React.CSSProperties
        }
      >
        <button
          className="panel-grip"
          aria-label={level === 0 ? 'Pull the panel up' : 'Put the panel down'}
          onPointerDown={onGrab}
          onPointerMove={onPull}
          onPointerUp={onLetGo}
          onPointerCancel={onLetGo}
          onClick={(event) => {
            // A keyboard press has no pointer before it.
            if (event.detail === 0) setLevel(level === 0 ? 1 : 0);
          }}
        >
          <span />
        </button>
        <div className="play-tabs" role="tablist" aria-label="Beside the board">
          {TABS.map(({ tab: id, label }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                openTab(id);
                setNoteFocus(undefined);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="panel-body" role="tabpanel" key={`${attempt.id} ${tab}`}>
          {tab === 'clues' && <CluesTab context={context} />}
          {tab === 'lists' && <ListsTab context={context} />}
          {tab === 'notes' && <NotesTab context={context} focus={noteFocus} />}
          {tab === 'rules' && <RulesTab context={context} />}
          {tab === 'history' && (
            <HistoryTab
              context={context}
              preview={looking ? preview : undefined}
              onPreview={setPreview}
              onLabel={props.onLabel}
              compare={compared?.id}
              onCompare={setCompare}
              earlier={state.earlier}
              onReopen={(id) => {
                setPreview(undefined);
                setCompare(undefined);
                state.reopen(id);
              }}
              onStartOver={() => setDialog({ kind: 'restart' })}
              onFinish={() => {
                state.change((a) => annotate(a, { status: 'finished' }));
                setCelebrating(true);
              }}
              timer={timer}
              onTimer={(on) => {
                setTimer(on);
                writePref('timer', on);
              }}
            />
          )}
        </div>
        <div
          className="panel-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Width of the panel"
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={onDivide}
          onPointerUp={() => writePref('play side', Math.round(side))}
        />
      </aside>

      <nav className="app-tools no-print" aria-label="Tools">
        <p className="tool-help" role="status" data-quiet={!message && !picking && !filling}>
          {help}
        </p>
        <div className="tool-options">
          {tool === 'mark' && owner && (
            <div className="chips" role="group" aria-label="Fill">
              {(['room', 'row', 'column'] as const).map((area) => (
                <button
                  key={area}
                  className="chip"
                  aria-pressed={filling === area}
                  onClick={() => setFilling(filling === area ? undefined : area)}
                >
                  Fill {area}
                </button>
              ))}
            </div>
          )}
          {tool === 'erase' && (
            <div className="chips">
              {chip('Everything', !eraseOwner, () => setEraseOwner(false))}
              {chip(owner ? `Only ${owner.mark}` : 'Only one person', eraseOwner, () =>
                setEraseOwner(true),
              )}
              <button className="chip" onClick={() => setDialog({ kind: 'clear' })}>
                Clear the board…
              </button>
            </div>
          )}
          {tool === 'symbol' && (
            <div className="chips" role="group" aria-label="Symbol">
              {SYMBOLS.map((item) => (
                <button
                  key={item}
                  className="chip"
                  aria-label={item}
                  aria-pressed={symbol === item}
                  onClick={() => setSymbol(item)}
                >
                  <svg viewBox="-1.3 -1.3 2.600 2.600" width="20" height="20" aria-hidden="true">
                    <SymbolShape symbol={item} />
                  </svg>
                </button>
              ))}
            </div>
          )}
          {tool === 'squares' && chosenCount > 0 && (
            <div className="chips">
              <button className="chip" onClick={() => markChosen({ tool: 'x', on: true })}>
                X them
              </button>
              <button className="chip" onClick={() => markChosen({ tool: 'erase' })}>
                Erase them
              </button>
              <button className="chip" onClick={() => setChosen(new Map())}>
                Choose none
              </button>
            </div>
          )}
        </div>
        <div className="tool-row">
          {TOOLS.map(({ tool: id, icon, label }) => (
            <button
              key={id}
              className="tool"
              aria-pressed={tool === id && !picking}
              onClick={() => {
                if (picking) {
                  setPicking(false);
                  setTargets([]);
                }
                chooseTool(id);
              }}
            >
              <Icon name={icon} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {dialog?.kind === 'room' && (
        <RoomSheet
          context={context}
          roomId={dialog.roomId}
          onClose={() => setDialog(undefined)}
          owner={owner}
        />
      )}
      {dialog?.kind === 'margin' && (
        <MarginSheet
          context={context}
          grid={puzzle.grids.find((g) => g.id === dialog.gridId)!}
          side={dialog.side}
          line={dialog.line}
          owner={owner}
          onClose={() => setDialog(undefined)}
        />
      )}
      {(dialog?.kind === 'clear' || dialog?.kind === 'restart') && (
        <Sheet
          title={dialog.kind === 'clear' ? 'Clear the board?' : 'Start over?'}
          onClose={() => setDialog(undefined)}
        >
          <p>
            {dialog.kind === 'clear'
              ? 'This removes every mark and person. Rules, lists and notes stay. Undo brings it back.'
              : 'You get a blank attempt, with blank notes. This one is kept under Earlier attempts.'}
          </p>
          <div className="flex justify-end gap-2">
            <button className="button px-4" onClick={() => setDialog(undefined)}>
              Cancel
            </button>
            <button
              className="button danger px-4"
              onClick={() => {
                if (dialog.kind === 'clear') step(clearBoard, 'Cleared the board');
                else {
                  setPreview(undefined);
                  setCompare(undefined);
                  state.startOver();
                }
                setDialog(undefined);
              }}
            >
              {dialog.kind === 'clear' ? 'Clear' : 'Start over'}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** What a tap on a room's name offers. */
function RoomSheet(props: {
  context: PlayContext;
  roomId: string;
  owner?: Owner;
  onClose: () => void;
}) {
  const { context, roomId, owner, onClose } = props;
  const room = roomsOf(context.puzzle).find((r) => r.id === roomId);
  const name = room?.name || 'Unnamed room';
  const target: RuleTarget = { kind: 'room', roomId };
  return (
    <Sheet title={name} onClose={onClose}>
      <FillButton context={context} target={target} owner={owner} onDone={onClose} />
      <button
        className="button px-3"
        onClick={() => {
          onClose();
          context.openNote(roomId);
        }}
      >
        Open its note
      </button>
      <button
        className="button px-3"
        onClick={() => {
          onClose();
          context.setPicking(true);
          context.setTargets([target]);
        }}
      >
        Write a rule about it
      </button>
    </Sheet>
  );
}

function MarginSheet(props: {
  context: PlayContext;
  grid: Grid;
  side: 'rows' | 'columns';
  line: number;
  owner?: Owner;
  onClose: () => void;
}) {
  const { context, grid, side, line, owner, onClose } = props;
  const target = side === 'rows' ? rowTarget(grid, line) : columnTarget(grid, line);
  const name = targetName(context.puzzle, target);
  const [text, setText] = useState(marginTexts(context.attempt.board, grid)[side][line]!);
  return (
    <Sheet title={name.charAt(0).toUpperCase() + name.slice(1)} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const label = text.trim();
          context.step(
            (board) => setMargin(board, grid, side, line, label),
            label ? `Wrote “${label}” beside ${name}` : `Removed the label beside ${name}`,
          );
          onClose();
        }}
      >
        <label className="flex flex-col gap-1">
          <span>Label at the edge, such as an initial</span>
          <input
            className="field"
            autoFocus
            autoComplete="off"
            maxLength={40}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <button className="button primary px-3">Save label</button>
      </form>
      <FillButton context={context} target={target} owner={owner} onDone={onClose} />
    </Sheet>
  );
}

function FillButton(props: {
  context: PlayContext;
  target: RuleTarget;
  owner?: Owner;
  onDone: () => void;
}) {
  const { context, target, owner } = props;
  const name = targetName(context.puzzle, target);
  if (!owner) {
    return (
      <p className="text-sm text-(--text-muted)">
        Choose a person first to add them to every open square here.
      </p>
    );
  }
  return (
    <button
      className="button px-3"
      onClick={() => {
        context.step(
          (board) => fillSquares(board, targetSquares(context.puzzle, target), owner.id).board,
          `Added ${owner.name} to every open square in ${name}`,
        );
        props.onDone();
      }}
    >
      Add {owner.name} to every open square
    </button>
  );
}
