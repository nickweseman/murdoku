import { readDraft, type Draft } from '../model/draft.ts';

/**
 * Saves the board on this device. IndexedDB rather than localStorage, because it has room for long
 * undo histories now and for photos later.
 */
const DATABASE = 'murdoku-board';
const STORE = 'drafts';
const CURRENT = 'current';

let connection: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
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

async function put(key: string, value: unknown): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(STORE, 'readwrite');
    } catch (error) {
      connection = undefined;
      throw error;
    }
    transaction.objectStore(STORE).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export type LoadResult = { draft?: Draft; damaged: boolean };

export async function loadDraft(): Promise<LoadResult> {
  const db = await open();
  const saved = await new Promise<unknown>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(CURRENT);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (saved === undefined) return { damaged: false };
  const draft = readDraft(saved);
  // Set an unreadable board aside so the next save can't overwrite it.
  if (!draft) await put(`damaged-${new Date().toISOString()}`, saved);
  return { draft, damaged: !draft };
}

export const saveDraft = (draft: Draft): Promise<void> => put(CURRENT, draft);

/** Saves at once, one at a time. Changes made during a save are covered by a single later save. */
export function createSaver(
  save: (draft: Draft) => Promise<void>,
  onChange: (state: 'saving' | 'saved' | 'failed') => void,
) {
  let waiting: Draft | undefined;
  let busy = false;
  return async (draft: Draft) => {
    waiting = draft;
    if (busy) return;
    busy = true;
    onChange('saving');
    let ok = true;
    while (waiting) {
      const next = waiting;
      waiting = undefined;
      try {
        await save(next);
        ok = true;
      } catch {
        ok = false;
      }
    }
    busy = false;
    onChange(ok ? 'saved' : 'failed');
  };
}
