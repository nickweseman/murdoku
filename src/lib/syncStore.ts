import { pagesOf } from '../model/tracing.ts';
import { attemptSchema, type Attempt } from '../model/attempt.ts';
import { customObjectSchema, type CustomObject } from '../model/customObjects.ts';
import type { Draft } from '../model/draft.ts';

import { asEarlier } from '../model/library.ts';
import {
  attemptIds,
  done,
  dropBoard,
  inTransaction,
  keyOf,
  NEW_ENTRY,
  putAttempts,
  putBoards,
  readBoard,
  readEntry,
  type RecordKind,
  type Stores,
  type SyncEntry,
} from './draftStore.ts';

/** This device's side of syncing: what is waiting, and taking in what the server has. */

/** Where this device is in the server's list of changes. */
export interface Cursor {
  since: number;
  epoch: string;
  /** The build that read them. A newer one looks again, in case it can read more. */
  build: string;
  /** Records that this build couldn't read, by key. */
  unread?: string[];
}

export const readCursor = () =>
  inTransaction(
    'readonly',
    async (store) => (await done(store('state').get('cursor'))) as Cursor | undefined,
  );
export const saveCursor = (cursor: Cursor) =>
  inTransaction('readwrite', async (store) => void store('state').put(cursor, 'cursor'));

/** Forgets what the server had, so everything is compared again. */
export const forgetServer = () =>
  inTransaction('readwrite', async (store) => {
    const entries = (await done(store('sync').getAll())) as SyncEntry[];
    for (const [i, key] of (await done(store('sync').getAllKeys())).entries()) {
      const entry = entries[i]!;
      if (entry.deleted) store('sync').delete(key);
      else store('sync').put({ ...NEW_ENTRY, mark: entry.mark } satisfies SyncEntry, key);
    }
    store('state').delete('cursor');
  });

export interface Waiting {
  key: string;
  kind: RecordKind;
  id: string;
  entry: SyncEntry;
  /** For an attempt: its board. */
  board?: string;
}

/** Changes the server doesn't have, in the order to send them: an attempt needs its board first. */
export const listWaiting = () =>
  inTransaction('readonly', async (store) => {
    const keys = await done(store('sync').getAllKeys());
    const values = (await done(store('sync').getAll())) as SyncEntry[];
    const entries = new Map(keys.map((key, i) => [String(key), values[i]!]));
    const waiting: Waiting[] = [];
    const add = (kind: RecordKind, id: string, board?: string) => {
      const key = keyOf(kind, id);
      const entry = entries.get(key) ?? NEW_ENTRY;
      if (entry.waiting) waiting.push({ key, kind, id, entry, ...(board && { board }) });
    };
    for (const id of await done(store('pictures').getAllKeys())) add('picture', String(id));
    for (const id of await done(store('customObjects').getAllKeys())) add('object', String(id));
    const boards = new Set((await done(store('puzzles').getAllKeys())).map(String));
    for (const id of boards) add('puzzle', id);
    for (const { id, puzzleId } of (await done(store('attempts').getAll())) as Attempt[]) {
      // Marks whose board was never saved have nowhere to go.
      if (boards.has(puzzleId)) add('attempt', id, puzzleId);
    }
    for (const [key, entry] of entries) {
      if (entry.deleted === true && entry.waiting) {
        waiting.push({ key, kind: 'puzzle', id: key.slice('puzzle:'.length), entry });
      }
    }
    return waiting;
  });

export type LocalRecord =
  | { kind: 'puzzle'; value: Draft }
  | { kind: 'attempt'; value: Attempt }
  | { kind: 'object'; value: CustomObject };
export type SyncedKind = LocalRecord['kind'];

async function read(store: Stores, kind: SyncedKind, id: string): Promise<LocalRecord | undefined> {
  if (kind === 'puzzle') {
    const { draft } = await readBoard(store, id);
    return draft && { kind, value: draft };
  }
  if (kind === 'attempt') {
    const saved: unknown = await done(store('attempts').get(id));
    if (!saved) return undefined;
    const history: unknown = await done(store('attemptHistories').get(id));
    const parsed = attemptSchema.safeParse({ ...saved, history });
    return parsed.success ? { kind, value: parsed.data } : undefined;
  }
  const parsed = customObjectSchema.safeParse(await done(store('customObjects').get(id)));
  return parsed.success ? { kind, value: parsed.data } : undefined;
}

function put(store: Stores, record: LocalRecord): void {
  if (record.kind === 'puzzle') putBoards(store, [record.value]);
  else if (record.kind === 'attempt') putAttempts(store, [record.value]);
  else store('customObjects').put(record.value, record.value.id);
}

