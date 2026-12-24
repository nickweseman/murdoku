import { attemptSchema, type Attempt } from '../model/attempt.ts';
import { readAssets, type Assets } from '../model/assets.ts';
import { readDraft, type Draft } from '../model/draft.ts';
import { puzzleSchema, type Puzzle } from '../model/puzzle.ts';

/**
 * Saves boards on this device. IndexedDB rather than localStorage, because it has room for long undo
 * histories now and for photos later.
 *
 * Stores:
 * - puzzles: puzzle id to puzzle. The library reads only this one.
 * - histories: puzzle id to undo history, apart because it can grow long.
 * - state: `open` is the id of the board on screen; `carriedOver` is set once the board from before
 *   the library has been copied.
 * - customObjects: the player's own palette objects, by id.
 * - pictures: portraits cropped from photos, as data URLs by id.
 * - attempts: attempt id to attempt without its history, so the library can read them all quickly.
 * - attemptHistories: attempt id to history.
 * - drafts: the single board from before the library, under `current`, left as a backup. Records that
 *   couldn't be read are set aside here under `damaged-…`.
 */
const DATABASE = 'murdoku-board';
const VERSION = 3;
const STORES = [
  'drafts',
  'puzzles',
  'histories',
  'state',
  'customObjects',
  'pictures',
  'attempts',
  'attemptHistories',
] as const;
type StoreName = (typeof STORES)[number];

let connection: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // iOS can drop the connection while the app is in the background. Open a new one next time.
      db.onclose = () => (connection = undefined);
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Runs `work` in one transaction, so either all of it is saved or none. */
async function inTransaction<T>(
  mode: IDBTransactionMode,
  work: (store: (name: StoreName) => IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await open();
  let transaction: IDBTransaction;
  try {
    transaction = db.transaction(STORES, mode);
  } catch (error) {
    connection = undefined;
    throw error;
  }
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  // `work` reports the first problem; without this the same one would also count as unhandled.
  finished.catch(() => {});
  let result: T;
  try {
    result = await work((name) => transaction.objectStore(name));
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // It has already ended.
    }
    throw error;
  }
  await finished;
  return result;
}

type Stores = Parameters<Parameters<typeof inTransaction>[1]>[0];

async function readBoard(store: Stores, id: string): Promise<{ draft?: Draft; damaged: boolean }> {
  const puzzle: unknown = await done(store('puzzles').get(id));
  if (puzzle === undefined) return { damaged: false };
  const draft = readDraft({ puzzle, history: await done(store('histories').get(id)) });
  return { draft, damaged: !draft };
}

