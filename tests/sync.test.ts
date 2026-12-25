import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteRecord, listChanges, pullRecord, pushRecord } from '../server/records.ts';
import { decodeRecord, encodeRecord, readPush, type Kind } from '../server/wire.ts';
import type { SyncApi } from '../src/lib/syncApi.ts';
import type { Question } from '../src/lib/sync.ts';
import { createAttempt, type Attempt } from '../src/model/attempt.ts';
import type { CustomObject } from '../src/model/customObjects.ts';
import {
  commit,
  commitPuzzle,
  createDraft,
  currentGrid,
  undo,
  type Draft,
} from '../src/model/draft.ts';
import { addObject } from '../src/model/objects.ts';
import { addPages, newPageId } from '../src/model/tracing.ts';
import { annotate, play, undoPlay } from '../src/model/session.ts';
import { testDatabase } from './database.ts';

/** One server, through the same lines of text that really travel. */
function testServer() {
  const db = testDatabase();
  const pictures = new Map<string, string>();
  const requests: string[] = [];
  /** `before` fails without reaching the server; `after` loses the answer. */
  let fault: { at: string; when: 'before' | 'after' } | undefined;
  const { SyncError } = errors;
  async function request<T>(name: string, work: () => Promise<T>): Promise<T> {
    requests.push(name);
    const hit = fault?.at === name.split(' ')[0] ? fault : undefined;
    if (hit) fault = undefined;
    if (hit?.when === 'before') throw new SyncError('offline');
    const result = await work();
    if (hit) throw new SyncError('offline');
    return structuredClone(result);
  }
  const api: SyncApi = {
    changes: (since) => request('changes', () => listChanges(db, since)),
    pull: (kind, id, have = { steps: 0, generation: null }) =>
      request(`pull ${kind}`, async () => {
        const found = await pullRecord(db, kind, id, have);
        if (!found) return undefined;
        const lines = decodeRecord(encodeRecord(found.info, found.body))!;
        return { info: lines.info as never, body: lines.body };
      }),
    push: (kind, id, info, body) =>
      request(`push ${kind} ${body.parts.reduce((n, part) => n + part.count, 0)}`, async () => {
        const lines = decodeRecord(encodeRecord(info, body))!;
        const push = readPush(lines.info, lines.body.parts);
        const answer = push && (await pushRecord(db, kind, id, push, lines.body));
        if (!answer) throw new SyncError('refused');
        return answer;
      }),
    remove: (kind, id, pushId, base, since) =>
      request(`remove ${kind}`, () => deleteRecord(db, kind, id, { pushId, base, since })),
    putPicture: (id, data) => request('put-picture', async () => void pictures.set(id, data)),
    getPicture: (id) => request('get-picture', async () => pictures.get(id)),
  };
  return {
    api,
    db,
    requests,
    fail: (at: string, when: 'before' | 'after') => void (fault = { at, when }),
  };
}

let errors: typeof import('../src/lib/syncApi.ts');
let server: ReturnType<typeof testServer>;

/** A device with its own storage. Each gets its own copy of the app's modules. */
async function testDevice(build = 'one', storage = new IDBFactory()) {
  vi.resetModules();
  // Every device has to throw the same kind of error as the server.
  vi.doMock('../src/lib/syncApi.ts', () => errors);
  const store = await import('../src/lib/draftStore.ts');
  const { createSync } = await import('../src/lib/sync.ts');
  const sides = await import('../src/lib/syncStore.ts');
  const sync = createSync(server.api, build);
  const here = <T>(work: () => Promise<T>) => {
    globalThis.indexedDB = storage;
    return work();
  };
  return {
    storage,
    store,
    sides,
    save: (...drafts: Draft[]) => here(() => store.saveBoards(drafts)),
    mark: (...attempts: Attempt[]) => here(() => store.saveAttempts(attempts)),
    remove: (id: string) => here(() => store.deleteBoard(id)),
    everything: () => here(() => store.loadEverything()),
    board: async (id: string) => (await here(() => store.loadBoard(id))).draft,
    attempts: async (id: string) => (await here(() => store.loadAttempts(id, 'player-1'))).attempts,
    waiting: () => here(() => sync.waiting()),
    run: () =>
      here(async () => {
        await sync.run();
        return sync.takeResult();
      }),
    questions: () => sync.questions(),
    answer: (question: Question, choice: 'mine' | 'theirs') =>
      here(() => sync.answer(question, choice)),
    here,
  };
}
type Device = Awaited<ReturnType<typeof testDevice>>;