const exists = async (store: Stores, kind: SyncedKind, id: string) => {
  const name = { puzzle: 'puzzles', attempt: 'attempts', object: 'customObjects' } as const;
  return (await done(store(name[kind]).getKey(id))) !== undefined;
};

/** `record` is missing when it isn't here or can't be read. */
export const readRecord = (kind: SyncedKind, id: string) =>
  inTransaction('readonly', async (store) => ({
    record: await read(store, kind, id),
    exists: await exists(store, kind, id),
    entry: await readEntry(store, keyOf(kind, id)),
  }));

export const entryOf = (key: string) => inTransaction('readonly', (store) => readEntry(store, key));

export const readPicture = (id: string) =>
  inTransaction('readonly', async (store) => (await done(store('pictures').get(id))) as unknown);

/** Pictures that boards here point to and that aren't here. */
export const missingPictures = () =>
  inTransaction('readonly', async (store) => {
    const here = new Set((await done(store('pictures').getAllKeys())).map(String));
    const boards = (await done(store('puzzles').getAll())) as Partial<Draft['puzzle']>[];
    const portraits = boards.flatMap((board) =>
      (board.people ?? []).flatMap(({ portrait }) =>
        portrait?.kind === 'picture' ? portrait.pictureId : [],
      ),
    );
    return [...new Set([...portraits, ...pagesOf(boards)])].filter((id) => !here.has(id));
  });

export const putPicture = (id: string, data: string) =>
  inTransaction('readwrite', async (store) => {
    store('pictures').put(data, id);
    store('sync').put(
      { ...NEW_ENTRY, waiting: false, revision: 1 } satisfies SyncEntry,
      keyOf('picture', id),
    );
  });

/** Changes what is known about a record on the server, and nothing else. */
export const updateEntry = (key: string, change: (entry: SyncEntry) => SyncEntry) =>
  inTransaction('readwrite', async (store) => {
    store('sync').put(change((await readEntry(store, key)) ?? NEW_ENTRY), key);
  });

/**
 * Remembers an upload before it is sent, in case its answer gets lost. False when the record was
 * deleted in the meantime: a deleted board that was never sent must not get a note again.
 */
export const noteUpload = (
  kind: SyncedKind,
  id: string,
  upload: NonNullable<SyncEntry['pushes']>[number],
) =>
  inTransaction('readwrite', async (store) => {
    const key = keyOf(kind, id);
    const entry = (await readEntry(store, key)) ?? NEW_ENTRY;
    if (entry.deleted || !(await exists(store, kind, id))) return false;
    const pushes = entry.pushes ?? [];
    if (!pushes.some((push) => push.id === upload.id)) {
      store('sync').put({ ...entry, pushes: [...pushes.slice(-4), upload] }, key);
    }
    return true;
  });

/** What the server has now, after it took a change or sent a record. */
export type ServerState = Pick<SyncEntry, 'revision' | 'steps' | 'lastStep' | 'generation'>;

/** The server has the version with this mark. Anything done since then is still waiting. */
export const confirmSaved = (key: string, mark: string, server: ServerState) =>
  updateEntry(key, ({ pushes: _, revive: __, ...entry }) => ({
    ...entry,
    ...server,
    waiting: entry.mark === mark ? false : entry.waiting,
  }));

/**
 * Puts the server's version in place, unless something was changed here since `mark` was read.
 * `waiting` when it still has to be sent, because the longer time was kept.
 */
export const takeRecord = (
  record: LocalRecord,
  server: ServerState,
  mark: string | undefined,
  waiting: SyncEntry['waiting'] = false,
): Promise<'saved' | 'stale' | 'deleted'> =>
  inTransaction('readwrite', async (store) => {
    const key = keyOf(record.kind, idOf(record));
    const entry = await readEntry(store, key);
    if ((entry?.mark ?? '') !== (mark ?? '')) return 'stale';
    // Without an entry it was never compared, unless there is nothing here at all.
    if (mark === undefined && (await exists(store, record.kind, idOf(record)))) return 'stale';
    // The board may have been deleted here while the attempt was being fetched.
    if (record.kind === 'attempt') {
      const board = await readEntry(store, keyOf('puzzle', record.value.puzzleId));
      if (board?.deleted) return 'deleted';
    }
    put(store, record);
    store('sync').put({ ...server, mark: crypto.randomUUID(), waiting } satisfies SyncEntry, key);
    return 'saved';
  });

export const idOf = (record: LocalRecord) =>
  record.kind === 'puzzle' ? record.value.puzzle.id : record.value.id;

