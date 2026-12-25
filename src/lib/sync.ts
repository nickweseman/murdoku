import type { PullInfo, PushInfo, RecordBody, StepPart } from '../../server/wire.ts';
import { attemptSchema, type Attempt } from '../model/attempt.ts';
import { customObjectSchema, pictureDataSchema } from '../model/customObjects.ts';
import { historySchema, type History, type Step } from '../model/history.ts';
import { sameAttempt, sameBoard, sameData } from '../model/library.ts';
import { puzzleSchema, type Puzzle } from '../model/puzzle.ts';
import { isPageId } from '../model/tracing.ts';
import { keyOf, NEW_ENTRY, type SyncEntry } from './draftStore.ts';
import { SyncError, type SyncApi } from './syncApi.ts';
import {
  chooseCopy,
  chooseDeletedHere,
  chooseDeletedThere,
  confirmDeleted,
  confirmSaved,
  deleteQuietly,
  entryOf,
  forgetServer,
  listWaiting,
  missingPictures,
  noteUpload,
  putPicture,
  readCursor,
  readPicture,
  readRecord,
  saveCursor,
  takeRecord,
  updateEntry,
  type LocalRecord,
  type ServerState,
  type SyncedKind,
  type Waiting,
} from './syncStore.ts';

/**
 * Syncing: first take in what other devices changed, then send what changed here. Something changed
 * in both places is never overwritten; it becomes a question for the player. A record changed here is
 * left alone while taking in, and sending it is what finds out that the server has a newer one.
 */

/** `asked` is what was known about the server's side when the question came up. */
export type Question =
  | {
      type: 'changed';
      key: string;
      asked: string;
      mine: LocalRecord;
      theirs: LocalRecord;
      server: ServerState;
    }
  | { type: 'deleted-there'; key: string; asked: string; board: Puzzle }
  | { type: 'deleted-here'; key: string; board: Puzzle; revision: number };

/** `mine` is this device's side: its copy, or its deletion. */
export type Choice = 'mine' | 'theirs';

export interface SyncResult {
  /** Records that are different here now. */
  changed: string[];
  /** Records that couldn't be sent or read. They are kept as they are. */
  failed: string[];
}

/** Well under what one row holds, and few enough bytes for one statement. */
const PART_SIZE = 500_000;

export function splitSteps(steps: Step[], from: number): StepPart[] {
  const parts: StepPart[] = [];
  let texts: string[] = [];
  let size = 0;
  let start = from;
  const close = () => {
    if (texts.length === 0) return;
    parts.push({ start, count: texts.length, steps: `[${texts.join(',')}]` });
    start += texts.length;
    texts = [];
    size = 0;
  };
  for (const step of steps.slice(from)) {
    const text = JSON.stringify(step);
    if (size + text.length > PART_SIZE) close();
    texts.push(text);
    size += text.length;
  }
  close();
  return parts;
}

const historyOf = (record: LocalRecord): History | undefined =>
  record.kind === 'object' ? undefined : record.value.history;

