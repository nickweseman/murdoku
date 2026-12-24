import { beforeEach, describe, expect, it } from 'vitest';
import { deleteRecord, listChanges, pullRecord, pushRecord } from '../server/records.ts';
import {
  decodeRecord,
  encodeRecord,
  readDeletion,
  readPush,
  type Kind,
  type PushInfo,
  type StepPart,
} from '../server/wire.ts';
import { testDatabase } from './database.ts';
import { createAttempt } from '../src/model/attempt.ts';
import { createPuzzle, type Puzzle } from '../src/model/puzzle.ts';

let db: ReturnType<typeof testDatabase>;
let pushes = 0;
beforeEach(() => {
  db = testDatabase();
});

const part = (start: number, ...names: string[]): StepPart => ({
  start,
  count: names.length,
  steps: JSON.stringify(names),
});

function push<T extends { id: string }>(
  record: T,
  info: Partial<PushInfo> = {},
  parts: StepPart[] = [],
  kind: Kind = 'puzzle',
) {
  const last = parts.at(-1);
  const whole: PushInfo = {
    pushId: `push-${++pushes}`,
    base: 0,
    stepCount: last ? last.start + last.count : 0,
    reset: false,
    revive: false,
    ...info,
  };
  return pushRecord(db, kind, record.id, whole, {
    doc: JSON.stringify(record),
    head: '{"current":null}',
    parts,
  });
}
const pull = (id: string, steps = 0, generation: string | null = null, kind: Kind = 'puzzle') =>
  pullRecord(db, kind, id, { steps, generation });
const stepsOf = (found: Awaited<ReturnType<typeof pull>>) =>
  found!.body.parts.flatMap((p) => JSON.parse(p.steps) as string[]);
const renamed = (puzzle: Puzzle, title: string): Puzzle => ({ ...puzzle, title });

describe('sending a record', () => {
  it('goes from one device to another, sending only new steps', async () => {
    const board = { ...createPuzzle(), title: 'Zoo', source: { book: 'Volume 1' }, archived: true };
    expect(await push(board, {}, [part(0, 'a', 'b')])).toMatchObject({ revision: 1 });
    expect(db.raw.prepare('SELECT title, book, archived FROM puzzles').get()).toEqual(
      Object.assign(Object.create(null), { title: 'Zoo', book: 'Volume 1', archived: 1 }),
    );
    const first = await pull(board.id);
    expect(JSON.parse(first!.body.doc)).toEqual(board);
    expect(stepsOf(first)).toEqual(['a', 'b']);

    const next = renamed(board, 'Zoo 2');
    expect(await push(next, { base: 1 }, [part(2, 'c')])).toMatchObject({ revision: 2 });
    expect(db.raw.prepare('SELECT title FROM puzzles').get()!.title).toBe('Zoo 2');
    const second = await pull(board.id, 2, first!.info.generation);
    expect(second!.info).toMatchObject({ revision: 2, stepCount: 3 });
    expect(stepsOf(second)).toEqual(['c']);
    expect(stepsOf(await pull(board.id))).toEqual(['a', 'b', 'c']);
  });

  it('refuses a change made on an older copy and keeps the newer one', async () => {
    const board = createPuzzle();
    await push(board, {}, [part(0, 'a')]);
    await push(renamed(board, 'Phone'), { base: 1 }, [part(1, 'phone')]);
    const late = await push(renamed(board, 'Computer'), { base: 1 }, [part(1, 'computer')]);
    expect(late).toMatchObject({ state: 'changed', revision: 2 });
    const now = await pull(board.id);
    expect(JSON.parse(now!.body.doc).title).toBe('Phone');
    expect(stepsOf(now)).toEqual(['a', 'phone']);
    expect(await push(board)).toMatchObject({ state: 'changed', revision: 2 });
  });

  it('saves once when the answer got lost and the device tries again', async () => {
    const board = createPuzzle();
    const create = { pushId: 'same-1' };
    const first = await push(board, create, [part(0, 'a')]);
    expect(await push(board, create, [part(0, 'a')])).toEqual(first);
    const change = { pushId: 'same-2', base: 1 };
    const second = await push(renamed(board, 'X'), change, [part(1, 'b')]);
    expect(await push(renamed(board, 'X'), change, [part(1, 'b')])).toEqual(second);
    const found = await pull(board.id);
    expect(found!.info.revision).toBe(2);
    expect(stepsOf(found)).toEqual(['a', 'b']);
  });

  it('replaces a history, and other devices then get all of it', async () => {
    const board = createPuzzle();
    await push(board, {}, [part(0, 'a', 'b')]);
    const { generation } = (await pull(board.id))!.info;
    const bad = await push(board, { base: 1 }, [part(1, 'z')]);
    expect(bad).toEqual({ state: 'steps-differ' });
    await push(board, { base: 1, reset: true }, [part(0, 'new')]);
    expect(stepsOf(await pull(board.id, 2, generation))).toEqual(['new']);
  });

  it('changes nothing when part of it is damaged', async () => {
    const board = createPuzzle();
    await push(board, {}, [part(0, 'a')]);
    const before = await listChanges(db, 0);
    const damaged = { start: 1, count: 1, steps: '[oops' };
    await expect(push(renamed(board, 'X'), { base: 1 }, [damaged])).rejects.toThrow(/constraint/i);
    expect(await listChanges(db, 0)).toEqual(before);
    expect(JSON.parse((await pull(board.id))!.body.doc).title).toBe('');
  });

  it('refuses a record sent under another id', async () => {
    const board = createPuzzle();
    const info = { pushId: 'p', base: 0, stepCount: 0, reset: false, revive: false };
    const body = { doc: JSON.stringify(board), head: '{}', parts: [] };
    expect(await pushRecord(db, 'puzzle', 'other', info, body)).toBeUndefined();
    expect(await pull('other')).toBeUndefined();
  });
});

