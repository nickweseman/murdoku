import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listPlayers } from '../server/players.ts';
import { fetchPlayers } from '../src/lib/players.ts';
import { attemptSchema, createAttempt, emptyBoard } from '../src/model/attempt.ts';
import { createDraft } from '../src/model/draft.ts';
import { asEarlier } from '../src/model/library.ts';
import { playerOf, readPlayers, UNNAMED } from '../src/model/players.ts';
import { FIRST_PLAYER } from '../src/model/puzzle.ts';
import { play, restart } from '../src/model/session.ts';
import { testDatabase } from './database.ts';

const SECOND = 'player-2';
const names = [
  { id: SECOND, name: 'Ada' },
  { id: FIRST_PLAYER, name: 'Bo' },
];

describe('whose marks they are', () => {
  it('gives marks without a player to the first one', () => {
    const old = createAttempt({ id: 'p' });
    expect(old).not.toHaveProperty('player');
    expect(playerOf(old)).toBe(FIRST_PLAYER);
    expect(createAttempt({ id: 'p' }, undefined, FIRST_PLAYER)).not.toHaveProperty('player');
  });

  it('keeps the player when starting over and when setting a copy aside', () => {
    const attempt = createAttempt({ id: 'p' }, undefined, SECOND);
    expect(attemptSchema.parse(attempt).player).toBe(SECOND);
    const { old, fresh } = restart(attempt);
    expect([old, fresh, asEarlier(old, fresh)].map(playerOf)).toEqual([SECOND, SECOND, SECOND]);
  });
});

describe('marks on this device', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    vi.resetModules();
  });

  it('keeps two players on one board apart', async () => {
    const store = await import('../src/lib/draftStore.ts');
    const draft = createDraft();
    const { id } = draft.puzzle;
    await store.saveBoards([draft]);
    const board = { ...emptyBoard(), margins: { g: { rows: { '0': 'mine' }, columns: {} } } };
    const first = play(createAttempt({ id }), board, 'Wrote mine');
    const second = {
      ...createAttempt({ id }, new Date(Date.now() + 1000), SECOND),
      status: 'finished' as const,
    };
    await store.saveAttempts([first, second]);

    expect((await store.loadAttempts(id, FIRST_PLAYER)).attempts).toEqual([first]);
    expect((await store.loadAttempts(id, SECOND)).attempts).toEqual([second]);
    expect((await store.listProgress(FIRST_PLAYER)).get(id)).toBe('in-progress');
    expect((await store.listProgress(SECOND)).get(id)).toBe('finished');
    expect((await store.listPlayed(FIRST_PLAYER)).get(id)).toBe(first.updatedAt);
    expect((await store.listPlayed(SECOND)).get(id)).toBe(second.updatedAt);
    expect((await store.listMarks(FIRST_PLAYER)).get(id)).toEqual(board);
    expect((await store.listMarks(SECOND)).get(id)).toEqual(emptyBoard());
    // The export carries both.
    expect((await store.loadEverything()).attempts).toHaveLength(2);
  });
});

describe('the names', () => {
  it('refuses a list that would leave the older marks to nobody', () => {
    expect(readPlayers(UNNAMED)).toEqual(UNNAMED);
    expect(readPlayers(names)).toEqual(names);
    expect(readPlayers([names[0]])).toBeUndefined();
    expect(readPlayers([names[1], names[1]])).toBeUndefined();
    expect(readPlayers(null)).toBeUndefined();
  });

  it('come from the settings table', async () => {
    const db = testDatabase();
    const ask = () => fetchPlayers(async () => Response.json(await listPlayers(db)));
    expect(await ask()).toBeUndefined();
    db.raw
      .prepare("INSERT INTO settings (key, value, updated_at) VALUES ('players', ?, 'now')")
      .run(JSON.stringify(names));
    expect(await ask()).toEqual(names);
  });

  it('are left as they were when signed out or offline', async () => {
    expect(await fetchPlayers(async () => new Response('', { status: 401 }))).toBeUndefined();
    expect(await fetchPlayers(() => Promise.reject(new Error('offline')))).toBeUndefined();
  });
});
