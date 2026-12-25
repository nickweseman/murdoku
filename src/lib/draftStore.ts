import {
  attemptSchema,
  boardStateSchema,
  type Attempt,
  type BoardState,
} from '../model/attempt.ts';
import { readAssets, type Assets } from '../model/assets.ts';
import { readDraft, type Draft } from '../model/draft.ts';
import { sameData } from '../model/library.ts';
import { playerOf } from '../model/players.ts';
import { puzzleSchema, type Puzzle } from '../model/puzzle.ts';
import { isPageId } from '../model/tracing.ts';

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
 * - pictures: portraits cropped from photos, and page photos (`page-…`), as data URLs by id.
 * - attempts: attempt id to attempt without its history, so the library can read them all quickly.
 * - attemptHistories: attempt id to history.
 * - sync: what each record needs for syncing, by `kind:id`. A record without an entry was never synced.
 * - drafts: the single board from before the library, under `current`, left as a backup. Records that
 *   couldn't be read are set aside here under `damaged-…`.
 */
const DATABASE = 'murdoku-board';
const VERSION = 4;
const STORES = [
  'drafts',
  'puzzles',
  'histories',
  'state',
  'customObjects',
  'pictures',
  'attempts',
  'attemptHistories',
  'sync',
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

export const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Runs `work` in one transaction, so either all of it is saved or none. */
export async function inTransaction<T>(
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

export type Stores = Parameters<Parameters<typeof inTransaction>[1]>[0];

// --- What syncing needs to know -------------------------------------------------------------------

export interface SyncEntry {
  /** New after every write, so a copy on screen can tell that it has become old. */
  mark: string;
  /** Changes the server doesn't have. `clock` when only the timer ran on. */
  waiting: false | 'clock' | 'content';
  /** Deleted here. For an attempt, together with this board. */
  deleted?: true | string;
  /** Changed elsewhere since it was deleted here. The player has to say which counts. */
  contested?: true;
  /** The player already said to delete it, whatever changed elsewhere. */
  sure?: true;
  /** Bring it back on the server, where it was deleted. */
  revive?: true;
  /** What the server had when they last agreed. Revision 0: nothing. */
  revision: number;
  /** Undo steps the server has, or -1 to send the whole history. */
  steps: number;
  lastStep: string | null;
  generation: string | null;
  /** Uploads that never got an answer. One of them may have been saved. */
  pushes?: { id: string; mark: string; steps: number; lastStep: string | null; reset: boolean }[];
}

export const NEW_ENTRY: SyncEntry = {
  mark: '',
  waiting: 'content',
  revision: 0,
  steps: 0,
  lastStep: null,
  generation: null,
};

export type RecordKind = 'puzzle' | 'attempt' | 'object' | 'picture';
export const keyOf = (kind: RecordKind, id: string) => `${kind}:${id}`;

export const readEntry = (store: Stores, key: string) =>
  done(store('sync').get(key)) as Promise<SyncEntry | undefined>;

/** The stored version that a copy on screen came from. Saving the copy moves it along. */
export interface View {
  mark: string;
  /** It has been in storage. If it isn't there now, it was deleted. */
  stored?: true;
}
const views = new WeakMap<object, View>();
/** For a board or attempt just read from storage, or a new one. */
export const viewOf = (loaded: object): View => views.get(loaded) ?? { mark: '' };

/** The record was changed by a sync or another tab, so saving the older copy would undo that. */
export class StaleError extends Error {}
/** It was deleted, so there is nothing left to save it for. */
export class GoneError extends StaleError {}

const listeners = new Set<(keys: string[]) => void>();
/** Reports changes made here, after they are saved. */
export function onSaved(listener: (keys: string[]) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

type Touch = (key: string, change?: 'clock' | 'content', view?: View) => Promise<void>;

/** Saves changes made by the player, and marks them as waiting to be synced. */
async function writing(work: (store: Stores, touch: Touch) => Promise<void>): Promise<void> {
  const moved: [View, string][] = [];
  const keys: string[] = [];
  await inTransaction('readwrite', (store) =>
    work(store, async (key, change = 'content', view) => {
      const entry = await readEntry(store, key);
      if (view && (entry?.mark ?? '') !== view.mark) throw new StaleError(key);
      const { deleted: _, sure: __, contested: ___, ...rest } = entry ?? NEW_ENTRY;
      const mark = crypto.randomUUID();
      const waiting =
        change === 'clock' && entry && entry.waiting !== 'content' ? 'clock' : 'content';
      store('sync').put({ ...rest, mark, waiting } satisfies SyncEntry, key);
      if (view) moved.push([view, mark]);
      keys.push(key);
    }),
  );
  for (const [view, mark] of moved) Object.assign(view, { mark, stored: true } satisfies View);
  for (const listener of listeners) listener(keys);
}

// --- Boards ---------------------------------------------------------------------------------------

export async function readBoard(
  store: Stores,
  id: string,
): Promise<{ draft?: Draft; damaged: boolean }> {
  const puzzle: unknown = await done(store('puzzles').get(id));
  if (puzzle === undefined) return { damaged: false };
  const draft = readDraft({ puzzle, history: await done(store('histories').get(id)) });
  const entry = await readEntry(store, keyOf('puzzle', id));
  if (draft) views.set(draft, { mark: entry?.mark ?? '', stored: true });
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

export function putBoards(store: Stores, drafts: Draft[]): void {
  for (const { puzzle, history } of drafts) {
    store('puzzles').put(puzzle, puzzle.id);
    store('histories').put(history, puzzle.id);
  }
}

export function putAttempts(store: Stores, attempts: Attempt[]): void {
  for (const { history, ...rest } of attempts) {
    store('attempts').put(rest, rest.id);
    store('attemptHistories').put(history, rest.id);
  }
}

/**
 * With a `view`, for one board, it throws a StaleError if the stored board isn't the one it came from,
 * or a GoneError if the board was deleted.
 */
export function saveBoards(drafts: Draft[], openId?: string, view?: View): Promise<void> {
  return writing(async (store, touch) => {
    for (const { puzzle } of drafts) {
      // A board from before syncing has no mark that could tell.
      if (view?.stored && (await done(store('puzzles').getKey(puzzle.id))) === undefined) {
        throw new GoneError(puzzle.id);
      }
      await touch(keyOf('puzzle', puzzle.id), 'content', view);
    }
    putBoards(store, drafts);
    if (openId) store('state').put(openId, 'open');
  });
}

/** Saves boards and marks together, so a restore can't stop halfway. */
export const saveImported = (drafts: Draft[], attempts: Attempt[]): Promise<void> =>
  writing(async (store, touch) => {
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
    for (const { puzzle } of drafts) {
      const key = keyOf('puzzle', puzzle.id);
      await touch(key);
      // Restoring a board that was deleted is meant, so the server shouldn't object.
      const entry = (await readEntry(store, key))!;
      if (entry.revision === 0)
        store('sync').put({ ...entry, revive: true } satisfies SyncEntry, key);
    }
    for (const { id } of attempts) await touch(keyOf('attempt', id));
    putBoards(store, drafts);
    putAttempts(store, attempts);
  });

/** Unreadable ones are left where they are and skipped. Page photos stay out, because they are large. */
export function loadAssets(): Promise<Assets> {
  return inTransaction('readonly', async (store) => {
    const objects: unknown[] = await done(store('customObjects').getAll());
    const pictures: Record<string, unknown> = {};
    for (const id of (await done(store('pictures').getAllKeys())).map(String)) {
      if (!isPageId(id)) pictures[id] = await done(store('pictures').get(id));
    }
    return readAssets(objects, pictures);
  });
}

/** These page photos, or all of them. Ones that aren't here are left out. */
export const loadPages = (ids?: string[]): Promise<Record<string, string>> =>
  inTransaction('readonly', async (store) => {
    const here = (await done(store('pictures').getAllKeys())).map(String);
    const pages: Record<string, unknown> = {};
    for (const id of here.filter((key) => (ids ? ids.includes(key) : isPageId(key)))) {
      pages[id] = await done(store('pictures').get(id));
    }
    return readAssets([], pages).pictures;
  });

/** Skips the ones that are here, because a picture never changes under its id. */
export const savePages = (pages: Record<string, string>): Promise<void> =>
  writing(async (store, touch) => {
    for (const [id, data] of Object.entries(pages)) {
      if ((await done(store('pictures').getKey(id))) !== undefined) continue;
      await touch(keyOf('picture', id));
      store('pictures').put(data, id);
    }
  });

export const saveAssets = ({ customObjects, pictures }: Assets): Promise<void> =>
  writing(async (store, touch) => {
    for (const object of customObjects) {
      await touch(keyOf('object', object.id));
      store('customObjects').put(object, object.id);
    }
    for (const [id, data] of Object.entries(pictures)) {
      await touch(keyOf('picture', id));
      store('pictures').put(data, id);
    }
  });

export const listPuzzles = () => inTransaction('readonly', readPuzzles);

/** Ids of a board's attempts, readable or not. */
export async function attemptIds(store: Stores, puzzleId: string): Promise<string[]> {
  const attempts = (await done(store('attempts').getAll())) as Attempt[];
  return attempts.filter((attempt) => attempt.puzzleId === puzzleId).map(({ id }) => id);
}

/** Takes the board and its attempts out of storage, and returns the ids of the attempts. */
export async function dropBoard(store: Stores, id: string): Promise<string[]> {
  const attempts = await attemptIds(store, id);
  store('puzzles').delete(id);
  store('histories').delete(id);
  // What Gemini answered about its pages.
  store('state').delete(`reading ${id}`);
  for (const attemptId of attempts) {
    store('attempts').delete(attemptId);
    store('attemptHistories').delete(attemptId);
  }
  return attempts;
}

/** Takes the board's attempts with it. */
export async function deleteBoard(id: string): Promise<void> {
  const key = keyOf('puzzle', id);
  await inTransaction('readwrite', async (store) => {
    const attempts = await dropBoard(store, id);
    const entry = await readEntry(store, key);
    // The server has to hear about it only if it may have the board.
    const isKnown = entry !== undefined && (entry.revision > 0 || entry.pushes !== undefined);
    if (isKnown) {
      const mark = crypto.randomUUID();
      store('sync').put(
        { ...entry, mark, waiting: 'content', deleted: true } satisfies SyncEntry,
        key,
      );
    } else store('sync').delete(key);
    for (const attemptId of attempts) {
      const attemptKey = keyOf('attempt', attemptId);
      if (!isKnown) {
        // Nothing would ever clear these notes away.
        store('sync').delete(attemptKey);
        continue;
      }
      const known = await readEntry(store, attemptKey);
      if (known) {
        store('sync').put(
          // A new mark, so marks still being saved in another tab can't bring it back.
          {
            ...known,
            mark: crypto.randomUUID(),
            waiting: false,
            deleted: id,
          } satisfies SyncEntry,
          attemptKey,
        );
      }
    }
  });
  for (const listener of listeners) listener([key]);
}

// --- Attempts -------------------------------------------------------------------------------------

/** True if two versions differ only in the timer. Quick, because steps are only ever added. */
async function onlyClock(store: Stores, attempt: Attempt): Promise<boolean> {
  const saved = (await done(store('attempts').get(attempt.id))) as Attempt | undefined;
  const old = (await done(store('attemptHistories').get(attempt.id))) as
    Attempt['history'] | undefined;
  if (!saved || !old) return false;
  const { history, elapsedSeconds, updatedAt, ...rest } = attempt;
  return (
    old.steps.length === history.steps.length &&
    old.current === history.current &&
    old.tip === history.tip &&
    sameData(old.labels, history.labels) &&
    sameData({ ...saved, elapsedSeconds, updatedAt }, { ...rest, elapsedSeconds, updatedAt })
  );
}

/**
 * With a `view`, for one attempt, it throws a StaleError like `saveBoards`, or a GoneError if the
 * attempt or its board was deleted.
 */
export const saveAttempts = (attempts: Attempt[], view?: View): Promise<void> =>
  writing(async (store, touch) => {
    for (const attempt of attempts) {
      if (view) {
        const here = await done(store('attempts').getKey(attempt.id));
        // A new board is always saved before its first marks, so a missing one was deleted.
        const board = await done(store('puzzles').getKey(attempt.puzzleId));
        if ((view.stored && here === undefined) || board === undefined) {
          throw new GoneError(attempt.id);
        }
      }
      const change = (await onlyClock(store, attempt)) ? 'clock' : 'content';
      await touch(keyOf('attempt', attempt.id), change, view);
    }
    putAttempts(store, attempts);
  });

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

/**
 * One player's attempts at one puzzle, the last one changed first. Unreadable ones are left alone and
 * counted.
 */
export function loadAttempts(
  puzzleId: string,
  player: string,
): Promise<{ attempts: Attempt[]; damaged: number }> {
  return inTransaction('readonly', async (store) => {
    const saved: unknown[] = await done(store('attempts').getAll());
    const attempts: Attempt[] = [];
    let damaged = 0;
    for (const item of saved as Attempt[]) {
      if (item.puzzleId !== puzzleId || playerOf(item) !== player) continue;
      const history: unknown = await done(store('attemptHistories').get(item.id));
      const parsed = attemptSchema.safeParse({ ...item, history });
      if (parsed.success) {
        const entry = await readEntry(store, keyOf('attempt', item.id));
        views.set(parsed.data, { mark: entry?.mark ?? '', stored: true });
        attempts.push(parsed.data);
      } else damaged++;
    }
    attempts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { attempts, damaged };
  });
}

/** Every attempt of one player, without its history and not checked. */
const attemptsOf = async (store: Stores, player: string) =>
  ((await done(store('attempts').getAll())) as Partial<Attempt>[]).filter(
    (attempt) => playerOf(attempt) === player,
  );

/** When this player last played each board, by puzzle id. */
export function listPlayed(player: string): Promise<Map<string, string>> {
  return inTransaction('readonly', async (store) => {
    const saved = await attemptsOf(store, player);
    const played = new Map<string, string>();
    for (const { puzzleId, updatedAt } of saved) {
      if (puzzleId && updatedAt && updatedAt > (played.get(puzzleId) ?? '')) {
        played.set(puzzleId, updatedAt);
      }
    }
    return played;
  });
}

export type Progress = 'in-progress' | 'finished';

/** How far this player got, by puzzle id. An attempt that was restarted doesn't count. */
export function listProgress(player: string): Promise<Map<string, Progress>> {
  return inTransaction('readonly', async (store) => {
    const saved = await attemptsOf(store, player);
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

/** The marks of the attempt each puzzle would open with for this player. Only for pictures. */
export function listMarks(player: string): Promise<Map<string, BoardState>> {
  return inTransaction('readonly', async (store) => {
    const saved = await attemptsOf(store, player);
    const latest = new Map<string, Partial<Attempt>>();
    for (const attempt of saved) {
      const { puzzleId, status, updatedAt = '' } = attempt;
      if (!puzzleId || status === 'abandoned') continue;
      if (updatedAt > (latest.get(puzzleId)?.updatedAt ?? '')) latest.set(puzzleId, attempt);
    }
    return new Map(
      [...latest].flatMap(([id, { board }]) => {
        const parsed = boardStateSchema.safeParse(board);
        return parsed.success ? [[id, parsed.data]] : [];
      }),
    );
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
  /** Called instead of failing when a newer version was stored in the meantime. */
  onStale: (item: T) => void = () => {},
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
      } catch (error) {
        if (error instanceof StaleError) {
          failed.delete(id);
          if (!(error instanceof GoneError)) onStale(item);
        } else failed.set(id, item);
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
      while (running) await running;
      if (failed.size === 0) return true;
      for (const [id, item] of failed) if (!waiting.has(id)) waiting.set(id, item);
      await (running ??= run());
      while (running) await running;
      return failed.size === 0;
    },
  };
}
