import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Assets } from '../../model/assets.ts';
import type { AttemptState } from '../../lib/useAttempt.ts';
import { readPref, writePref } from '../../lib/prefs.ts';
import {
  SYMBOLS,
  type BoardState,
  type MarkStyle,
  type RuleTarget,
  type SquareMarks,
  type Symbol,
} from '../../model/attempt.ts';
import { parseSquare } from '../../model/geometry.ts';
import { neighborGrid, roomTitle } from '../../model/grids.ts';
import { typedInitial } from '../../model/initials.ts';
import { roomCodes } from '../../model/lists.ts';
import {
  changePresent,
  clearBoard,
  columnTarget,
  crossLines,
  fillSquares,
  marginTexts,
  markAtPoint,
  markKey,
  markSquares,
  marksAt,
  namedInClue,
  openSquares,
  placedAt,
  placePerson,
  rowTarget,
  setMargin,
  setMarkColor,
  setMarkStyle,
  shadedSquares,
  startAction,
  targetSquares,
  withoutAbsent,
  type MarkAction,
  type MarkTool,
} from '../../model/play.ts';
import { PERSON_COLORS } from '../../model/people.ts';
import type { Grid, Person, Puzzle } from '../../model/puzzle.ts';
import { pointedPeople, termById, termSquares } from '../../model/clueWords.ts';
import { celebrate, snap } from '../../lib/feedback.ts';
import { changeSettings, settings, useSettings } from '../../lib/settings.ts';
import { markOpened, wasOpened } from '../../lib/envelopes.ts';
import { canAnimate } from '../../lib/theme.ts';
import { useHold } from '../../lib/useHold.ts';
import { ClueText, type PointedWord } from './ClueText.tsx';
import { boardSquares, roomAt } from '../../model/rooms.ts';
import { targetName, toggleTarget } from '../../model/rules.ts';
import { annotate, boardAt, boardOfTry, jumpTo, play } from '../../model/session.ts';
import { ColorField } from '../ColorField.tsx';
import { GridSlot, GridTabs, useGridView } from '../GridTabs.tsx';
import { Icon, type IconName } from '../Icon.tsx';
import { Sheet, sheetOpen } from '../Sheet.tsx';
import { CluesTab } from './CluesTab.tsx';
import { NO_DRAFT, roomsOf, type PlayContext, type PlayTab } from './context.ts';
import { HistoryTab } from './HistoryTab.tsx';
import { ListsTab } from './ListsTab.tsx';
import { NotesTab } from './NotesTab.tsx';
import { PlayBoard, SymbolShape, type Lit, type Owner, ownersOf } from './PlayBoard.tsx';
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

const NOTHING_LIT: Lit = {
  squares: new Set(),
  rooms: new Set(),
  objects: new Set(),
  isWhole: false,
};
const NO_SQUARES = new Set<string>();
/** Phone panel heights, as a share of the screen. */
const LEVELS = [0.08, 0.3, 0.7] as const;

/** As long as the opening animations in index.css. */
const OPENING_MS = 1800;

/** How long to hold the eraser to be asked about clearing the board. */
const HOLD_ERASER_MS = 600;

type Dialog =
  | { kind: 'room'; roomId: string }
  | { kind: 'margin'; gridId: string; side: 'rows' | 'columns'; line: number }
  | { kind: 'markColor'; gridId: string; square: string; ownerId: string }
  | { kind: 'cross'; personId: string }
  | { kind: 'clear' | 'restart' };

/** Everybody a mark can belong to: the people, and the custom rows of the board that is shown. */
function useOwners(people: Person[], custom: BoardState['lists']['custom']): Map<string, Owner> {
  return useMemo(() => ownersOf(people, custom), [people, custom]);
}

/** Calls back once the finger or button is up, or that release could press a button in a new box. */
function afterRelease(work: () => void) {
  const stop = new AbortController();
  const go = () => {
    stop.abort();
    setTimeout(work, 50);
  };
  window.addEventListener('pointerup', go, { signal: stop.signal });
  window.addEventListener('pointercancel', go, { signal: stop.signal });
}