/** Deletes a board that was deleted elsewhere, unless there is work here the server never got. */
export const deleteQuietly = (id: string) =>
  inTransaction('readwrite', async (store) => {
    const key = keyOf('puzzle', id);
    if (!(await exists(store, 'puzzle', id))) {
      await forgetBoard(store, id);
      return false;
    }
    const ids = await attemptIds(store, id);
    const entries = [
      await readEntry(store, key),
      ...(await Promise.all(ids.map((item) => readEntry(store, keyOf('attempt', item))))),
    ];
    if (entries.some((entry) => !entry || entry.waiting === 'content')) return false;
    await dropAll(store, id);
    return true;
  });

async function dropAll(store: Stores, id: string): Promise<void> {
  const ids = await dropBoard(store, id);
  store('sync').delete(keyOf('puzzle', id));
  for (const item of ids) store('sync').delete(keyOf('attempt', item));
}

/** Removes the notes about a deleted board and its attempts. */
async function forgetBoard(store: Stores, id: string): Promise<void> {
  const keys = await done(store('sync').getAllKeys());
  const entries = (await done(store('sync').getAll())) as SyncEntry[];
  keys.forEach((key, i) => {
    if (key === keyOf('puzzle', id) || entries[i]!.deleted === id) store('sync').delete(key);
  });
}

export const confirmDeleted = (id: string) =>
  inTransaction('readwrite', (store) => forgetBoard(store, id));

// --- The player's choice between two copies -------------------------------------------------------

const waitingAsNew = (): SyncEntry => ({ ...NEW_ENTRY, mark: crypto.randomUUID() });

function saveCopy(store: Stores, record: LocalRecord): void {
  put(store, record);
  store('sync').put(waitingAsNew(), keyOf(record.kind, idOf(record)));
}

/** The copy of a board that wasn't picked, kept in the archive. */
function archivedCopy({ puzzle, history }: Draft): Draft {
  const title = `${puzzle.title || 'Untitled board'} (other copy)`.slice(0, 200);
  return { puzzle: { ...puzzle, id: crypto.randomUUID(), title, archived: true }, history };
}

/** Both devices changed it. The copy that isn't picked is kept beside it. */
export const chooseCopy = (remote: LocalRecord, server: ServerState, keep: 'mine' | 'theirs') =>
  inTransaction('readwrite', async (store) => {
    const id = idOf(remote);
    const key = keyOf(remote.kind, id);
    // Read again, because the player may have gone on since the question came up.
    const mine = await read(store, remote.kind, id);
    const entry = (await readEntry(store, key)) ?? NEW_ENTRY;
    const [kept, other] = keep === 'mine' && mine ? [mine, remote] : [remote, mine];
    if (other?.kind === 'puzzle')
      saveCopy(store, { kind: 'puzzle', value: archivedCopy(other.value) });
    if (other?.kind === 'attempt' && kept.kind === 'attempt') {
      saveCopy(store, { kind: 'attempt', value: asEarlier(other.value, kept.value) });
    }
    if (kept === mine) {
      const { pushes: _, ...rest } = entry;
      store('sync').put(
        { ...rest, waiting: 'content', revision: server.revision, steps: -1 } satisfies SyncEntry,
        key,
      );
    } else {
      put(store, remote);
      const mark = crypto.randomUUID();
      store('sync').put({ ...server, mark, waiting: false } satisfies SyncEntry, key);
    }
  });

/** The board was deleted elsewhere and changed here. */
export const chooseDeletedThere = (id: string, keep: 'board' | 'nothing') =>
  inTransaction('readwrite', async (store) => {
    if (keep === 'nothing') return dropAll(store, id);
    const revived = async (key: string, revive: boolean) => {
      const { mark } = (await readEntry(store, key)) ?? NEW_ENTRY;
      store('sync').put({ ...NEW_ENTRY, mark, ...(revive && { revive }) } satisfies SyncEntry, key);
    };
    await revived(keyOf('puzzle', id), true);
    for (const item of await attemptIds(store, id)) await revived(keyOf('attempt', item), false);
  });

/** The board was deleted here and changed elsewhere. Keeping it reads everything again. */
export const chooseDeletedHere = (id: string, revision: number, keep: 'board' | 'nothing') =>
  inTransaction('readwrite', async (store) => {
    const key = keyOf('puzzle', id);
    if (keep === 'board') {
      await forgetBoard(store, id);
      const cursor = (await done(store('state').get('cursor'))) as Cursor | undefined;
      if (cursor) store('state').put({ ...cursor, since: 0 }, 'cursor');
      return;
    }
    const entry = (await readEntry(store, key)) ?? NEW_ENTRY;
    store('sync').put(
      { ...entry, revision, waiting: 'content', deleted: true, sure: true } satisfies SyncEntry,
      key,
    );
  });
