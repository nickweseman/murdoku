import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, createDraft, currentGrid, undo, type Draft } from '../src/model/draft.ts';
import { commitPuzzle } from '../src/model/draft.ts';
import {
  copyPuzzle,
  exportFileName,
  exportText,
  findPuzzles,
  planImport,
  type LibraryQuery,
} from '../src/model/library.ts';
import { createAttempt } from '../src/model/attempt.ts';
import { usedAssets, type Assets } from '../src/model/assets.ts';
import type { CustomObject } from '../src/model/customObjects.ts';
import { addObject } from '../src/model/objects.ts';
import { createPuzzle, puzzleSchema, type Puzzle } from '../src/model/puzzle.ts';

type Store = typeof import('../src/lib/draftStore.ts');
const freshStore = async (): Promise<Store> => {
  vi.resetModules();
  return import('../src/lib/draftStore.ts');
};

const withBox = (draft: Draft, square = '0,0') =>
  commit(draft, addObject(currentGrid(draft), 'box', [square], `box-${square.replace(',', '-')}`));

/** The database as Phase 1 left it. */
function phase1Database(current: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('murdoku-board', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put(current, 'current');
      transaction.oncomplete = () => {
        db.close();
        resolve();
      };
    };
  });
}

describe('saved boards', () => {
  let store: Store;
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    store = await freshStore();
  });

  it('starts empty', async () => {
    expect(await store.loadLastBoard()).toEqual({ damaged: false });
    expect(await store.listPuzzles()).toEqual({ puzzles: [], damaged: 0 });
  });

  it('carries over the one board from before the library, with its undo steps, once', async () => {
    const old = withBox(withBox(createDraft()), '1,1');
    await phase1Database(old);
    expect((await store.loadLastBoard()).draft).toEqual(old);
    expect(undo(old)).not.toEqual(old);
    await store.deleteBoard(old.puzzle.id);
    store = await freshStore();
    expect((await store.loadLastBoard()).draft).toBeUndefined();
  });

  it('reports an unreadable old board and leaves it in place', async () => {
    await phase1Database({ puzzle: 'junk' });
    expect(await store.loadLastBoard()).toEqual({ damaged: true });
    expect(await store.loadLastBoard()).toEqual({ damaged: false });
  });

  it('keeps boards apart and reopens the last one', async () => {
    const a = withBox(createDraft(5, 5));
    const b = withBox(createDraft(7, 7));
    await store.saveBoards([a], a.puzzle.id);
    await store.saveBoards([b], b.puzzle.id);
    expect((await store.loadLastBoard()).draft).toEqual(b);
    await store.setOpenBoard(a.puzzle.id);
    store = await freshStore();
    expect((await store.loadLastBoard()).draft).toEqual(a);
    await store.deleteBoard(a.puzzle.id);
    expect((await store.loadLastBoard()).draft).toEqual(b);
  });

  it('counts a damaged board without losing the others', async () => {
    const good = withBox(createDraft());
    const bad = withBox(createDraft());
    await store.saveBoards([good, { ...bad, puzzle: { ...bad.puzzle, title: 5 as never } }]);
    const { puzzles, damaged } = await store.listPuzzles();
    expect(puzzles).toEqual([good.puzzle]);
    expect(damaged).toBe(1);
  });
});

describe('saved attempts', () => {
  it('come back whole, by puzzle, and go when the board is deleted', async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = await freshStore();
    const mine = createDraft();
    const other = createDraft();
    await store.saveBoards([mine, other]);
    const attempt = createAttempt(mine.puzzle);
    const old = { ...createAttempt(other.puzzle), status: 'abandoned' as const };
    await store.saveAttempts([attempt, old]);
    expect(await store.loadAttempts(mine.puzzle.id, 'player-1')).toEqual({
      attempts: [attempt],
      damaged: 0,
    });
    expect([...(await store.listProgress('player-1'))]).toEqual([[mine.puzzle.id, 'in-progress']]);
    // Pictures show the attempt a board opens with, so not the one that was put aside.
    expect([...(await store.listMarks('player-1'))]).toEqual([[mine.puzzle.id, attempt.board]]);
    await store.saveAttempts([{ ...attempt, status: 'nonsense' as never }]);
    expect(await store.loadAttempts(mine.puzzle.id, 'player-1')).toEqual({
      attempts: [],
      damaged: 1,
    });
    await store.deleteBoard(mine.puzzle.id);
    expect(await store.loadAttempts(mine.puzzle.id, 'player-1')).toEqual({
      attempts: [],
      damaged: 0,
    });
    expect((await store.loadAttempts(other.puzzle.id, 'player-1')).attempts).toHaveLength(1);
  });
});