let a: Device;
let b: Device;
beforeEach(async () => {
  errors = await vi.importActual<typeof import('../src/lib/syncApi.ts')>('../src/lib/syncApi.ts');
  server = testServer();
  a = await testDevice();
  b = await testDevice();
});

const withBox = (draft: Draft, square: string) =>
  commit(draft, addObject(currentGrid(draft), 'box', [square], `box-${square.replace(',', '-')}`));
const titled = (draft: Draft, title: string) => commitPuzzle(draft, { ...draft.puzzle, title });
const cross = (attempt: Attempt, square: string) =>
  play(
    attempt,
    {
      ...attempt.board,
      marks: { g: { ...attempt.board.marks.g, [square]: { owners: {}, x: true, symbols: [] } } },
    },
    `X on ${square}`,
  );

/** A board with marks that both devices have. */
async function shared() {
  const draft = withBox(titled(createDraft(), 'Zoo'), '0,0');
  const attempt = cross(createAttempt(draft.puzzle), '1,1');
  await a.save(draft);
  await a.mark(attempt);
  await a.run();
  await b.run();
  return { draft, attempt, id: draft.puzzle.id };
}

const sameEverywhere = async () => {
  const sorted = async (device: Device) => {
    const { drafts, attempts } = await device.everything();
    return {
      drafts: drafts.sort((x, y) => x.puzzle.id.localeCompare(y.puzzle.id)),
      attempts: attempts.sort((x, y) => x.id.localeCompare(y.id)),
    };
  };
  expect(await sorted(a)).toEqual(await sorted(b));
  expect([await a.waiting(), await b.waiting()]).toEqual([0, 0]);
};

describe('moving work between devices', () => {
  it('brings boards, marks and undo steps, and then sends only what is new', async () => {
    const { draft, attempt, id } = await shared();
    expect(await b.board(id)).toEqual(draft);
    expect(await b.attempts(id)).toEqual([attempt]);
    server.requests.length = 0;
    await b.save(withBox((await b.board(id))!, '2,2'));
    await b.mark(cross((await b.attempts(id))[0]!, '3,3'));
    await b.run();
    expect(server.requests).toEqual(['changes', 'push puzzle 1', 'push attempt 1']);
    expect((await a.run()).changed).toHaveLength(2);
    await sameEverywhere();
    expect(currentGrid(undo((await a.board(id))!)).objects).toHaveLength(1);
    server.requests.length = 0;
    await a.run();
    await b.run();
    expect(server.requests).toEqual(['changes', 'changes']);
  });

  it('carries an undo, which adds no steps', async () => {
    const { attempt, id } = await shared();
    await a.mark(undoPlay(attempt));
    await a.run();
    await b.run();
    expect((await b.attempts(id))[0]!.board.marks).toEqual({});
    await sameEverywhere();
  });

  it('sends a long history in parts', async () => {
    const draft = createDraft();
    let attempt = createAttempt(draft.puzzle);
    for (let i = 0; i < 40; i++) {
      attempt = annotate(cross(attempt, `1,${i}`), {});
      attempt.history.steps.at(-1)!.changes.push({ path: ['x'], after: 'y'.repeat(30_000) });
    }
    await a.save(draft);
    await a.mark(attempt);
    await a.run();
    expect(server.db.raw.prepare('SELECT COUNT(*) AS n FROM attempt_steps').get()!.n).toBe(3);
    await b.run();
    expect(await b.attempts(draft.puzzle.id)).toEqual([attempt]);
  });

  it('sends boards from before syncing existed', async () => {
    const draft = createDraft();
    await a.save(draft);
    await a.here(() =>
      a.store.inTransaction('readwrite', async (store) => void store('sync').clear()),
    );
    expect(await a.waiting()).toBe(1);
    await a.run();
    await b.run();
    expect(await b.board(draft.puzzle.id)).toEqual(draft);
  });

  it('brings portraits and custom objects with their pictures', async () => {
    const picture = 'data:image/png;base64,AAAA';
    const robot: CustomObject = {
      id: 'robot',
      name: 'Robot',
      picture,
      width: 1,
      height: 1,
      canBeOccupied: false,
      hidden: false,
      createdAt: '2026-12-23T00:00:00.000Z',
    };
    const person = {
      id: 'p',
      name: 'Andy',
      initial: 'A',
      color: '#112233',
      portrait: { kind: 'picture' as const, pictureId: 'face' },
      clue: '',
      traits: [],
      isVictim: false,
    };
    const draft = createDraft();
    await a.here(() => a.store.saveAssets({ customObjects: [robot], pictures: { face: picture } }));
    await a.save(commitPuzzle(draft, { ...draft.puzzle, people: [person] }));
    await a.run();
    await b.run();
    const found = await b.here(() => b.store.loadAssets());
    expect(found).toEqual({ customObjects: [robot], pictures: { face: picture } });
    expect(
      JSON.stringify(server.db.raw.prepare('SELECT doc FROM custom_objects').all()),
    ).not.toContain('base64');
    // Changed on both: the last one to sync wins, without a question.
    const rename = (device: Device, name: string) =>
      device.here(() =>
        device.store.saveAssets({ customObjects: [{ ...robot, name }], pictures: {} }),
      );
    await rename(a, 'From A');
    await rename(b, 'From B');
    await a.run();
    await b.run();
    await a.run();
    expect(b.questions()).toEqual([]);
    expect((await a.here(() => a.store.loadAssets())).customObjects[0]!.name).toBe('From B');
  });
});