async function readPuzzles(store: Stores): Promise<{ puzzles: Puzzle[]; damaged: number }> {
  const saved: unknown[] = await done(store('puzzles').getAll());
  const puzzles = saved.flatMap((item) => {
    const parsed = puzzleSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  return { puzzles, damaged: saved.length - puzzles.length };
}

export type LoadResult = { draft?: Draft; damaged: boolean };

/** The board that was open last, or else the one changed most recently. */
export function loadLastBoard(): Promise<LoadResult> {
  return inTransaction('readwrite', async (store) => {
    let damaged = false;
    if (!(await done(store('state').get('carriedOver')))) {
      const old: unknown = await done(store('drafts').get('current'));
      const draft = readDraft(old);
      if (draft) {
        const { id } = draft.puzzle;
        store('puzzles').put(draft.puzzle, id);
        store('histories').put(draft.history, id);
        store('state').put(id, 'open');
      } else if (old !== undefined) {
        damaged = true;
        store('drafts').put(old, `damaged-${new Date().toISOString()}`);
      }
      store('state').put(true, 'carriedOver');
    }

    const openId: unknown = await done(store('state').get('open'));
    if (typeof openId === 'string') {
      const last = await readBoard(store, openId);
      if (last.draft) return { draft: last.draft, damaged };
      damaged ||= last.damaged;
    }
    const { puzzles } = await readPuzzles(store);
    const [recent] = puzzles
      .filter((puzzle) => !puzzle.archived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (!recent) return { damaged };
    const { draft } = await readBoard(store, recent.id);
    store('state').put(recent.id, 'open');
    return { draft, damaged };
  });
}

export const loadBoard = (id: string): Promise<LoadResult> =>
  inTransaction('readonly', (store) => readBoard(store, id));

/** Remembers which board to show next time. */
export const setOpenBoard = (id: string): Promise<void> =>
  inTransaction('readwrite', async (store) => void store('state').put(id, 'open'));

function putBoards(store: Stores, drafts: Draft[]): void {
  for (const { puzzle, history } of drafts) {
    store('puzzles').put(puzzle, puzzle.id);
    store('histories').put(history, puzzle.id);
  }
}

function putAttempts(store: Stores, attempts: Attempt[]): void {
  for (const { history, ...rest } of attempts) {
    store('attempts').put(rest, rest.id);
    store('attemptHistories').put(history, rest.id);
  }
}

export function saveBoards(drafts: Draft[], openId?: string): Promise<void> {
  return inTransaction('readwrite', async (store) => {
    putBoards(store, drafts);
    if (openId) store('state').put(openId, 'open');
  });
}

/** Saves boards and marks together, so a restore can't stop halfway. */
export const saveImported = (drafts: Draft[], attempts: Attempt[]): Promise<void> =>
  inTransaction('readwrite', async (store) => {
    // An unreadable record under the same id is set aside, never overwritten.
    const setAside = (id: string, record: unknown) =>
      store('drafts').put(record, `damaged-${new Date().toISOString()}-${id}`);
    for (const { puzzle } of drafts) {
      const { damaged } = await readBoard(store, puzzle.id);
      if (!damaged) continue;
      setAside(puzzle.id, {
        puzzle: await done(store('puzzles').get(puzzle.id)),
        history: await done(store('histories').get(puzzle.id)),
      });
    }
    for (const { id } of attempts) {
      const saved: unknown = await done(store('attempts').get(id));
      if (saved === undefined) continue;
      const whole = {
        ...(saved as object),
        history: await done(store('attemptHistories').get(id)),
      };
      if (!attemptSchema.safeParse(whole).success) setAside(id, whole);
    }
    putBoards(store, drafts);
    putAttempts(store, attempts);
  });

/** Unreadable ones are left where they are and skipped. */
export function loadAssets(): Promise<Assets> {
  return inTransaction('readonly', async (store) => {
    const objects: unknown[] = await done(store('customObjects').getAll());
    const ids = await done(store('pictures').getAllKeys());
    const pictures: unknown[] = await done(store('pictures').getAll());
    return readAssets(objects, Object.fromEntries(ids.map((id, i) => [String(id), pictures[i]])));
  });
}

export const saveAssets = ({ customObjects, pictures }: Assets): Promise<void> =>
  inTransaction('readwrite', async (store) => {
    for (const object of customObjects) store('customObjects').put(object, object.id);
    for (const [id, data] of Object.entries(pictures)) store('pictures').put(data, id);
  });

export const listPuzzles = () => inTransaction('readonly', readPuzzles);

/** Takes the board's attempts with it. */
export function deleteBoard(id: string): Promise<void> {
  return inTransaction('readwrite', async (store) => {
    store('puzzles').delete(id);
    store('histories').delete(id);
    const attempts: unknown[] = await done(store('attempts').getAll());
    for (const { id: attemptId, puzzleId } of attempts as Attempt[]) {
      if (puzzleId !== id) continue;
      store('attempts').delete(attemptId);
      store('attemptHistories').delete(attemptId);
    }
  });
}

// --- Attempts -------------------------------------------------------------------------------------

export const saveAttempts = (attempts: Attempt[]): Promise<void> =>
  inTransaction('readwrite', async (store) => putAttempts(store, attempts));

/** Every board and attempt with its history. Unreadable ones are left alone and counted. */
export function loadEverything(): Promise<{
  drafts: Draft[];
  attempts: Attempt[];
  damaged: number;
}> {
  return inTransaction('readonly', async (store) => {
    const drafts: Draft[] = [];
    const attempts: Attempt[] = [];
    let damaged = 0;
    for (const id of await done(store('puzzles').getAllKeys())) {
      const { draft } = await readBoard(store, String(id));
      if (draft) drafts.push(draft);
      else damaged++;
    }
    for (const id of await done(store('attempts').getAllKeys())) {
      const item = (await done(store('attempts').get(id))) as object;
      const history: unknown = await done(store('attemptHistories').get(id));
      const parsed = attemptSchema.safeParse({ ...item, history });
      if (parsed.success) attempts.push(parsed.data);
      else damaged++;
    }
    return { drafts, attempts, damaged };
  });
}

/** Attempts at one puzzle, the last one changed first. Unreadable ones are left alone and counted. */
export function loadAttempts(puzzleId: string): Promise<{ attempts: Attempt[]; damaged: number }> {
  return inTransaction('readonly', async (store) => {
    const saved: unknown[] = await done(store('attempts').getAll());
    const attempts: Attempt[] = [];
    let damaged = 0;
    for (const item of saved as Attempt[]) {
      if (item.puzzleId !== puzzleId) continue;
      const history: unknown = await done(store('attemptHistories').get(item.id));
      const parsed = attemptSchema.safeParse({ ...item, history });
      if (parsed.success) attempts.push(parsed.data);
      else damaged++;
    }
    attempts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { attempts, damaged };
  });
}

export type Progress = 'in-progress' | 'finished';

/** How far each puzzle got, by puzzle id. An attempt that was restarted doesn't count. */
export function listProgress(): Promise<Map<string, Progress>> {
  return inTransaction('readonly', async (store) => {
    const saved = (await done(store('attempts').getAll())) as Partial<Attempt>[];
    const progress = new Map<string, Progress>();
    for (const { puzzleId, status } of saved.sort((a, b) =>
      (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''),
    )) {
      if (puzzleId && (status === 'in-progress' || status === 'finished')) {
        progress.set(puzzleId, status);
      }
    }
    return progress;
  });
}

/**
 * Saves at once, one at a time. Changes made during a save are covered by a single later save, kept
 * per board or attempt so that opening another one can't push them out.
 */
export function createSaver<T>(
  save: (item: T) => Promise<void>,
  idOf: (item: T) => string,
  onChange: (state: 'saving' | 'saved' | 'failed') => void,
) {
  const waiting = new Map<string, T>();
  const failed = new Map<string, T>();
  let running: Promise<boolean> | undefined;

  const run = async () => {
    onChange('saving');
    for (let [next] = waiting; next; [next] = waiting) {
      const [id, item] = next;
      waiting.delete(id);
      try {
        await save(item);
        failed.delete(id);
      } catch {
        failed.set(id, item);
      }
    }
    running = undefined;
    onChange(failed.size > 0 ? 'failed' : 'saved');
    return failed.size === 0;
  };

  return {
    save(item: T): Promise<boolean> {
      waiting.set(idOf(item), item);
      return (running ??= run());
    },
    /** Waits for every save, trying failed ones again. False if something still isn't saved. */
    async settled(): Promise<boolean> {
      if (running) await running;
      if (failed.size === 0) return true;
      for (const [id, item] of failed) if (!waiting.has(id)) waiting.set(id, item);
      return (running ??= run());
    },
  };
}