describe('saver', () => {
  it('doesn’t drop a waiting board when another is saved', async () => {
    const { createSaver } = await freshStore();
    const saved: string[] = [];
    const saver = createSaver(
      async (d: Draft) => void saved.push(d.puzzle.id),
      (d) => d.puzzle.id,
      () => {},
    );
    const a = createDraft();
    const b = createDraft();
    void saver.save(a);
    void saver.save(a);
    void saver.save(b);
    expect(await saver.settled()).toBe(true);
    expect(saved).toEqual([a.puzzle.id, a.puzzle.id, b.puzzle.id]);
  });

  it('tries a failed save again before a board is left', async () => {
    const { createSaver } = await freshStore();
    let full = true;
    const states: string[] = [];
    const saver = createSaver(
      async () => {
        if (full) throw new Error('full');
      },
      (d: Draft) => d.puzzle.id,
      (state) => states.push(state),
    );
    await saver.save(createDraft());
    expect(await saver.settled()).toBe(false);
    full = false;
    expect(await saver.settled()).toBe(true);
    expect(states.at(-1)).toBe('saved');
  });
});

describe('library', () => {
  const puzzle = (fields: Partial<Puzzle>): Puzzle => ({ ...createPuzzle(), ...fields });
  const all: LibraryQuery = { search: '', shelf: 'all', difficulty: '', sortBy: 'title' };
  const boards = [
    puzzle({ title: 'Case 10', difficulty: 'Expert', updatedAt: '2026-01-02T00:00:00.000Z' }),
    puzzle({ title: 'Case 9', difficulty: 'Easy', source: { book: 'Volume 2' }, status: 'ready' }),
    puzzle({ title: 'Old one', archived: true }),
  ];
  const titles = (query: Partial<LibraryQuery>) =>
    findPuzzles(boards, { ...all, ...query }).map((p) => p.title);

  it('searches, filters and sorts', () => {
    expect(titles({})).toEqual(['Case 9', 'Case 10']);
    expect(titles({ search: 'volume case' })).toEqual(['Case 9']);
    expect(titles({ search: '1' })).not.toContain('Case 10');
    expect(titles({ shelf: 'ready' })).toEqual(['Case 9']);
    expect(titles({ shelf: 'archived' })).toEqual(['Old one']);
    expect(titles({ difficulty: 'Expert' })).toEqual(['Case 10']);
    expect(titles({ sortBy: 'difficulty' })).toEqual(['Case 9', 'Case 10']);
  });

  it('sorts by when a board was played and by how far it got', () => {
    const made = ['Done', 'Draft', 'Never', 'Busy'].map((title) =>
      puzzle({ title, status: title === 'Draft' ? 'draft' : 'ready' }),
    );
    const id = (title: string) => made.find((p) => p.title === title)!.id;
    const progress = new Map([
      [id('Done'), 'finished'],
      [id('Busy'), 'in-progress'],
    ]);
    const played = new Map([
      [id('Done'), '2026-12-24T10:00:00.000Z'],
      [id('Busy'), '2026-12-23T10:00:00.000Z'],
    ]);
    const sorted = (sortBy: LibraryQuery['sortBy']) =>
      findPuzzles(made, { ...all, sortBy }, progress, played).map((p) => p.title);
    expect(sorted('played').slice(0, 2)).toEqual(['Done', 'Busy']);
    expect(sorted('status')).toEqual(['Busy', 'Never', 'Draft', 'Done']);
  });

  it('sorts a file into new, same, different and unreadable boards', () => {
    const [mine, other, fresh] = boards as [Puzzle, Puzzle, Puzzle];
    const text = exportText(
      [
        { ...mine, version: 9, archived: true },
        { ...other, title: 'Changed' },
        fresh,
        { junk: true } as never,
      ],
      { customObjects: [], pictures: {} },
    );
    const plan = planImport(text, [mine, other])!;
    expect(plan.same).toHaveLength(1);
    expect(plan.different.map((p) => p.title)).toEqual(['Changed']);
    expect(plan.added).toEqual([fresh]);
    expect(plan.unreadable).toBe(1);
    expect(planImport('{"a":1}', [])).toBeUndefined();
    expect(planImport('nope', [])).toBeUndefined();
  });

  it('carries the custom objects and pictures a board uses', async () => {
    const custom = (id: string): CustomObject => ({
      id,
      name: 'Robot',
      emoji: '🤖',
      width: 1,
      height: 2,
      canBeOccupied: false,
      hidden: false,
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    const assets: Assets = {
      customObjects: [custom('used'), custom('unused')],
      pictures: { face: 'data:image/png;base64,AAAA' },
    };
    const board = createPuzzle();
    board.grids[0] = addObject(board.grids[0]!, 'used', ['1,1'], 'a');
    const needed = usedAssets([board], assets);
    expect(needed).toEqual({ customObjects: [custom('used')], pictures: {} });
    const plan = planImport(exportText([board], assets), [])!;
    expect(plan.assets).toEqual(assets);
    const old = JSON.stringify({ format: 'murdoku-boards', formatVersion: 1, puzzles: [board] });
    expect(planImport(old, [])!.assets).toEqual({ customObjects: [], pictures: {} });

    globalThis.indexedDB = new IDBFactory();
    const store = await freshStore();
    await store.saveAssets(assets);
    const loaded = await store.loadAssets();
    expect(loaded.pictures).toEqual(assets.pictures);
    expect(loaded.customObjects).toHaveLength(2);
  });

  it('copies under a new id and names files safely', () => {
    const copy = copyPuzzle(boards[0]!);
    expect(puzzleSchema.safeParse(copy).success).toBe(true);
    expect(copy.id).not.toBe(boards[0]!.id);
    expect(copy.title).toBe('Copy of Case 10');
    expect(exportFileName([puzzle({ title: 'a/b: "c"' })], new Date(2026, 11, 23))).toBe(
      'ab c 2026-12-23.json',
    );
  });

  it('undoes a change of details', () => {
    const draft = createDraft();
    const next = commitPuzzle(draft, { ...draft.puzzle, title: 'Zoo', difficulty: 'Hard' });
    expect(next.puzzle.title).toBe('Zoo');
    expect(undo(next).puzzle).toMatchObject({ title: '' });
    expect('difficulty' in undo(next).puzzle).toBe(false);
  });
});

describe('export file name', () => {
  it('uses the local date, late in the evening too', () => {
    const puzzle = { ...createDraft().puzzle, title: 'Case' };
    expect(exportFileName([puzzle], new Date(2026, 11, 23, 23, 30))).toBe('Case 2026-12-23.json');
    expect(exportFileName([puzzle], new Date(2026, 0, 5, 0, 10))).toBe('Case 2026-01-05.json');
  });
});

describe('saver', () => {
  it('waits in settled() for a save queued right as the previous one finishes', async () => {
    const { createSaver } = await freshStore();
    const saved: string[] = [];
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    let calls = 0;
    const saver = createSaver<string>(
      (item) =>
        new Promise<void>((resolve) => {
          calls += 1;
          if (calls === 1) {
            releaseFirst = () => {
              saved.push(item);
              resolve();
            };
          } else {
            releaseSecond = () => {
              saved.push(item);
              resolve();
            };
          }
        }),
      (item) => item,
      () => {},
    );

    const first = saver.save('one');
    // Queue a second save in a microtask right as the first finishes, before settled() resumes.
    void first.then(() => {
      void saver.save('two');
    });
    let settledDone = false;
    const waiting = saver.settled().then((ok) => {
      settledDone = true;
      return ok;
    });
    releaseFirst();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(settledDone).toBe(false);
    releaseSecond();
    expect(await waiting).toBe(true);
    expect(saved).toEqual(['one', 'two']);
  });
});