describe('page photos', () => {
  const page = 'data:image/jpeg;base64,AAAA';

  it('arrive with their board and stay out of the assets in memory', async () => {
    const draft = createDraft();
    const id = newPageId();
    await a.here(() => a.store.savePages({ [id]: page }));
    await a.save(commitPuzzle(draft, addPages(draft.puzzle, [id])));
    await a.run();
    await b.run();
    expect(await b.here(() => b.store.loadPages([id]))).toEqual({ [id]: page });
    expect((await b.here(() => b.store.loadAssets())).pictures).toEqual({});
    expect((await b.board(draft.puzzle.id))?.puzzle.photos).toEqual([id]);
    // One that is here already isn't sent again.
    await b.here(() => b.store.savePages({ [id]: page }));
    expect(await b.waiting()).toBe(0);
  });
});

describe('a connection that fails', () => {
  it.each(['before', 'after'] as const)(
    'sends once if it drops %s the server saves',
    async (when) => {
      const { attempt, id } = await shared();
      await a.mark(cross(attempt, '4,4'));
      server.fail('push', when);
      await expect(a.run()).rejects.toThrow('offline');
      expect(await a.waiting()).toBe(1);
      await a.run();
      await b.run();
      await sameEverywhere();
      expect((await b.attempts(id))[0]!.history.steps).toHaveLength(2);
    },
  );

  it('doesn’t ask about its own upload after more changes', async () => {
    const { attempt } = await shared();
    const next = cross(attempt, '4,4');
    await a.mark(next);
    server.fail('push', 'after');
    await expect(a.run()).rejects.toThrow('offline');
    await a.mark(cross(next, '5,5'));
    await a.run();
    expect(a.questions()).toEqual([]);
    await b.run();
    await sameEverywhere();
  });

  it('does the same for a first upload and a deletion', async () => {
    const draft = createDraft();
    await a.save(draft);
    server.fail('push', 'after');
    await expect(a.run()).rejects.toThrow('offline');
    await a.remove(draft.puzzle.id);
    await a.run();
    expect(a.questions()).toEqual([]);
    await b.run();
    expect((await b.everything()).drafts).toEqual([]);
    await sameEverywhere();
  });

  it('takes the rest in when it stopped halfway', async () => {
    await shared();
    const more = [createDraft(), createDraft()];
    await a.save(...more);
    await a.run();
    server.fail('pull', 'after');
    await expect(b.run()).rejects.toThrow('offline');
    await b.run();
    await sameEverywhere();
  });
});

