import type { Assets } from '../../model/assets.ts';
import type { Attempt, BoardState, RuleTarget } from '../../model/attempt.ts';
import type { Puzzle } from '../../model/puzzle.ts';
import type { PointedWord } from './ClueText.tsx';
import type { Owner } from './PlayBoard.tsx';

export type PlayTab = 'clues' | 'lists' | 'notes' | 'rules' | 'history';

export interface RuleDraft {
  /** The saved rule being changed. */
  editing?: string;
  /** The player's own words. */
  text: string;
}
export const NO_DRAFT: RuleDraft = { text: '' };

/** What the tabs share. */
export interface PlayContext {
  puzzle: Puzzle;
  assets: Assets;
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
  /** What is lit up now: the places being chosen, or those of the open rule. */
  litTargets: RuleTarget[];
  /** The rule being written. Kept here, because looking at another tab mustn't lose it. */
  ruleDraft: RuleDraft;
  setRuleDraft: (draft: RuleDraft) => void;
  /** Ends choosing and forgets the rule being written. */
  stopPicking: () => void;
  /** The rule whose people and places are lit up. */
  shownRule?: string;
  showRule: (id: string | undefined) => void;
  openNote: (key: string) => void;
  /** Marks the case complete, or opens it again, whatever the check says. */
  setComplete: (on: boolean) => void;
  /** Strikes a person off the list, or brings them back. */
  toggleStruck: (id: string) => void;
  /** Explains a word of a clue and lights up what it names. */
  pointAt: (word: PointedWord | undefined) => void;
  /** People the word that is pointed at names. */
  pointedPeople: string[];
  /** Shows a clue in large letters. */
  enlarge: (personId: string) => void;
  /** The printed heading whose people the clues show. Empty for people without one, missing for all. */
  clueGroup?: string;
  setClueGroup: (group: string | undefined) => void;
}

export const roomsOf = (puzzle: Puzzle) => puzzle.grids.flatMap((grid) => grid.rooms);
export const byInitial = (puzzle: Puzzle) =>
  [...puzzle.people].sort((a, b) =>
    (a.initial || a.name).localeCompare(b.initial || b.name, undefined, { sensitivity: 'base' }),
  );
