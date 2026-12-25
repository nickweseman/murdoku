import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPages } from '../src/lib/draftStore.ts';
import { askAboutPhotos, askAll, loadJob, saveJob, type Progress } from '../src/lib/readPage.ts';
import { loadPicture, releasePicture } from '../src/lib/pictures.ts';
import { currentJob, jobWithText, type Ask } from '../src/model/pageReading.ts';
import { createPuzzle } from '../src/model/puzzle.ts';
import { addPages, removePage } from '../src/model/tracing.ts';

vi.mock('../src/lib/pages.ts', () => ({
  findPage: async () => 'data:image/png;base64,AAAA',
  readPixels: async () => ({ data: new Uint8ClampedArray(40 * 40 * 4), width: 40, height: 40 }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('asking about a page', () => {
  const google = (error?: object) =>
    new Response(
      JSON.stringify(
        error
          ? { error }
          : { steps: [{ type: 'model_output', content: [{ type: 'text', text: '{}' }] }] },
      ),
    );
  let answers: ((response: Response) => void)[];
  beforeEach(() => {
    answers = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => answers.push(resolve)));
    vi.stubGlobal(
      'ImageData',
      class {
        data = new Uint8ClampedArray(40 * 40 * 4);
      },
    );
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ putImageData() {} }),
        toDataURL: () => 'data:image/jpeg;base64,AAAA',
      }),
    });
  });

  const start = (count: number) => {
    const puzzle = { ...createPuzzle(), photos: ['page-1'] };
    const asks = Array.from({ length: count }, (): Ask => ({ about: 'text' }));
    const told: Progress[] = [];
    const work = askAll(
      puzzle,
      currentJob(puzzle, undefined),
      asks,
      // A model without a known limit gets 5 questions a minute.
      'some-model',
      new AbortController().signal,
      (progress) => told.push(progress),
    );
    return { work, told };
  };

  it('sends nothing more once an answer says that it’s no use', async () => {
    const { work, told } = start(7);
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[0]!(google());
    answers[1]!(google());
    await vi.waitFor(() => expect(answers).toHaveLength(5));
    answers[2]!(google());
    await vi.waitFor(() => expect(told.at(-1)!.resting).toBe(true));
    answers[3]!(google({ code: 'quota_exceeded', message: 'per day' }));
    await vi.advanceTimersByTimeAsync(70_000);
    answers[4]!(google());
    await vi.advanceTimersByTimeAsync(70_000);
    await work;
    expect(answers).toHaveLength(5);
    expect(told.at(-1)!.resting).toBe(false);
  });

  it('stops saying that it waits as soon as it asks again', async () => {
    const { work, told } = start(6);
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    for (const i of [0, 1, 2]) answers[i]!(google());
    await vi.waitFor(() => expect(told.at(-1)!.resting).toBe(true));
    await vi.advanceTimersByTimeAsync(70_000);
    expect(answers).toHaveLength(6);
    expect(told.at(-1)!.resting).toBe(false);
    for (const i of [3, 4, 5]) answers[i]!(google());
    await vi.advanceTimersByTimeAsync(1000);
    await work;
  });

  const says = (answer: object) =>
    new Response(
      JSON.stringify({
        steps: [
          { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] },
        ],
      }),
    );
  const photos = { 'page-a': 'data:image/png;base64,AAAA', 'page-b': 'data:image/png;base64,BBBB' };
  const ask = (stop = new AbortController().signal, pages: Record<string, string> = photos) =>
    askAboutPhotos(pages, 'some-model', stop);

  it('asks once about photos that aren’t stored, and stores nothing', async () => {
    const work = ask();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(says({ title: 'The Mill', caseNumber: '8', people: [] }));
    expect(await work).toEqual({ text: expect.stringContaining('The Mill') });
    expect(answers).toHaveLength(1);
    expect(await loadPages()).toEqual({});
  });

  it('says why it couldn’t look, without asking again', async () => {
    const limit = ask();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(google({ code: 'quota_exceeded', message: 'per day' }));
    expect(await limit).toEqual({ problem: 'daily-limit' });
    const nonsense = ask();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(google());
    expect(await nonsense).toEqual({ problem: 'unreadable' });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('No connection')));
    expect(await ask()).toEqual({ problem: 'offline' });
    expect(answers).toHaveLength(2);
  });

  it('sends nothing when it was stopped while the photos were prepared', async () => {
    const stop = new AbortController();
    const work = ask(stop.signal);
    stop.abort();
    await work;
    expect(await ask(undefined, {})).toEqual({ problem: 'no-page' });
    expect(answers).toHaveLength(0);
  });

  it('carries the answer over to a new board, until its photos change', async () => {
    const blank = createPuzzle();
    const ids = Object.keys(photos);
    const text = JSON.stringify({ title: 'The Mill', people: [] });
    await saveJob(jobWithText(blank, ids, text));
    const job = await loadJob(blank.id);
    const board = addPages(blank, ids);
    expect(currentJob(board, job).answers).toEqual({ text });
    expect(currentJob(board, job).used).toEqual([]);
    expect(currentJob(addPages(board, ['page-c']), job).answers).toEqual({});
    expect(currentJob(removePage(board, 'page-b'), job).answers).toEqual({});
  });
});

describe('pictures from a file', () => {
  it('are given back when they are done with or can’t be opened', async () => {
    const released: string[] = [];
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: () => 'blob:one',
        revokeObjectURL: (address: string) => void released.push(address),
      }),
    );
    let opens = true;
    vi.stubGlobal(
      'Image',
      class {
        onload = () => {};
        onerror = () => {};
        #src = '';
        get src() {
          return this.#src;
        }
        set src(value: string) {
          this.#src = value;
          queueMicrotask(() => (opens ? this.onload() : this.onerror()));
        }
      },
    );
    const image = await loadPicture(new Blob(['x']));
    expect(released).toEqual([]);
    releasePicture(image);
    expect(released).toEqual(['blob:one']);
    releasePicture(await loadPicture('data:image/png;base64,AAAA'));
    expect(released).toHaveLength(1);
    opens = false;
    await expect(loadPicture(new Blob(['x']))).rejects.toThrow('Not a picture');
    expect(released).toHaveLength(2);
  });
});