describe('the same thing changed on both devices', () => {
  it.each(['mine', 'theirs'] as const)(
    'asks about marks and keeps both with %s',
    async (choice) => {
      const { attempt, id } = await shared();
      const [onA, onB] = [cross(attempt, '4,4'), cross(attempt, '5,5')];
      await a.mark(onA);
      await b.mark(onB);
      await a.run();
      await b.run();
      const [question] = b.questions();
      expect(question!.type).toBe('changed');
      expect((await b.attempts(id))[0]).toEqual(onB);
      // Nothing moves until the player has chosen.
      server.requests.length = 0;
      await b.run();
      expect(server.requests).toEqual(['changes']);

      await b.answer(question!, choice);
      await b.run();
      await a.run();
      await sameEverywhere();
      const [shown, earlier] = await a.attempts(id);
      const [kept, other] = choice === 'mine' ? [onB, onA] : [onA, onB];
      expect(shown!.id).toBe(attempt.id);
      expect(shown!.board).toEqual(kept.board);
      expect(earlier).toMatchObject({ status: 'abandoned', board: other.board });
      expect(earlier!.history).toEqual(other.history);
    },
  );

  it.each(['mine', 'theirs'] as const)(
    'keeps the other board in the archive with %s',
    async (choice) => {
      const { draft, id } = await shared();
      await a.save(titled(draft, 'From A'));
      await b.save(titled(draft, 'From B'));
      await a.run();
      await b.run();
      await b.answer(b.questions()[0]!, choice);
      await b.run();
      await a.run();
      await sameEverywhere();
      const { drafts } = await a.everything();
      const titles = drafts.map(({ puzzle }) => [puzzle.title, puzzle.archived]).sort();
      expect(titles).toEqual(
        choice === 'mine'
          ? [
              ['From A (other copy)', true],
              ['From B', false],
            ]
          : [
              ['From A', false],
              ['From B (other copy)', true],
            ],
      );
      expect(undo((await a.board(id))!).puzzle.title).toBe('Zoo');
    },
  );

  it('asks again if the other device goes on before the choice arrives', async () => {
    const { attempt } = await shared();
    const onA = cross(attempt, '4,4');
    await a.mark(onA);
    await b.mark(cross(attempt, '5,5'));
    await a.run();
    await b.run();
    const question = b.questions()[0]!;
    await a.mark(cross(onA, '6,6'));
    await a.run();
    await b.answer(question, 'mine');
    await b.run();
    expect(b.questions()).toHaveLength(1);
  });

  it('never asks about the timer, and keeps the longer time', async () => {
    const { attempt, id } = await shared();
    await a.mark(annotate(attempt, { elapsedSeconds: 50 }));
    await b.mark(annotate(attempt, { elapsedSeconds: 90 }));
    await a.run();
    await b.run();
    await a.run();
    expect((await a.attempts(id))[0]!.elapsedSeconds).toBe(90);
    // The timer against real marks: the marks count.
    const now = (await a.attempts(id))[0]!;
    await a.mark(cross(now, '4,4'));
    await b.mark(annotate(now, { elapsedSeconds: 95 }));
    await a.run();
    await b.run();
    await a.run();
    expect(b.questions()).toEqual([]);
    expect((await a.attempts(id))[0]).toMatchObject({ elapsedSeconds: 95 });
    expect((await a.attempts(id))[0]!.history.steps).toHaveLength(2);
    await sameEverywhere();
  });

  it('links up a board that was moved by file, and keeps the longer history', async () => {
    const draft = withBox(titled(createDraft(), 'Zoo'), '0,0');
    const { createHistory } = await import('../src/model/history.ts');
    await a.save({ puzzle: draft.puzzle, history: createHistory() });
    await b.save(draft);
    await a.run();
    await b.run();
    await a.run();
    expect(b.questions()).toEqual([]);
    expect((await a.board(draft.puzzle.id))!.history.steps).toHaveLength(2);
    await sameEverywhere();
  });
});