/** Play mode: the player marks the board by hand. Nothing here adds a mark they didn't ask for. */
export function Player(props: {
  puzzle: Puzzle;
  /** Custom objects decide which squares are open, and can finish loading after the board. */
  assets: Assets;
  state: AttemptState;
  /** False while a dialog is open. */
  shortcuts: boolean;
  onLabel: (stepId: string | null) => void;
}) {
  const { puzzle, assets, state } = props;
  const attempt = state.attempt!;
  const [chosenTool, setTool] = useState<Tool>(() =>
    settings().style === 'squares' ? 'squares' : 'mark',
  );
  // The symbols can be switched off while they are chosen.
  const tool = chosenTool === 'symbol' && !settings().symbols ? 'mark' : chosenTool;
  const [symbol, setSymbol] = useState<Symbol>('triangle');
  const [eraseOwner, setEraseOwner] = useState(false);
  /** The next tap fills this around the square. */
  const [filling, setFilling] = useState<'room' | 'row' | 'column'>();
  const [chosenOwner, setOwnerId] = useState<string>();
  const [activeId, setActiveId] = useState(puzzle.grids[0]!.id);
  const [gridView, setGridView] = useGridView();
  const [tab, setTab] = useState<PlayTab>('clues');
  const [clueGroup, setClueGroup] = useState<string>();
  const [noteFocus, setNoteFocus] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [targets, setTargets] = useState<RuleTarget[]>([]);
  const [ruleDraft, setRuleDraft] = useState(NO_DRAFT);
  const [shownRule, showRule] = useState<string>();
  /** Chosen squares, by grid. */
  const [chosen, setChosen] = useState(new Map<string, Set<string>>());
  const [cursorAt, setCursor] = useState<string>();
  /** The point being looked at, and where the board was when it was opened. */
  const [previewed, setPreviewed] = useState<{ point: string | null; from: string | null }>();
  const [compare, setCompare] = useState<string>();
  const [dialog, setDialog] = useState<Dialog>();
  const [message, setMessage] = useState<string>();
  const [celebrating, setCelebrating] = useState(false);
  const [level, setLevel] = useState(1);
  const [dragHeight, setDragHeight] = useState<number>();
  const [side, setSide] = useState(() => readPref('play side', 340));
  const look = useSettings();
  const { timer } = look;
  /** Only a case that was never played puts itself together. */
  const [opening, setOpening] = useState(() => {
    const { opening: kind } = settings();
    const isNew = attempt.history.steps.length === 0 && !wasOpened('opened', puzzle.id);
    return isNew && kind !== 'none' && canAnimate() ? kind : undefined;
  });
  useEffect(() => {
    markOpened('opened', puzzle.id);
    const timeout = setTimeout(() => setOpening(undefined), OPENING_MS);
    return () => clearTimeout(timeout);
  }, [puzzle.id]);
  const [pointed, setPointed] = useState<PointedWord>();
  const [enlarged, setEnlarged] = useState<string>();
  const typed = useRef({ text: '', at: 0 });

  const owners = useOwners(puzzle.people, attempt.board.lists.custom);
  const codes = useMemo(() => roomCodes(puzzle, attempt.roomCodes), [puzzle, attempt.roomCodes]);

  const grid = puzzle.grids.find((g) => g.id === activeId) ?? puzzle.grids[0]!;
  // The other grid can be smaller than the one the cursor was on.
  const cursor = useMemo(() => {
    if (!cursorAt) return undefined;
    const { row, column } = parseSquare(cursorAt);
    return `${Math.min(row, grid.rows - 1)},${Math.min(column, grid.columns - 1)}`;
  }, [cursorAt, grid.rows, grid.columns]);
  const owner = chosenOwner ? owners.get(chosenOwner) : undefined;
  const ownerId = owner?.id;
  // Undo, redo or a jump leaves the point that was being looked at.
  if (previewed && previewed.from !== attempt.history.current) setPreviewed(undefined);
  const preview = previewed?.point;
  const setPreview = (point: string | null | undefined) =>
    setPreviewed(point === undefined ? undefined : { point, from: attempt.history.current });
  // A point can disappear when another attempt is opened.
  const looking =
    preview !== undefined &&
    (preview === null || attempt.history.steps.some((step) => step.id === preview));
  /** The board now, without people who were deleted from the case. */
  const live = useMemo(() => withoutAbsent(puzzle, attempt.board), [puzzle, attempt.board]);
  const board = useMemo(
    () => (looking ? withoutAbsent(puzzle, boardAt(attempt, preview!)) : live),
    [puzzle, attempt, live, looking, preview],
  );
  const shownOwners = useOwners(puzzle.people, board.lists.custom);
  const shade = (on: BoardState) => {
    if (!look.shade) return new Map<string, Set<string>>();
    const all = shadedSquares(puzzle, on);
    if (look.shadeObjects) return all;
    for (const g of puzzle.grids) {
      const open = openSquares(g);
      all.set(g.id, new Set([...all.get(g.id)!].filter((square) => open.has(square))));
    }
    return all;
  };
  const shaded = useMemo(() => shade(board), [puzzle, board, assets, look]);
  const compared = attempt.tries.find((t) => t.id === compare && t.id !== attempt.openTry);
  const other = useMemo(
    () => (compared ? withoutAbsent(puzzle, boardOfTry(attempt, compared.id)) : undefined),
    [puzzle, attempt, compared],
  );
  const otherOwners = useOwners(puzzle.people, (other ?? board).lists.custom);
  const otherShaded = useMemo(() => other && shade(other), [puzzle, other, assets, look]);

  const rule = attempt.board.rules.find((r) => r.id === shownRule);
  const litTargets = picking ? targets : rule?.targets;
  const clue = owner?.person?.clue;
  /** The room whose box is open. */
  const openRoom = dialog?.kind === 'room' ? dialog.roomId : undefined;
  const lit = useMemo((): Map<string, Lit> => {
    if (openRoom) {
      const room = { ...NOTHING_LIT, rooms: new Set([openRoom]) };
      return new Map(puzzle.grids.map((g) => [g.id, room]));
    }
    if (!litTargets || pointed) {
      const word = pointed?.segment;
      const named = word ?? (clue ? namedInClue(puzzle, clue) : undefined);
      if (!named) return new Map();
      const marks = look.lightTerms && word?.term ? termSquares(puzzle, word.term) : undefined;
      return new Map(
        puzzle.grids.map((g) => {
          const squares = new Set(marks?.get(g.id));
          const line = look.lightLines ? word?.line : undefined;
          for (const square of line ? boardSquares(g) : []) {
            if (parseSquare(square)[line!.kind] === line!.number - 1) squares.add(square);
          }
          return [
            g.id,
            {
              squares,
              rooms: new Set(look.lightRooms ? named.rooms : []),
              objects: new Set(look.lightObjects ? named.objects : []),
              isWhole: look.lightRooms && named.grids.includes(g.id),
            },
          ];
        }),
      );
    }
    const places = litTargets.flatMap((target) => targetSquares(puzzle, target));
    const rooms = new Set(litTargets.flatMap((t) => (t.kind === 'room' ? [t.roomId] : [])));
    return new Map(
      puzzle.grids.map((g) => [
        g.id,
        {
          rooms,
          objects: NO_SQUARES,
          isWhole: false,
          squares: new Set(places.filter((p) => p.grid === g).flatMap((p) => p.squares)),
        },
      ]),
    );
  }, [openRoom, litTargets, clue, puzzle, assets, pointed, look]);
  const litGrids = useMemo(
    () => new Set([...lit].flatMap(([id, { isWhole }]) => (isWhole ? [id] : []))),
    [lit],
  );
  /** People a clue names, or the word in it that is pointed at. */
  const namedPeople = useMemo(() => {
    if (!look.lightPeople) return [];
    if (pointed) return pointedPeople(puzzle.people, pointed.segment);
    // A rule lights up its own people, as it does its places.
    return clue && !litTargets ? namedInClue(puzzle, clue).people : [];
  }, [puzzle, clue, pointed, look, litTargets]);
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

  const forAttempt = { id: attempt.id, replaced: state.replaced };
  const step = (change: (board: BoardState) => BoardState, text: string) => {
    setPreview(undefined);
    state.change((a) => play(a, changePresent(puzzle, a.board, change), text), forAttempt);
  };
  /** Also takes off the people who were deleted from the case. */
  const clear = () => {
    setPreview(undefined);
    state.change((a) => play(a, clearBoard(a.board), 'Cleared the board'), forAttempt);
  };

  const mark = (on: Grid, squares: string[], action: MarkAction) => {
    const { board: next, count } = markSquares(live, on, squares, action);
    const name = 'ownerId' in action ? (owners.get(action.ownerId ?? '')?.name ?? '') : '';
    if (count) step(() => next, describe(action, count, name));
  };

  /** `held` while the square is still being pressed. */
  const place = (on: Grid, square: string, held = false) => {
    if (!owner) return setMessage('Choose a person first.');
    if (!owner.person) return setMessage('Your own rows can be marked, but not placed.');
    const { board: next, result } = placePerson(live, on, owner.id, square);
    if (result === 'taken') {
      const there = owners.get(placedAt(live, on, square)!)?.name ?? 'Someone';
      return setMessage(`${there} is on that square.`);
    }
    if (result === 'blocked') return setMessage('Nobody can be on that square.');
    if (result === 'removed') return step(() => next, `Took ${owner.name} off the board`);
    const at: RuleTarget = { kind: 'square', gridId: on.id, square: markKey(on, square) };
    const text = `Placed ${owner.name} in ${targetName(puzzle, at)}`;
    const crossed = crossLines(next, puzzle, owner.id);
    // Together with the X marks it is one step, so one undo takes all of it back.
    if (look.crossLines === 'on' && crossed.count) {
      step(() => crossed.board, `${text}, with X on ${squaresText(crossed.count)}`);
    } else step(() => next, text);
    if (look.crossLines === 'ask' && crossed.count) {
      const ask = () => setDialog({ kind: 'cross', personId: owner.id });
      if (held) afterRelease(ask);
      else ask();
    }
    snap();
    // They're done, so the next tap shouldn't mark them somewhere else.
    setOwnerId(undefined);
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

  const visibleMarks = (marks: SquareMarks | undefined) =>
    !marks || marks.x
      ? []
      : [...owners.values()].filter(
          ({ id }) =>
            marks.owners[id] && (look.struckAs === 'struck' || marks.owners[id] === 'possible'),
        );

  const openMarkColor = (on: Grid, square: string, point?: { x: number; y: number }) => {
    if (placedAt(live, on, square) || !openSquares(on).has(square)) return false;
    const marks = marksAt(live, on, square);
    const shown = visibleMarks(marks);
    if (shown.length === 0) return false;
    const hit =
      (point &&
        markAtPoint(
          shown.map((o) => o.id),
          marks!.symbols.length > 0,
          point,
        )) ??
      shown[0]!.id;
    setDialog({ kind: 'markColor', gridId: on.id, square, ownerId: hit });
    return true;
  };

  const apply = (on: Grid, square: string, markTool: MarkTool) => {
    const action = startAction(live, on, square, markTool, {
      ownerId: markTool === 'erase' && !eraseOwner ? undefined : ownerId,
      onlyOwner: eraseOwner,
      symbol,
    });
    if (action) mark(on, [square], action);
    else if (
      !ownerId &&
      (markTool === 'mark' || markTool === 'strike') &&
      openMarkColor(on, square)
    ) {
      return;
    } else if (!ownerId && markTool !== 'x' && markTool !== 'symbol') {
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
      setFilling(undefined);
      showRule(undefined);
      openTab('rules');
    }
  };
  const stopPicking = () => {
    setPicking(false);
    setTargets([]);
    setRuleDraft(NO_DRAFT);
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
    // The chosen squares and the marks on them are out of sight then.
    if (looking) return setMessage('This is an earlier step. Close it to mark your squares.');
    let next = live;
    let count = 0;
    for (const g of puzzle.grids) {
      const done = markSquares(next, g, chosen.get(g.id) ?? [], action);
      next = done.board;
      count += done.count;
    }
    if (count) step(() => next, describe(action, count, name));
  };

  /** These tools don't use the chosen person, so choosing one goes back to marking. */
  const goesBack = (tapped: Owner) =>
    tool === 'x' || tool === 'symbol' || (tool === 'place' && !tapped.person);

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
          .filter((s) => open.has(s) && !placedAt(live, g, s))
          .map((s) => marksAt(live, g, s))
          .filter((marks) => !marks?.x);
      });
      const on = usable.some((marks) => marks?.owners[id] !== 'possible');
      markChosen({ tool: 'mark', ownerId: id, on, restore: true }, tapped.name);
      return;
    }
    setMessage(undefined);
    showRule(undefined);
    setOwnerId(id === ownerId && !goesBack(tapped) ? undefined : id);
    if (goesBack(tapped)) setTool('mark');
  };

  const openNote = (id: string) => {
    openTab('notes');
    setNoteFocus(id);
  };

  // --- Keyboard ---------------------------------------------------------------------------------

  const onKeyDown = (event: KeyboardEvent) => {
    if (!props.shortcuts || dialog || sheetOpen() || event.ctrlKey || event.metaKey || event.altKey)
      return;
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
    if ((key === '[' || key === ']') && puzzle.grids.length > 1) {
      event.preventDefault();
      return setActiveId(neighborGrid(puzzle.grids, grid.id, key === '[' ? -1 : 1).id);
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
      if (picking || filling) {
        if (key !== ' ' && key !== 'Enter') return;
        if (!picking) return fill(grid, cursor);
        return pick({ kind: 'square', gridId: grid.id, square: markKey(grid, cursor) });
      }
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
    else if (found.id) {
      // Typing an initial chooses that person. It never lets go of them.
      const again = found.id === ownerId && !goesBack(owner!);
      if (!again || picking || (tool === 'squares' && chosenCount > 0)) tapOwner(found.id);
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

  const choose = (on: Grid, squares: string[], add: boolean) => {
    // Also the ones with objects, which can take an X.
    const there = new Set(boardSquares(on));
    const next = new Set(chosen.get(on.id));
    for (const square of squares) {
      if (add && there.has(square)) next.add(square);
      if (!add) next.delete(square);
    }
    setChosen(new Map(chosen).set(on.id, next));
  };

  const erasing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopErasing = () => clearTimeout(erasing.current);
  useEffect(() => stopErasing, []);
  /** Holding the eraser asks about clearing everything. */
  const holdEraser = {
    onPointerDown: () => {
      stopErasing();
      erasing.current = setTimeout(() => {
        stopPicking();
        chooseTool('erase');
        setDialog({ kind: 'clear' });
      }, HOLD_ERASER_MS);
    },
    onPointerUp: stopErasing,
    onPointerLeave: stopErasing,
    onPointerCancel: stopErasing,
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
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
    assets,
    attempt,
    owners,
    ownerId,
    codes,
    step,
    change: (work) => state.change(work, forAttempt),
    tapOwner,
    picking,
    setPicking: startPicking,
    targets,
    setTargets,
    litTargets: litTargets ?? [],
    ruleDraft,
    setRuleDraft,
    stopPicking,
    shownRule,
    showRule,
    openNote,
    setComplete: (on) => {
      state.change((a) => annotate(a, { status: on ? 'finished' : 'in-progress' }));
      if (!on) return;
      setCelebrating(true);
      celebrate();
    },
    toggleStruck: (id) =>
      state.change((a) => {
        const struck = a.struckPeople.includes(id);
        const others = a.struckPeople.filter((other) => other !== id);
        return annotate(a, { struckPeople: struck ? others : [...others, id] });
      }),
    pointAt: setPointed,
    pointedPeople: namedPeople,
    enlarge: (id) => {
      setPointed(undefined);
      setEnlarged(id);
    },
    clueGroup,
    setClueGroup,
  };
  const boards = (
    shown: BoardState,
    whose: Map<string, Owner>,
    tint: Map<string, Set<string>>,
    still: boolean,
  ) =>
    puzzle.grids.map((g) => (
      <GridSlot
        key={g.id}
        grids={puzzle.grids}
        grid={g}
        activeId={grid.id}
        isLit={lit.get(g.id)?.isWhole}
        onChoose={() => setActiveId(g.id)}
      >
        <PlayBoard
          grid={g}
          assets={assets}
          board={shown}
          owners={whose}
          ownerId={ownerId}
          tool={picking || filling || tool === 'place' ? 'tap' : tool}
          busy={picking || filling !== undefined}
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
          opening={opening}
          onPress={() => {
            setActiveId(g.id);
            setCursor(undefined);
            setMessage(undefined);
          }}
          onMark={(squares, action) => mark(g, squares, action)}
          onChoose={(squares, on) => choose(g, squares, on)}
          onTap={(square, shift, point) => {
            if (picking || shift) {
              return pick({ kind: 'square', gridId: g.id, square: markKey(g, square) });
            }
            if (filling) return fill(g, square);
            if (tool === 'place') return place(g, square);
            if (tool === 'erase') {
              if (eraseOwner && !ownerId) setMessage('Choose a person first.');
              return;
            }
            const there = placedAt(live, g, square);
            if (there && owners.has(there)) {
              setOwnerId(there);
              return openNote(there);
            }
            if (!ownerId && (tool === 'mark' || tool === 'strike')) {
              if (openMarkColor(g, square, point)) return;
            }
            if (!ownerId && tool !== 'x' && tool !== 'symbol') {
              setMessage('Choose a person first.');
            }
          }}
          onHold={(square) => place(g, square, true)}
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
      </GridSlot>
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
          {[...owners.values()].map((item) => (
            <OwnerButton key={item.id} owner={item} context={context} />
          ))}
        </div>
        <GridTabs
          grids={puzzle.grids}
          activeId={grid.id}
          view={gridView}
          // Two tries beside each other leave room for one grid each.
          onView={compared ? undefined : setGridView}
          lit={litGrids}
          onChoose={setActiveId}
        />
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
        <div className="boards" data-view={gridView}>
          {compared && other ? (
            <>
              <div className="try-side">
                <p className="try-name">{openTryName ?? 'This board'}</p>
                <div className="boards" data-view="one">
                  {boards(board, shownOwners, shaded, looking)}
                </div>
              </div>
              <div className="try-side wide-only">
                <p className="try-name">{compared.name} (to look at)</p>
                <div className="boards" data-view="one">
                  {boards(other, otherOwners, otherShaded!, true)}
                </div>
              </div>
            </>
          ) : (
            boards(board, shownOwners, shaded, looking)
          )}
        </div>
        {timer && (
          <Timer
            key={attempt.id}
            seconds={attempt.elapsedSeconds}
            stopped={attempt.status === 'finished'}
            onTime={(seconds) => state.keepTime(attempt.id, seconds)}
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
                stopPicking();
                state.reopen(id);
              }}
              onStartOver={() => setDialog({ kind: 'restart' })}
              timer={timer}
              onTimer={(on) => changeSettings({ timer: on })}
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
          {TOOLS.filter(({ tool: id }) => id !== 'symbol' || look.symbols).map(
            ({ tool: id, icon, label }) => (
              <button
                key={id}
                className="tool"
                aria-pressed={tool === id && !picking}
                onClick={() => {
                  if (picking) stopPicking();
                  chooseTool(id);
                }}
                {...(id === 'erase' && holdEraser)}
              >
                <Icon name={icon} />
                <span>{label}</span>
              </button>
            ),
          )}
        </div>
      </nav>

      {pointed && !enlarged && <WordHelp word={pointed} onClose={() => setPointed(undefined)} />}
      {enlarged && (
        <Sheet
          title={owners.get(enlarged)?.name ?? 'Clue'}
          onClose={() => {
            setEnlarged(undefined);
            setPointed(undefined);
          }}
        >
          <ClueText
            puzzle={puzzle}
            assets={assets}
            text={puzzle.people.find((p) => p.id === enlarged)?.clue ?? ''}
            className="text-2xl leading-snug"
            termsOnly
            onPoint={setPointed}
          />
          {/* Inside the box, because nothing outside it can be on top of it. */}
          {pointed && <WordHelp word={pointed} onClose={() => setPointed(undefined)} />}
        </Sheet>
      )}
      {dialog?.kind === 'room' && (
        <RoomSheet context={context} roomId={dialog.roomId} onClose={() => setDialog(undefined)} />
      )}
      {dialog?.kind === 'margin' &&
        (() => {
          const marginGrid = puzzle.grids.find((g) => g.id === dialog.gridId);
          return (
            marginGrid && (
              <MarginSheet
                context={context}
                grid={marginGrid}
                side={dialog.side}
                line={dialog.line}
                owner={owner}
                onClose={() => setDialog(undefined)}
              />
            )
          );
        })()}
      {dialog?.kind === 'markColor' &&
        (() => {
          const markGrid = puzzle.grids.find((g) => g.id === dialog.gridId);
          return (
            markGrid && (
              <MarkStyleSheet
                context={context}
                grid={markGrid}
                square={dialog.square}
                initialOwnerId={dialog.ownerId}
                onClose={() => setDialog(undefined)}
              />
            )
          );
        })()}
      {dialog?.kind === 'cross' && (
        <Sheet title="X the row and column?" onClose={() => setDialog(undefined)}>
          <p>
            This puts an X on {squaresText(crossLines(live, puzzle, dialog.personId).count)} in{' '}
            {owners.get(dialog.personId)?.name}’s row and column. Undo takes them off again.
          </p>
          <div className="flex justify-end gap-2">
            <button className="button px-4" onClick={() => setDialog(undefined)}>
              No
            </button>
            <button
              className="button primary px-4"
              onClick={() => {
                const { personId } = dialog;
                const { count } = crossLines(live, puzzle, personId);
                const name = owners.get(personId)?.name ?? '';
                step(
                  (now) => crossLines(now, puzzle, personId).board,
                  `X on ${squaresText(count)} in ${name}’s row and column`,
                );
                setDialog(undefined);
              }}
            >
              Yes
            </button>
          </div>
        </Sheet>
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
                if (dialog.kind === 'clear') clear();
                else {
                  setPreview(undefined);
                  setCompare(undefined);
                  stopPicking();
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

function OwnerButton({ owner, context }: { owner: Owner; context: PlayContext }) {
  const { attempt } = context;
  const { id, name } = owner;
  const { holdToStrike } = useSettings();
  const strikes = holdToStrike && owner.person !== undefined;
  const hold = useHold(strikes ? () => context.toggleStruck(id) : undefined);
  return (
    <button
      className="owner"
      style={{ '--owner': owner.color } as React.CSSProperties}
      aria-label={name}
      title={strikes ? `${name} (hold to strike off)` : name}
      aria-pressed={id === context.ownerId}
      data-picked={
        context.pointedPeople.includes(id) ||
        context.litTargets.some((t) => t.kind === 'person' && t.personId === id)
      }
      data-struck={attempt.struckPeople.includes(id)}
      data-placed={attempt.board.placements[id] !== undefined}
      onClick={(event) => context.tapOwner(id, event.shiftKey)}
      {...hold}
    >
      {owner.mark}
    </button>
  );
}

/** What a word means, beside that word. */
function WordHelp({ word, onClose }: { word: PointedWord; onClose: () => void }) {
  const { box, segment } = word;
  useEffect(() => {
    // The next touch anywhere puts it away. It also goes with the list when that scrolls.
    window.addEventListener('pointerdown', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('pointerdown', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);
  const term = segment.term ? termById(segment.term) : undefined;
  if (!term) return null;
  const above = box.top > window.innerHeight / 2;
  return (
    <p
      role="status"
      className="word-help"
      style={{
        left: `clamp(0.5rem, ${box.left}px, calc(100vw - 18.5rem))`,
        ...(above ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }),
      }}
    >
      <b>{term.name}:</b> {term.meaning}
    </p>
  );
}

/** What a tap on a room's name offers. */
function RoomSheet(props: { context: PlayContext; roomId: string; onClose: () => void }) {
  const { context, roomId, onClose } = props;
  const room = roomsOf(context.puzzle).find((r) => r.id === roomId);
  const name = room ? roomTitle(context.puzzle, room) : 'Unnamed room';
  const target: RuleTarget = { kind: 'room', roomId };
  return (
    <Sheet title={name} onClose={onClose}>
      {/* It only opens while nobody is chosen. */}
      <p className="text-sm text-(--text-muted)">
        To add somebody to every open square here, choose them, then tap Fill room.
      </p>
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

function MarkStyleSheet(props: {
  context: PlayContext;
  grid: Grid;
  square: string;
  initialOwnerId: string;
  onClose: () => void;
}) {
  const { context, grid, square, onClose } = props;
  const look = useSettings();
  const marks = marksAt(context.attempt.board, grid, square);
  const shown =
    !marks || marks.x
      ? []
      : [...context.owners.values()].filter(
          ({ id }) =>
            marks.owners[id] && (look.struckAs === 'struck' || marks.owners[id] === 'possible'),
        );
  const [selectedId, setSelectedId] = useState(props.initialOwnerId);
  const active = shown.find((o) => o.id === selectedId) ?? shown[0];
  if (!active || !marks) return null;

  const custom = marks.colors?.[active.id];
  const style = marks.styles?.[active.id];
  const fallback = look.markColor === 'own' ? active.color : look.markColor;
  const current = custom ?? fallback;
  const at: RuleTarget = { kind: 'square', gridId: grid.id, square: markKey(grid, square) };
  const where = targetName(context.puzzle, at);
  const letter = active.mark.toLowerCase();

  const applyColor = (color?: string) => {
    context.step(
      (board) => setMarkColor(board, grid, square, active.id, color),
      color
        ? `Colored ${active.name}’s letter in ${where}`
        : `Reset ${active.name}’s letter color in ${where}`,
    );
  };

  const applyStyle = (next: MarkStyle, label: string) => {
    context.step(
      (board) => setMarkStyle(board, grid, square, active.id, next),
      `${label} ${active.name}’s letter in ${where}`,
    );
  };

  const resetAll = () => {
    context.step(
      (board) =>
        setMarkStyle(
          setMarkColor(board, grid, square, active.id, undefined),
          grid,
          square,
          active.id,
          undefined,
        ),
      `Reset ${active.name}’s letter in ${where}`,
    );
  };

  return (
    <Sheet title={`${active.name} (“${letter}”)`} onClose={onClose}>
      {shown.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Letters in this square">
          {shown.map((item) => {
            const color =
              marks.colors?.[item.id] ?? (look.markColor === 'own' ? item.color : look.markColor);
            const itemStyle = marks.styles?.[item.id];
            return (
              <button
                key={item.id}
                className="chip"
                aria-pressed={item.id === active.id}
                onClick={() => setSelectedId(item.id)}
              >
                <span
                  style={{
                    color,
                    fontWeight: itemStyle?.bold ? 800 : 600,
                    fontStyle: itemStyle?.italic ? 'italic' : undefined,
                    textDecoration: itemStyle?.underline ? 'underline' : undefined,
                    fontSize:
                      itemStyle?.size === 'small'
                        ? '0.8em'
                        : itemStyle?.size === 'large'
                          ? '1.2em'
                          : undefined,
                  }}
                >
                  {item.mark.toLowerCase()}
                </span>{' '}
                <span>{item.name}</span>
              </button>
            );
          })}
        </div>
      )}
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Style for this letter only</legend>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Text style">
          <button
            className="chip"
            aria-pressed={!!style?.bold}
            onClick={() =>
              applyStyle({ ...style, bold: !style?.bold }, style?.bold ? 'Unbolded' : 'Bolded')
            }
          >
            <strong>B</strong> Bold
          </button>
          <button
            className="chip"
            aria-pressed={!!style?.italic}
            onClick={() =>
              applyStyle(
                { ...style, italic: !style?.italic },
                style?.italic ? 'Unitalicized' : 'Italicized',
              )
            }
          >
            <em>I</em> Italic
          </button>
          <button
            className="chip"
            aria-pressed={!!style?.underline}
            onClick={() =>
              applyStyle(
                { ...style, underline: !style?.underline },
                style?.underline ? 'Removed underline on' : 'Underlined',
              )
            }
          >
            <u>U</u> Underline
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Size for this letter only</legend>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Letter size">
          {(
            [
              ['small', 'Small'],
              [undefined, 'Normal'],
              ['large', 'Large'],
            ] as const
          ).map(([size, label]) => (
            <button
              key={label}
              className="chip"
              aria-pressed={(style?.size ?? undefined) === size}
              onClick={() => applyStyle({ ...style, size }, `Sized (${label.toLowerCase()})`)}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Color for this letter only</legend>
        <div className="grid grid-cols-8 gap-1.5">
          {PERSON_COLORS.map((color, i) => (
            <button
              key={color}
              className="swatch"
              style={{ background: color }}
              aria-label={`Color ${i + 1}`}
              aria-pressed={current.toLowerCase() === color.toLowerCase()}
              onClick={() => applyColor(color)}
            />
          ))}
        </div>
        <ColorField label="Any color" value={current} onSave={(color) => applyColor(color)} />
      </fieldset>
      <div className="flex justify-between gap-2">
        <button className="button px-3" disabled={!custom && !style} onClick={resetAll}>
          Reset to default
        </button>
        <button className="button primary px-4" onClick={onClose}>
          Done
        </button>
      </div>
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
