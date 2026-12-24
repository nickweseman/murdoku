import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createAttempt, emptyBoard, type Attempt } from '../src/model/attempt.ts';
import { backupAssets, textsIn } from '../src/model/assets.ts';
import type { CustomObject } from '../src/model/customObjects.ts';
import {
  commit,
  commitPuzzle,
  createDraft,
  currentGrid,
  undo,
  type Draft,
} from '../src/model/draft.ts';
import { addPeople, changePerson, parsePeople } from '../src/model/people.ts';
import {
  backupText,
  importQuestions,
  planImport,
  resolveImport,
  type OnDifferent,
} from '../src/model/library.ts';
import { addObject } from '../src/model/objects.ts';
import { addPages, newPageId } from '../src/model/tracing.ts';
import { annotate, labelPoint, play, tryBothWays } from '../src/model/session.ts';

const noAssets = { customObjects: [], pictures: {} };
const assets = { customObjects: [], pictures: { face: 'data:image/png;base64,AAAA' } };

const withBox = (draft: Draft, square = '0,0') =>
  commit(draft, addObject(currentGrid(draft), 'box', [square], `box-${square.replace(',', '-')}`));

/** Puts an X on a square, as one step. */
const cross = (attempt: Attempt, draft: Draft, square: string, now?: Date) => {
  const gridId = currentGrid(draft).id;
  const marks = {
    ...attempt.board.marks,
    [gridId]: { ...attempt.board.marks[gridId], [square]: { owners: {}, x: true, symbols: [] } },
  };
  return play(attempt, { ...emptyBoard(), ...attempt.board, marks }, `X on ${square}`, now);
};

const freshStore = async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  return import('../src/lib/draftStore.ts');
};

function example() {
  const draft = withBox(withBox(createDraft()), '1,1');
  let attempt = cross(createAttempt(draft.puzzle), draft, '2,2');
  attempt = tryBothWays(labelPoint(attempt, 'A guess', attempt.history.current), 'Fork');
  attempt = cross(attempt, draft, '3,3');
  attempt = annotate(attempt, { notes: { ...attempt.notes, general: 'Check the hall' } });
  return { draft, attempt };
}

const planFor = (file: { draft: Draft; attempts: Attempt[] }, here?: typeof file) =>
  planImport(
    backupText([file.draft], file.attempts, noAssets),
    here ? [here.draft.puzzle] : [],
    here?.attempts,
  )!;

describe('page photos', () => {
  it('are in the file and come back', async () => {
    const id = newPageId();
    const store = await freshStore();
    await store.savePages({ [id]: 'data:image/jpeg;base64,AAAA' });
    const draft = createDraft();
    const puzzle = addPages(draft.puzzle, [id]);
    const pictures = await store.loadPages();
    const plan = planImport(backupText([{ ...draft, puzzle }], [], { ...noAssets, pictures }), [])!;
    expect(plan.unreadable).toBe(0);
    expect(plan.added[0]!.photos).toEqual([id]);
    expect(plan.assets.pictures).toEqual(pictures);
  });
});

describe('full export', () => {
  it('leaves out pictures no board needs, even to undo, and keeps every own object', () => {
    const start = createDraft();
    let draft = commitPuzzle(start, addPeople(start.puzzle, parsePeople('Ann: x')));
    for (const pictureId of ['before', 'face']) {
      const portrait = { kind: 'picture' as const, pictureId };
      const { puzzle } = draft;
      draft = commitPuzzle(draft, changePerson(puzzle, puzzle.people[0]!.id, { portrait }));
    }
    const robot: CustomObject = {
      id: 'robot',
      name: 'Robot',
      emoji: '🤖',
      width: 1,
      height: 1,
      canBeOccupied: false,
      hidden: false,
      createdAt: '2026-12-24T00:00:00.000Z',
    };
    const needed = { ...assets.pictures, before: 'data:y' };
    const all = { customObjects: [robot], pictures: { ...needed, old: 'data:x' } };
    expect(backupAssets(textsIn([draft]), all)).toEqual({
      customObjects: [robot],
      pictures: needed,
    });
  });

  it('restores everything onto an empty device', async () => {
    const { draft, attempt } = example();
    const old = { ...createAttempt(draft.puzzle), status: 'abandoned' as const };
    const before = await freshStore();
    await before.saveBoards([draft]);
    await before.saveAttempts([attempt, old]);
    const saved = await before.loadEverything();
    expect(saved.damaged).toBe(0);
    const text = backupText(saved.drafts, saved.attempts, assets);

    const after = await freshStore();
    expect((await after.loadEverything()).drafts).toEqual([]);
    const plan = planImport(text, [])!;
    expect(plan.unreadable).toBe(0);
    expect(plan.assets).toEqual(assets);
    const { drafts, attempts } = resolveImport(plan, 'keep-both');
    await after.saveImported(drafts, attempts);
    expect(await after.loadEverything()).toEqual(saved);
    const restored = (await after.loadBoard(draft.puzzle.id)).draft!;
    expect(currentGrid(undo(restored)).objects).toHaveLength(1);
  });

  it('counts what can’t be read and leaves it out', async () => {
    const { draft, attempt } = example();
    const store = await freshStore();
    await store.saveBoards([draft, { ...createDraft(), puzzle: { id: 'bad' } as never }]);
    await store.saveAttempts([attempt, { ...attempt, id: 'bad', status: 'nonsense' as never }]);
    const { drafts, attempts, damaged } = await store.loadEverything();
    expect([drafts.length, attempts.length, damaged]).toEqual([1, 1, 2]);
  });
});