describe('deleting', () => {
  it('reaches the other device', async () => {
    const { id } = await shared();
    await a.remove(id);
    await a.run();
    expect((await b.run()).changed).toEqual([`puzzle:${id}`]);
    expect(await b.everything()).toEqual({ drafts: [], attempts: [], damaged: 0 });
    await sameEverywhere();
  });

  it.each(['mine', 'theirs'] as const)(
    'asks when marks here were never seen there: %s',
    async (choice) => {
      const { attempt, id } = await shared();
      await b.mark(cross(attempt, '4,4'));
      await a.remove(id);
      await a.run();
      await b.run();
      expect(b.questions()).toMatchObject([{ type: 'deleted-there', board: { title: 'Zoo' } }]);
      expect(await b.attempts(id)).toHaveLength(1);
      await b.answer(b.questions()[0]!, choice);
      await b.run();
      await a.run();
      await sameEverywhere();
      expect((await a.attempts(id)).map((item) => item.history.steps.length)).toEqual(
        choice === 'mine' ? [2] : [],
      );
    },
  );

  it.each(['mine', 'theirs'] as const)('asks before deleting newer marks: %s', async (choice) => {
    const { attempt, id } = await shared();
    await b.mark(cross(attempt, '4,4'));
    await b.run();
    await a.remove(id);
    await a.run();
    expect(a.questions()).toMatchObject([{ type: 'deleted-here', board: { title: 'Zoo' } }]);
    await a.answer(a.questions()[0]!, choice);
    await a.run();
    await b.run();
    expect(a.questions()).toEqual([]);
    await sameEverywhere();
    expect((await b.attempts(id)).map((item) => item.history.steps.length)).toEqual(
      choice === 'mine' ? [] : [2],
    );
  });

  it.each(['mine', 'theirs'] as const)(
    'asks about marks that arrive between looking and deleting: %s',
    async (choice) => {
      const { attempt, id } = await shared();
      await b.remove(id);
      const remove = server.api.remove;
      server.api.remove = async (...args) => {
        server.api.remove = remove;
        await a.mark(cross(attempt, '4,4'));
        await a.run();
        return remove(...args);
      };
      await b.run();
      expect(b.questions()).toMatchObject([{ type: 'deleted-here', key: `puzzle:${id}` }]);
      expect((await a.attempts(id))[0]!.board.marks.g).toHaveProperty('4,4');
      await b.answer(b.questions()[0]!, choice);
      await b.run();
      await a.run();
      await sameEverywhere();
      expect((await a.everything()).drafts).toHaveLength(choice === 'mine' ? 0 : 1);
    },
  );

  it('asks when there are marks on it that can’t be read here', async () => {
    const { attempt, id } = await shared();
    await b.remove(id);
    await a.mark(cross(attempt, '4,4'));
    await a.run();
    server.db.raw.exec(`UPDATE attempts SET doc = json_set(doc, '$.future', 1)`);
    await b.run();
    expect(b.questions()).toMatchObject([{ type: 'deleted-here', key: `puzzle:${id}` }]);
    expect(server.db.raw.prepare('SELECT COUNT(*) AS n FROM attempts').get()!.n).toBe(1);
  });

  it('doesn’t bring back a board deleted while it was about to be sent', async () => {
    const draft = createDraft();
    const { id } = draft.puzzle;
    const upload = { id: 'up', mark: 'm', steps: 0, lastStep: null, reset: false };
    await a.save(draft);
    expect(await a.here(() => a.sides.noteUpload('puzzle', id, upload))).toBe(true);
    expect((await a.here(() => a.sides.entryOf(`puzzle:${id}`)))?.pushes).toEqual([upload]);
    // One that may have arrived is deleted on the server too, so its note stays.
    await a.remove(id);
    expect(await a.here(() => a.sides.noteUpload('puzzle', id, upload))).toBe(false);
    expect((await a.here(() => a.sides.entryOf(`puzzle:${id}`)))?.deleted).toBe(true);
    const other = createDraft();
    await a.save(other);
    await a.remove(other.puzzle.id);
    expect(await a.here(() => a.sides.noteUpload('puzzle', other.puzzle.id, upload))).toBe(false);
    expect(await a.here(() => a.sides.entryOf(`puzzle:${other.puzzle.id}`))).toBeUndefined();
  });

  it('leaves no notes about a board that was never sent', async () => {
    const draft = createDraft();
    await a.save(draft);
    await a.mark(cross(createAttempt(draft.puzzle), '1,1'));
    await a.remove(draft.puzzle.id);
    const notes = await a.here(() =>
      a.store.inTransaction('readonly', (store) => a.store.done(store('sync').getAllKeys())),
    );
    expect(notes).toEqual([]);
  });

  it('doesn’t object to a board restored from a file', async () => {
    const { draft, attempt, id } = await shared();
    await a.remove(id);
    await a.run();
    await b.run();
    await b.here(() => b.store.saveImported([draft], [attempt]));
    await b.run();
    expect(b.questions()).toEqual([]);
    await a.run();
    await sameEverywhere();
    expect(await a.attempts(id)).toEqual([attempt]);
  });
});