/** The name of a picture made from its content, so the same picture is only kept once. */
async function pictureName(data: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** What is sent: a history goes separately, and so does the picture of an object. */
async function documentOf(record: LocalRecord): Promise<object> {
  if (record.kind === 'puzzle') return record.value.puzzle;
  if (record.kind === 'attempt') {
    const { history: _, ...attempt } = record.value;
    return attempt;
  }
  const { picture, ...object } = record.value;
  return picture ? { ...object, pictureId: await pictureName(picture) } : object;
}

const knownOf = ({ revision, generation }: SyncEntry) => `${revision} ${generation}`;

/** Another tab can answer a question too, and this one must not act on it after that. */
function isStale(question: Question, entry: SyncEntry | undefined): boolean {
  if (!entry) return true;
  if (question.type === 'deleted-here') return !entry.deleted || entry.sure === true;
  if (knownOf(entry) !== question.asked) return true;
  return question.type === 'changed' ? !entry.waiting : entry.revive === true;
}

const boardOf = (record: LocalRecord) =>
  record.kind === 'puzzle' ? record.value.puzzle : undefined;

export function createSync(api: SyncApi, build: string) {
  const questions = new Map<string, Question>();
  /** Pictures the server doesn't have either. Asked for again after a restart. */
  const lostPictures = new Set<string>();
  let result: SyncResult = { changed: [], failed: [] };
  /** Whether what couldn't be read before was tried again since the app was opened. */
  let triedAgain = false;

  /** Drops the questions that were answered in another tab. */
  async function tidy(): Promise<void> {
    for (const question of [...questions.values()]) {
      const stale = isStale(question, await entryOf(question.key));
      if (stale && questions.get(question.key) === question) questions.delete(question.key);
    }
  }

  /** Reads a record from the server. Undefined when it's gone, `unreadable` when it makes no sense here. */
  async function fetchRecord(
    kind: SyncedKind,
    id: string,
    have?: { steps: Step[]; generation: string | null },
  ): Promise<{ record: LocalRecord; server: ServerState } | 'unreadable' | undefined> {
    const found = await api.pull(
      kind,
      id,
      have && { steps: have.steps.length, generation: have.generation },
    );
    if (!found) return undefined;
    const { info, body } = found;
    const record = await readBody(kind, info, body, have?.steps ?? []);
    if (!record) return have ? fetchRecord(kind, id) : 'unreadable';
    const last = historyOf(record)?.steps.at(-1)?.id ?? null;
    const { revision, stepCount, generation } = info;
    return { record, server: { revision, steps: stepCount, lastStep: last, generation } };
  }

  async function readBody(
    kind: SyncedKind,
    info: PullInfo,
    { doc, head, parts }: RecordBody,
    mine: Step[],
  ): Promise<LocalRecord | undefined> {
    let value: Record<string, unknown>;
    let history: unknown;
    try {
      value = JSON.parse(doc) as Record<string, unknown>;
      const steps = mine.slice(0, parts[0]?.start ?? info.stepCount);
      for (const part of parts) steps.push(...(JSON.parse(part.steps) as Step[]));
      if (steps.length !== info.stepCount) return undefined;
      history = { ...(JSON.parse(head) as object), steps };
    } catch {
      return undefined;
    }
    if (kind === 'object') {
      const { pictureId, ...object } = value;
      if (typeof pictureId === 'string') {
        const picture = await api.getPicture(pictureId);
        // Without it the object here would lose its picture, and then send that on.
        if (picture === undefined) return undefined;
        object.picture = picture;
      }
      const parsed = customObjectSchema.safeParse(object);
      return parsed.success ? { kind, value: parsed.data } : undefined;
    }
    if (kind === 'attempt') {
      const parsed = attemptSchema.safeParse({ ...value, history });
      return parsed.success ? { kind, value: parsed.data } : undefined;
    }
    const puzzle = puzzleSchema.safeParse(value);
    const steps = historySchema.safeParse(history);
    if (!puzzle.success || !steps.success) return undefined;
    return { kind, value: { puzzle: puzzle.data, history: steps.data } };
  }

  // --- Taking in ----------------------------------------------------------------------------------

  async function takeIn(): Promise<void> {
    let cursor = await readCursor();
    let changes = await api.changes(cursor && cursor.build === build ? cursor.since : 0);
    if (cursor && cursor.epoch !== changes.epoch) {
      // The database was put back to an earlier moment, so its numbers mean something else now.
      await forgetServer();
      questions.clear();
      cursor = undefined;
      changes = await api.changes(0);
    }
    const unread = new Set(cursor?.build === build ? cursor.unread : []);
    const records: { kind: SyncedKind; id: string; revision?: number }[] = [...changes.records];
    if (!triedAgain) {
      const listed = new Set(records.map(({ kind, id }) => keyOf(kind, id)));
      for (const key of unread) {
        const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        if (!listed.has(key)) records.push({ kind: kind as SyncedKind, id });
      }
    }
    for (const { kind, id, revision } of records) {
      const key = keyOf(kind, id);
      unread.delete(key);
      const { exists, entry, record: mine } = await readRecord(kind, id);
      // One tried again has no revision. It must not count as the same as one that was never here.
      if (revision !== undefined && entry?.revision === revision) continue;
      // Asked again below, about what the server has now.
      questions.delete(key);
      if (entry?.waiting || (exists && !entry)) continue;
      const steps = mine && historyOf(mine)?.steps;
      const found = await fetchRecord(
        kind,
        id,
        steps && entry && !entry.deleted ? { steps, generation: entry.generation } : undefined,
      );
      if (found === 'unreadable') unread.add(key);
      if (!found || found === 'unreadable') continue;
      if (found.record.kind === 'attempt' && (await askAboutMarks(found.record.value))) continue;
      const taken = await takeRecord(found.record, found.server, entry?.mark);
      if (taken === 'deleted' && found.record.kind === 'attempt') {
        await askAboutMarks(found.record.value);
      } else if (taken === 'saved') {
        result.changed.push(key);
      }
    }
    for (const { kind, id } of changes.deleted) {
      const key = keyOf(kind, id);
      questions.delete(key);
      unread.delete(key);
      if (kind === 'puzzle' && (await deleteQuietly(id))) result.changed.push(key);
    }
    triedAgain = true;
    // Mentioned until they can be read, not only the first time.
    result.failed.push(...unread);
    await saveCursor({
      since: changes.change,
      epoch: changes.epoch,
      build,
      ...(unread.size > 0 && { unread: [...unread] }),
    });
  }

  /** New marks arrived for a board that is about to be deleted. */
  async function askAboutMarks({ puzzleId }: Attempt): Promise<boolean> {
    const { entry } = await readRecord('puzzle', puzzleId);
    if (!entry?.deleted) return false;
    if (!entry.sure) {
      // The server won't mention these marks again, so remember them until the player has chosen.
      await updateEntry(keyOf('puzzle', puzzleId), (now) => ({ ...now, contested: true }));
      await askAboutDeletion(puzzleId);
    }
    return true;
  }

  async function askAboutDeletion(id: string): Promise<void> {
    const found = await fetchRecord('puzzle', id);
    // Deleted there as well, so there is nothing left to decide.
    if (!found) return confirmDeleted(id);
    if (found === 'unreadable') {
      result.failed.push(keyOf('puzzle', id));
      return;
    }
    const key = keyOf('puzzle', id);
    const board = boardOf(found.record)!;
    questions.set(key, { type: 'deleted-here', key, board, revision: found.server.revision });
  }

  // --- Sending ------------------------------------------------------------------------------------

  async function sendAll(): Promise<void> {
    for (const item of await listWaiting()) {
      if (questions.has(item.key) || (item.board && questions.has(keyOf('puzzle', item.board)))) {
        continue;
      }
      try {
        if (item.entry.deleted) await sendDeletion(item);
        else if (item.kind === 'picture') await sendPicture(item);
        else await sendRecord(item, item.kind);
      } catch (error) {
        // One that is too large, for example, mustn't hold up the others.
        if (!(error instanceof SyncError) || error.problem !== 'refused') throw error;
        result.failed.push(item.key);
      }
    }
  }

  async function sendPicture({ id, key, entry }: Waiting): Promise<void> {
    const data = pictureDataSchema.safeParse(await readPicture(id));
    if (!data.success) throw new SyncError('refused');
    await api.putPicture(id, data.data, isPageId(id) ? 'page' : 'portrait');
    await confirmSaved(key, entry.mark, {
      revision: 1,
      steps: 0,
      lastStep: null,
      generation: null,
    });
  }

  async function sendDeletion({ id, key, entry }: Waiting): Promise<void> {
    if (!entry.sure && (entry.contested || (await hasUnreadMarks(id)))) return askAboutDeletion(id);
    // Marks sent by another device after this don't change the board, so the server looks for them.
    const since = entry.sure ? undefined : (await readCursor())?.since;
    let base = entry.revision;
    for (let tries = 0; tries < 3; tries++) {
      const answer = await api.remove('puzzle', id, crypto.randomUUID(), base, since);
      if (answer.state === 'saved') return confirmDeleted(id);
      if (answer.state !== 'changed') throw new SyncError('trouble');
      // The change may be this device's own, from an upload whose answer got lost.
      const own = entry.pushes?.some((push) => push.id === answer.pushId);
      if (!own && !entry.sure) return askAboutDeletion(id);
      base = answer.revision;
      await updateEntry(key, (now) => ({ ...now, revision: answer.revision }));
    }
  }

  /** Whether marks that this build can't read belong to the board. They would be deleted with it. */
  async function hasUnreadMarks(boardId: string): Promise<boolean> {
    for (const key of (await readCursor())?.unread ?? []) {
      if (!key.startsWith('attempt:')) continue;
      const found = await api.pull('attempt', key.slice('attempt:'.length));
      if (!found) continue;
      try {
        const { puzzleId } = JSON.parse(found.body.doc) as Partial<Attempt>;
        if (puzzleId === boardId) return true;
      } catch {
        // Whose marks these are can't be told, so the player decides.
        return true;
      }
    }
    return false;
  }

  async function sendRecord({ id, key, board }: Waiting, kind: SyncedKind): Promise<void> {
    let all = false;
    // Each round answers one surprise from the server. More than a few means another device is busy.
    for (let tries = 0; tries < 6; tries++) {
      const { record, entry = NEW_ENTRY } = await readRecord(kind, id);
      if (!record) throw new SyncError('refused');
      if (record.kind === 'object' && record.value.picture) {
        const { picture } = record.value;
        await api.putPicture(await pictureName(picture), picture, 'object');
      }
      const history = historyOf(record);
      const steps = history?.steps ?? [];
      const last = steps.at(-1)?.id ?? null;
      const follows =
        entry.steps === 0 || (entry.steps > 0 && steps[entry.steps - 1]?.id === entry.lastStep);
      const reset = history !== undefined && entry.revision > 0 && (all || !follows);
      const from = entry.revision === 0 || reset ? 0 : entry.steps;

      // The same upload keeps its id, so the server knows it when it comes a second time.
      const again = entry.pushes?.find((push) => push.mark === entry.mark && push.reset === reset);
      const upload = again ?? {
        id: crypto.randomUUID(),
        mark: entry.mark,
        steps: steps.length,
        lastStep: last,
        reset,
      };
      // Deleted since it was read. Sending it now would bring it back.
      if (!(await noteUpload(kind, id, upload))) return;
      const info: PushInfo = {
        pushId: upload.id,
        base: entry.revision,
        stepCount: steps.length,
        reset,
        revive: entry.revive === true,
      };
      const { steps: _, ...head } = history ?? { steps };
      const answer = await api.push(kind, id, info, {
        doc: JSON.stringify(await documentOf(record)),
        head: JSON.stringify(head),
        parts: history ? splitSteps(steps, from) : [],
      });

      switch (answer.state) {
        case 'saved':
          return confirmSaved(key, entry.mark, {
            revision: answer.revision,
            steps: steps.length,
            lastStep: last,
            generation: entry.revision === 0 || reset ? upload.id : entry.generation,
          });
        case 'steps-differ':
          all = true;
          break;
        case 'missing':
          await updateEntry(key, (now) => ({ ...now, revision: 0, steps: 0, generation: null }));
          break;
        case 'no-board':
          return askAboutLostBoard(board!);
        case 'deleted': {
          const puzzle = boardOf(record);
          if (!puzzle) throw new SyncError('trouble');
          questions.set(key, { type: 'deleted-there', key, asked: knownOf(entry), board: puzzle });
          return;
        }
        case 'changed': {
          const own = entry.pushes?.find((push) => push.id === answer.pushId);
          if (own) {
            // An earlier upload did arrive. Go on from there.
            const generation = entry.revision === 0 || own.reset ? own.id : entry.generation;
            await updateEntry(key, (now) => ({
              ...now,
              revision: answer.revision,
              steps: own.steps,
              lastStep: own.lastStep,
              generation,
            }));
          } else if (await compare(record, entry, key)) return;
        }
      }
    }
  }

  /** Marks for a board that the server doesn't have. If it's here and wasn't changed, it was deleted. */
  async function askAboutLostBoard(id: string): Promise<void> {
    const { record, entry } = await readRecord('puzzle', id);
    const board = record && boardOf(record);
    if (!board || !entry || entry.waiting) return;
    const key = keyOf('puzzle', id);
    questions.set(key, { type: 'deleted-there', key, asked: knownOf(entry), board });
  }

  /** Both sides changed. True when there is nothing more to send now. */
  async function compare(mine: LocalRecord, entry: SyncEntry, key: string): Promise<boolean> {
    const found = await fetchRecord(
      mine.kind,
      mine.kind === 'puzzle' ? mine.value.puzzle.id : mine.value.id,
    );
    if (!found) return false;
    if (found === 'unreadable') throw new SyncError('refused');
    const { record: theirs, server } = found;
    const take = async (record: LocalRecord, waiting: SyncEntry['waiting'] = false) => {
      const taken = (await takeRecord(record, server, entry.mark, waiting)) === 'saved';
      if (taken) result.changed.push(key);
      // Otherwise the next round sends the longer time, or looks at what was changed just now.
      return taken && !waiting;
    };

    if (mine.kind === 'object' && theirs.kind === 'object') {
      if (sameData(mine.value, theirs.value)) return take(theirs);
      // The last one to sync wins.
      await updateEntry(key, (now) => ({ ...now, revision: server.revision }));
      return false;
    }
    if (mine.kind === 'puzzle' && theirs.kind === 'puzzle') {
      const [here, there] = [mine.value.puzzle, theirs.value.puzzle];
      if (sameBoard(here, there) && here.archived === there.archived) {
        // The same board, perhaps moved here in a file. Keep the longer undo history.
        if (mine.value.history.steps.length <= theirs.value.history.steps.length)
          return take(theirs);
        await updateEntry(key, (now) => ({ ...now, revision: server.revision, steps: -1 }));
        return false;
      }
    }
    if (mine.kind === 'attempt' && theirs.kind === 'attempt') {
      // Only the timer ran on here, or both did the same. The longer time counts.
      if (entry.waiting === 'clock' || sameAttempt(mine.value, theirs.value)) {
        const elapsedSeconds = Math.max(mine.value.elapsedSeconds, theirs.value.elapsedSeconds);
        const longer = elapsedSeconds > theirs.value.elapsedSeconds;
        const value = { ...theirs.value, elapsedSeconds };
        return take({ kind: 'attempt', value }, longer && 'clock');
      }
    }
    questions.set(key, { type: 'changed', key, asked: knownOf(entry), mine, theirs, server });
    return true;
  }

  async function fetchPictures(): Promise<void> {
    for (const id of await missingPictures()) {
      if (lostPictures.has(id)) continue;
      const data = pictureDataSchema.safeParse(await api.getPicture(id));
      if (data.success) {
        await putPicture(id, data.data);
        result.changed.push(keyOf('picture', id));
      } else lostPictures.add(id);
    }
  }

  return {
    questions: (): Question[] => [...questions.values()],
    /** Changes that still have to be sent. A timer that ran on isn't worth mentioning. */
    waiting: async () =>
      (await listWaiting()).filter(({ entry }) => entry.waiting === 'content').length,
    /** Throws a SyncError if it can't be finished now. What was done until then stays done. */
    async run(): Promise<SyncResult> {
      await tidy();
      await takeIn();
      await sendAll();
      await fetchPictures();
      return result;
    },
    /** What changed since the last call, even if a run stopped halfway. */
    takeResult(): SyncResult {
      const now = result;
      result = { changed: [], failed: [] };
      return now;
    },
    tidy,
    /**
     * Carries out the player's choice. Returns the records that are different here now, or undefined
     * if the question was already answered in another tab.
     */
    async answer(question: Question, choice: Choice): Promise<string[] | undefined> {
      const { key } = question;
      if (isStale(question, await entryOf(key))) {
        await tidy();
        return undefined;
      }
      const id = key.slice(key.indexOf(':') + 1);
      if (question.type === 'changed') {
        await chooseCopy(question.theirs, question.server, choice);
      } else if (question.type === 'deleted-there') {
        await chooseDeletedThere(id, choice === 'mine' ? 'board' : 'nothing');
      } else {
        const keep = choice === 'mine' ? 'nothing' : 'board';
        await chooseDeletedHere(id, question.revision, keep);
      }
      questions.delete(key);
      return [key];
    },
  };
}