describe('attempts and objects', () => {
  it('waits for the board of an attempt', async () => {
    const board = createPuzzle();
    const attempt = createAttempt(board);
    expect(await push(attempt, {}, [], 'attempt')).toEqual({ state: 'no-board' });
    await push(board);
    expect(await push(attempt, {}, [part(0, 'x')], 'attempt')).toMatchObject({ state: 'saved' });
    expect(stepsOf(await pull(attempt.id, 0, null, 'attempt'))).toEqual(['x']);
  });

  it('keeps objects without a history', async () => {
    const robot = { id: 'robot', name: 'Robot' };
    await push(robot, {}, [], 'object');
    await push({ ...robot, name: 'Big robot' }, { base: 1 }, [], 'object');
    const found = await pull('robot', 0, null, 'object');
    expect(found!.info).toMatchObject({ revision: 2, stepCount: 0 });
    expect(JSON.parse(found!.body.doc).name).toBe('Big robot');
  });
});

describe('deleting', () => {
  it('takes the attempts and steps along and tells other devices', async () => {
    const board = createPuzzle();
    const attempt = createAttempt(board);
    await push(board, {}, [part(0, 'a')]);
    await push(attempt, {}, [part(0, 'x')], 'attempt');
    const seen = (await listChanges(db, 0)).change;
    const removal = { pushId: 'del', base: 1 };
    expect(await deleteRecord(db, 'puzzle', board.id, removal)).toMatchObject({ state: 'saved' });
    expect(await deleteRecord(db, 'puzzle', board.id, removal)).toMatchObject({ state: 'saved' });
    const news = await listChanges(db, seen);
    expect(news.records).toEqual([]);
    expect(news.deleted.map(({ id }) => id)).toEqual([board.id]);
    expect(await pull(attempt.id, 0, null, 'attempt')).toBeUndefined();
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM puzzle_steps').get()!.n).toBe(0);
  });

  it('doesn’t delete work it hasn’t seen, and can bring a board back', async () => {
    const board = createPuzzle();
    await push(board);
    await push(renamed(board, 'Newer'), { base: 1 });
    const stale = await deleteRecord(db, 'puzzle', board.id, { pushId: 'd1', base: 1 });
    expect(stale).toMatchObject({ state: 'changed', revision: 2 });
    await deleteRecord(db, 'puzzle', board.id, { pushId: 'd2', base: 2 });
    expect(await push(renamed(board, 'Kept'), { base: 2 })).toEqual({ state: 'deleted' });
    expect(await push(renamed(board, 'Kept'))).toEqual({ state: 'deleted' });
    expect(await push(renamed(board, 'Kept'), { revive: true })).toMatchObject({
      state: 'saved',
      revision: 3,
    });
    expect((await listChanges(db, 0)).deleted).toEqual([]);
    expect(await push(createPuzzle(), { base: 4 })).toEqual({ state: 'missing' });
  });
});