describe('a question that outlives the tab', () => {
  it('asks again about newer marks after the app was closed', async () => {
    const { attempt, id } = await shared();
    // Deleted without a connection, and the marks arrive before the deletion is sent.
    await b.mark(cross(attempt, '4,4'));
    await b.run();
    await a.remove(id);
    server.fail('pull', 'after');
    await a.run().catch(() => {});
    await a.run();
    expect(a.questions()).toMatchObject([{ type: 'deleted-here' }]);
    const reopened = await testDevice('one', a.storage);
    await reopened.run();
    expect(reopened.questions()).toMatchObject([{ type: 'deleted-here' }]);
    await b.run();
    expect(await b.attempts(id)).toHaveLength(1);
    await reopened.answer(reopened.questions()[0]!, 'theirs');
    await reopened.run();
    expect((await reopened.attempts(id))[0]!.history.steps).toHaveLength(2);
  });

  it.each(['mine', 'theirs'] as const)(
    'drops it when another tab chose %s, and does nothing with a late answer',
    async (choice) => {
      const { attempt, id } = await shared();
      await a.mark(cross(attempt, '4,4'));
      await b.mark(cross(attempt, '5,5'));
      await a.run();
      await b.run();
      const tab = await testDevice('one', b.storage);
      await tab.run();
      const late = tab.questions()[0]!;
      await b.answer(b.questions()[0]!, choice);
      const before = await b.everything();
      expect(await tab.answer(late, choice === 'mine' ? 'theirs' : 'mine')).toBeUndefined();
      expect(await b.everything()).toEqual(before);
      expect(tab.questions()).toEqual([]);
      await b.run();
      await a.run();
      await sameEverywhere();
      expect(await a.attempts(id)).toHaveLength(2);
    },
  );

  it('drops one about a deleted board that another tab kept', async () => {
    const { attempt, id } = await shared();
    await b.mark(cross(attempt, '4,4'));
    await a.remove(id);
    await a.run();
    await b.run();
    const tab = await testDevice('one', b.storage);
    await tab.run();
    const late = tab.questions()[0]!;
    await b.answer(b.questions()[0]!, 'mine');
    await b.run();
    expect(await tab.answer(late, 'theirs')).toBeUndefined();
    expect(await b.attempts(id)).toHaveLength(1);
  });

  it('asks when only one side put the board in the archive', async () => {
    const { draft, id } = await shared();
    const archived = (value: boolean, title: string) => ({
      ...draft,
      puzzle: { ...draft.puzzle, archived: value, title },
    });
    await a.save(archived(true, 'Same'));
    await b.save(archived(false, 'Same'));
    await a.run();
    await b.run();
    expect(b.questions()).toMatchObject([{ type: 'changed', key: `puzzle:${id}` }]);
    expect((await b.board(id))!.puzzle.archived).toBe(false);
  });
});

describe('marks on a board that was deleted', () => {
  it.each([true, false])('don’t bring it back (synced before: %s)', async (synced) => {
    const draft = createDraft();
    const attempt = cross(createAttempt(draft.puzzle), '1,1');
    const { id } = draft.puzzle;
    await a.save(draft);
    await a.mark(attempt);
    if (synced) await a.run();
    const onScreen = (await a.attempts(id))[0]!;
    const view = a.store.viewOf(onScreen);
    await a.remove(id);
    await expect(
      a.here(() => a.store.saveAttempts([cross(onScreen, '2,2')], view)),
    ).rejects.toThrow(a.store.GoneError);
    expect(await a.everything()).toEqual({ drafts: [], attempts: [], damaged: 0 });
  });
});