describe('restore', () => {
  it('does nothing the second time, even if the timer ran on', () => {
    const { draft, attempt } = example();
    const file = { draft, attempts: [attempt] };
    const here = { draft, attempts: [annotate(attempt, { elapsedSeconds: 90 })] };
    const plan = planFor(file, here);
    expect(importQuestions(plan, [draft.puzzle])).toEqual([]);
    expect(resolveImport(plan, 'replace')).toEqual({ drafts: [], replacements: [], attempts: [] });
  });

  it('adds marks to a board that is already here', () => {
    const { draft, attempt } = example();
    const plan = planFor({ draft, attempts: [attempt] }, { draft, attempts: [] });
    expect(resolveImport(plan, 'keep-both').attempts).toEqual([attempt]);
  });

  it.each<OnDifferent>(['keep-both', 'replace'])('loses no marks with %s', (choice) => {
    const { draft, attempt } = example();
    const theirs = cross(attempt, draft, '4,4', new Date('2026-12-25T10:00:00Z'));
    const mine = cross(attempt, draft, '5,5', new Date('2026-12-25T09:00:00Z'));
    const plan = planFor({ draft, attempts: [theirs] }, { draft, attempts: [mine] });
    expect(importQuestions(plan, [draft.puzzle])).toEqual([
      { puzzle: draft.puzzle, board: false, marks: true },
    ]);
    const { attempts } = resolveImport(plan, choice);
    const after = new Map([mine, ...attempts].map((item) => [item.id, item]));
    const [shown, picked, other] =
      choice === 'replace' ? [theirs, theirs, mine] : [mine, mine, theirs];
    expect(after.get(attempt.id)).toEqual(picked);
    const earlier = [...after.values()].find((item) => item.id !== attempt.id)!;
    expect(earlier.board).toEqual(other.board);
    expect(earlier.history).toEqual(other.history);
    expect(earlier.status).toBe('abandoned');
    expect(earlier.updatedAt < shown.updatedAt).toBe(true);
  });

  it('keeps the shown attempt in view when the other one was finished later', () => {
    const { draft, attempt } = example();
    const theirs = {
      ...cross(attempt, draft, '4,4', new Date('2026-12-25T10:00:00Z')),
      status: 'finished' as const,
    };
    const mine = cross(attempt, draft, '5,5', new Date('2026-12-25T09:00:00Z'));
    const plan = planFor({ draft, attempts: [theirs] }, { draft, attempts: [mine] });
    const [earlier] = resolveImport(plan, 'keep-both').attempts;
    expect(earlier!.status).toBe('finished');
    expect(earlier!.updatedAt < mine.updatedAt).toBe(true);
  });

  it('gives a copied board its own marks and undo steps', () => {
    const { draft, attempt } = example();
    const changed = withBox(draft, '2,3');
    const plan = planFor({ draft: changed, attempts: [attempt] }, { draft, attempts: [attempt] });
    const { drafts, attempts, replacements } = resolveImport(plan, 'keep-both');
    expect(replacements).toEqual([]);
    expect(drafts[0]!.puzzle.id).not.toBe(draft.puzzle.id);
    expect(currentGrid(undo(drafts[0]!)).objects).toHaveLength(2);
    expect(attempts[0]).toMatchObject({ puzzleId: drafts[0]!.puzzle.id, board: attempt.board });
    expect(attempts[0]!.id).not.toBe(attempt.id);
    expect(resolveImport(plan, 'replace')).toEqual({
      drafts: [],
      replacements: [changed.puzzle],
      attempts: [],
    });
  });

  it('leaves out marks without a board, repeats and extra fields', () => {
    const { draft, attempt } = example();
    const stray = { ...attempt, id: 'stray', puzzleId: 'nowhere' };
    const solved = { ...attempt, id: 'solved', solution: {} } as Attempt;
    const plan = planFor({ draft, attempts: [attempt, attempt, stray, solved] });
    expect(plan.attempts.inFile).toEqual([attempt]);
    expect(plan.unreadable).toBe(3);
  });

  it('sets an unreadable record aside before restoring over it', async () => {
    const { draft, attempt } = example();
    const store = await freshStore();
    await store.saveBoards([{ ...draft, puzzle: { ...draft.puzzle, title: 5 as never } }]);
    await store.saveAttempts([{ ...attempt, status: 'nonsense' as never }]);
    await store.saveImported([draft], [attempt]);
    expect(await store.loadEverything()).toEqual({
      drafts: [draft],
      attempts: [attempt],
      damaged: 0,
    });
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const request = indexedDB.open('murdoku-board');
      request.onsuccess = () => {
        const all = request.result.transaction('drafts').objectStore('drafts').getAllKeys();
        all.onsuccess = () => resolve(all.result);
      };
    });
    expect(keys.map(String).filter((key) => key.startsWith('damaged-'))).toHaveLength(2);
  });
});