describe('deleting a board with marks', () => {
  it('keeps it when marks changed after the device looked', async () => {
    const [board, other] = [createPuzzle(), createPuzzle()];
    const attempt = createAttempt(board);
    await push(board);
    await push(other);
    await push(attempt, {}, [], 'attempt');
    const since = (await listChanges(db, 0)).change;
    await push(createAttempt(other), {}, [], 'attempt');
    await push(attempt, { base: 1 }, [], 'attempt');
    const removal = { pushId: 'd1', base: 1, since };
    expect(await deleteRecord(db, 'puzzle', board.id, removal)).toEqual({
      state: 'changed',
      revision: 1,
      pushId: null,
    });
    expect(await pull(attempt.id, 0, null, 'attempt')).toBeDefined();
    expect((await listChanges(db, 0)).deleted).toEqual([]);
    const later = { pushId: 'd2', base: 1, since: (await listChanges(db, 0)).change };
    expect(await deleteRecord(db, 'puzzle', board.id, later)).toMatchObject({ state: 'saved' });
    expect(await pull(attempt.id, 0, null, 'attempt')).toBeUndefined();
  });
});

describe('list of changes', () => {
  it('gives only what is new', async () => {
    const [a, b] = [createPuzzle(), createPuzzle()];
    await push(a);
    const first = await listChanges(db, 0);
    expect(first.records).toEqual([{ kind: 'puzzle', id: a.id, revision: 1 }]);
    await push(b);
    const second = await listChanges(db, first.change);
    expect(second.records.map(({ id }) => id)).toEqual([b.id]);
    expect(second.epoch).toBe(first.epoch);
    expect((await listChanges(db, second.change)).records).toEqual([]);
  });
});

describe('the lines a record travels as', () => {
  it('come back as they were, line breaks in text included', () => {
    const body = {
      doc: JSON.stringify({ note: 'one\ntwo\u2028three' }),
      head: '{}',
      parts: [part(0, 'a'), part(1, 'b')],
    };
    const { info, body: read } = decodeRecord(encodeRecord({ base: 3 }, body))!;
    expect(info.base).toBe(3);
    expect(read).toEqual(body);
  });

  it('are refused when they don’t fit together', () => {
    const body = { doc: '{}', head: '{}', parts: [part(0, 'a')] };
    const text = encodeRecord({}, body);
    expect(decodeRecord(text.split('\n').slice(0, 3).join('\n'))).toBeUndefined();
    expect(decodeRecord('nope')).toBeUndefined();
    expect(decodeRecord('null\n{}\n{}')).toBeUndefined();
    const info = { pushId: 'p', base: 0, stepCount: 1 };
    expect(readPush(info, [part(0, 'a')])).toBeDefined();
    expect(readPush(info, [part(1, 'a')])).toBeUndefined();
    expect(readPush({ ...info, stepCount: 5 }, [part(0, 'a')])).toBeUndefined();
    expect(readPush({ ...info, pushId: 'a b' }, [part(0, 'a')])).toBeUndefined();
  });
});

describe('the address for deleting', () => {
  const read = (query: string) => readDeletion(new URLSearchParams(query));

  it('needs the revision that is being deleted', () => {
    for (const base of ['', '&base=', '&base=-1', '&base=1.5', '&base=x']) {
      expect(read(`push=p1${base}`)).toBeUndefined();
    }
    expect(read('base=1')).toBeUndefined();
    // An upload whose answer got lost leaves the device at 0.
    expect(read('push=p1&base=0')).toEqual({ pushId: 'p1', base: 0 });
    expect(read('push=p1&base=12')).toEqual({ pushId: 'p1', base: 12 });
    expect(read('push=p1&base=12&since=40')).toEqual({ pushId: 'p1', base: 12, since: 40 });
    expect(read('push=p1&base=12&since=')).toBeUndefined();
  });
});