describe('a board that is gone', () => {
  it('doesn’t take its first marks', async () => {
    const { draft, id } = await shared();
    await a.remove(id);
    await a.run();
    await b.run();
    const first = cross(createAttempt(draft.puzzle), '2,2');
    await expect(b.here(() => b.store.saveAttempts([first], { mark: '' }))).rejects.toThrow(
      b.store.GoneError,
    );
    expect((await b.everything()).attempts).toEqual([]);
  });

  it('isn’t brought back by a copy from before syncing', async () => {
    const draft = createDraft();
    await a.save(draft);
    await a.here(() =>
      a.store.inTransaction('readwrite', async (store) => void store('sync').clear()),
    );
    const onScreen = (await a.board(draft.puzzle.id))!;
    const view = a.store.viewOf(onScreen);
    await a.remove(draft.puzzle.id);
    const late = titled(onScreen, 'Late');
    await expect(a.here(() => a.store.saveBoards([late], undefined, view))).rejects.toThrow(
      a.store.GoneError,
    );
    expect((await a.everything()).drafts).toEqual([]);
  });
});

describe('copies that are out of date', () => {
  it('can’t be saved over a newer version', async () => {
    const { draft, id } = await shared();
    const onScreen = (await b.board(id))!;
    const view = b.store.viewOf(onScreen);
    await a.save(titled(draft, 'Newer'));
    await a.run();
    await b.run();
    const late = titled(onScreen, 'Late');
    await expect(b.here(() => b.store.saveBoards([late], id, view))).rejects.toThrow(
      b.store.StaleError,
    );
    expect((await b.board(id))!.puzzle.title).toBe('Newer');
  });

  it('can be saved several times in a row', async () => {
    const { id } = await shared();
    const draft = (await b.board(id))!;
    const view = b.store.viewOf(draft);
    const next = titled(draft, 'One');
    await b.here(() => b.store.saveBoards([next], id, view));
    await b.run();
    await b.here(() => b.store.saveBoards([titled(next, 'Two')], id, view));
    expect((await b.board(id))!.puzzle.title).toBe('Two');
  });
});

