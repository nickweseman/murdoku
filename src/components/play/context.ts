import type { Attempt, BoardState, RuleTarget } from '../../model/attempt.ts';
import type { Puzzle } from '../../model/puzzle.ts';
import type { Owner } from './PlayBoard.tsx';

export type PlayTab = 'clues' | 'lists' | 'notes' | 'rules' | 'history';

/** What the tabs share. */
export interface PlayContext {
  puzzle: Puzzle;
  attempt: Attempt;
  owners: Map<string, Owner>;
  ownerId?: string;
  codes: Map<string, string>;
  /** Changes the board as one undo step, described in plain words. */
  step: (change: (board: BoardState) => BoardState, text: string) => void;
  /** Changes something that undo doesn't cover. */
  change: (change: (attempt: Attempt) => Attempt) => void;
  tapOwner: (id: string, shift?: boolean) => void;
  /** Choosing people and places for a rule. */
  picking: boolean;
  setPicking: (on: boolean) => void;
  targets: RuleTarget[];
  setTargets: (targets: RuleTarget[]) => void;
  /** The rule whose people and places are lit up. */
  shownRule?: string;
  showRule: (id: string | undefined) => void;
  openNote: (key: string) => void;
}

export const roomsOf = (puzzle: Puzzle) => puzzle.grids.flatMap((grid) => grid.rooms);
export const byInitial = (puzzle: Puzzle) =>
  [...puzzle.people].sort((a, b) =>
    (a.initial || a.name).localeCompare(b.initial || b.name, undefined, { sensitivity: 'base' }),
  );