describe('unusual moments', () => {
  it('compares everything again after the database was put back', async () => {
    const { draft, attempt, id } = await shared();
    const late = titled(draft, 'After the backup');
    await a.save(late);
    await a.run();
    // Back to the moment before, with a new epoch.
    server.db.raw.exec(`UPDATE puzzles SET doc = json_set(doc, '$.title', 'Zoo'), revision = 1,
      step_count = 2; DELETE FROM puzzle_steps WHERE start >= 2;
      UPDATE sync_state SET epoch = 'restored', change = 3`);
    server.db.raw
      .prepare('UPDATE puzzles SET head = ?')
      .run(JSON.stringify({ current: draft.history.current, tip: draft.history.tip, labels: [] }));
    await a.run();
    expect(a.questions()).toMatchObject([{ type: 'changed', key: `puzzle:${id}` }]);
    await a.answer(a.questions()[0]!, 'mine');
    await a.run();
    // The other device never saw that change, so it has to ask as well.
    await b.run();
    await b.answer(b.questions()[0]!, 'theirs');
    await b.run();
    expect((await b.board(id))!.puzzle.title).toBe('After the backup');
    expect(await b.attempts(id)).toEqual([attempt]);
  });

  it('leaves a record it can’t read alone, and looks again with a newer build', async () => {
    const { id } = await shared();
    const change = (sql: string) =>
      server.db.raw.exec(
        `UPDATE sync_state SET change = change + 1; UPDATE puzzles SET doc = ${sql},
         revision = revision + 1, change = (SELECT change FROM sync_state)`,
      );
    change(`json_set(doc, '$.solution', 'x')`);
    expect((await b.run()).failed).toEqual([`puzzle:${id}`]);
    expect((await b.board(id))!.puzzle.title).toBe('Zoo');
    // Still mentioned, because it still can't be read.
    expect((await b.run()).failed).toEqual([`puzzle:${id}`]);
    server.db.raw.exec(`UPDATE puzzles SET doc = json_remove(doc, '$.solution')`);
    expect((await b.run()).changed).toEqual([]);
    const updated = await testDevice('two', b.storage);
    expect((await updated.run()).changed).toEqual([`puzzle:${id}`]);
  });

  it('tries a record it couldn’t read again when the app is opened', async () => {
    const { id } = await shared();
    const change = (sql: string) => server.db.raw.exec(`UPDATE puzzles SET doc = ${sql}`);
    change(`json_set(doc, '$.solution', 'x')`);
    server.db.raw.exec(`UPDATE sync_state SET change = change + 1; UPDATE puzzles SET
      revision = revision + 1, change = (SELECT change FROM sync_state)`);
    await b.run();
    const reopened = await testDevice('one', b.storage);
    expect((await reopened.run()).failed).toEqual([`puzzle:${id}`]);
    change(`json_remove(doc, '$.solution')`);
    const later = await testDevice('one', b.storage);
    expect(await later.run()).toEqual({ changed: [`puzzle:${id}`], failed: [] });
    expect((await later.run()).failed).toEqual([]);
  });

  it('goes on mentioning a new record it can’t read, and takes it once it can', async () => {
    const draft = createDraft();
    const key = `puzzle:${draft.puzzle.id}`;
    await a.save(draft);
    await a.run();
    server.db.raw.exec(`UPDATE puzzles SET doc = json_set(doc, '$.solution', 'x')`);
    expect((await b.run()).failed).toEqual([key]);
    const reopened = await testDevice('one', b.storage);
    expect((await reopened.run()).failed).toEqual([key]);
    server.db.raw.exec(`UPDATE puzzles SET doc = json_remove(doc, '$.solution')`);
    const later = await testDevice('one', b.storage);
    expect(await later.run()).toEqual({ changed: [key], failed: [] });
  });

  it('keeps an own object as it is when its picture is missing on the server', async () => {
    const picture = 'data:image/png;base64,AAAA';
    const robot: CustomObject = {
      id: 'robot',
      name: 'Robot',
      picture,
      width: 1,
      height: 1,
      canBeOccupied: false,
      hidden: false,
      createdAt: '2026-12-23T00:00:00.000Z',
    };
    const save = (object: CustomObject) =>
      a.here(() => a.store.saveAssets({ customObjects: [object], pictures: {} }));
    await save(robot);
    await a.run();
    await b.run();
    await save({ ...robot, name: 'Renamed' });
    await a.run();
    server.api.getPicture = async () => undefined;
    expect((await b.run()).failed).toEqual(['object:robot']);
    expect((await b.here(() => b.store.loadAssets())).customObjects).toEqual([robot]);
  });

  it('goes on with other boards when one is refused', async () => {
    const [bad, good] = [createDraft(), createDraft()];
    await a.save(bad, good);
    const push = server.api.push;
    server.api.push = (kind: Kind, id, ...rest) =>
      id === bad.puzzle.id
        ? Promise.reject(new errors.SyncError('refused'))
        : push(kind, id, ...rest);
    expect((await a.run()).failed).toEqual([`puzzle:${bad.puzzle.id}`]);
    await b.run();
    expect((await b.everything()).drafts).toEqual([good]);
    expect(await a.waiting()).toBe(1);
  });

  it('asks instead of silently deleting marks when a board is deleted while an attempt arrives', async () => {
    const { id } = await shared();
    const extra = createAttempt({ id });
    extra.updatedAt = '2026-12-25T12:00:00.000Z';
    await b.here(() => b.store.saveAttempts([extra]));
    await b.run();

    // Delete the board on A mid-fetch of B's new attempt, before takeRecord runs.
    const pull = server.api.pull;
    let deleted = false;
    server.api.pull = async (kind, recordId, have) => {
      const found = await pull(kind, recordId, have);
      if (kind === 'attempt' && recordId === extra.id && !deleted) {
        deleted = true;
        await a.here(() => a.store.deleteBoard(id));
      }
      return found;
    };

    await a.run();
    expect(deleted).toBe(true);
    expect(a.questions()).toMatchObject([{ type: 'deleted-here', key: `puzzle:${id}` }]);
    // Neither an orphaned attempt on A nor a silent deletion on the server.
    expect((await a.attempts(id)).some((item) => item.id === extra.id)).toBe(false);
    expect(await server.api.pull('attempt', extra.id)).toBeDefined();
  });
});
