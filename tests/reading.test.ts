import { describe, expect, it, vi } from 'vitest';
import { askGemini } from '../server/gemini.ts';
import {
  answerText,
  boardParts,
  buildRequest,
  readObjects,
  readRooms,
  PAGES_LIMIT,
  readText,
  shrinkToFit,
  type Part,
  type Question,
} from '../src/model/reading.ts';
import { straighten, type Pixels } from '../src/model/straighten.ts';
import { measureLines, measureRooms } from '../src/model/walls.ts';

const PICTURE = 'data:image/jpeg;base64,AAAA';
const ask = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request('https://site.example/api/read', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', 'Content-Length': '20', ...headers },
  });
const json = (value: unknown, status = 200) => Response.json(value, { status });

describe('the question', () => {
  it('asks Google not to keep it, and sends the pictures and nothing about the board', () => {
    const request = JSON.parse(
      buildRequest({ about: 'rooms', board: PICTURE, pages: [PICTURE], rows: 6, columns: 7 }, 'm'),
    );
    expect(request).toMatchObject({ model: 'm', store: false });
    expect(request.input.map((part: { type: string }) => part.type)).toEqual([
      'text',
      'image',
      'image',
    ]);
    expect(request.input[0].text).toContain('6 rows and 7 columns');
  });

  it('has no place for a solution', () => {
    const pages = [PICTURE];
    const questions: Question[] = [
      { about: 'rooms', board: PICTURE, pages, rows: 6, columns: 6 },
      { about: 'objects', board: PICTURE, pages, part: boardParts(6, 6)[0]! },
      { about: 'text', pages },
    ];
    for (const question of questions) {
      const { schema } = JSON.parse(buildRequest(question, 'm')).response_format;
      const names = JSON.stringify(schema)
        .match(/"(\w+)":\{/g)!
        .join();
      expect(names).not.toMatch(/solution|murderer|answer|placement/i);
    }
  });
});

describe('many pages', () => {
  it('stay as they are while they fit, and get smaller when they don’t', () => {
    expect(shrinkToFit(PAGES_LIMIT)).toBe(1);
    const share = shrinkToFit(PAGES_LIMIT * 2);
    expect(PAGES_LIMIT * 2 * share ** 2).toBeLessThan(PAGES_LIMIT);
    expect(share).toBeGreaterThan(0.6);
  });
});

describe('parts of a board', () => {
  it('keeps small boards whole and covers every square of a large one once', () => {
    expect(boardParts(9, 9)).toEqual([{ rows: [0, 9], columns: [0, 9] }]);
    const parts = boardParts(11, 20);
    expect(parts).toHaveLength(6);
    const size = ({ rows, columns }: (typeof parts)[0]) =>
      (rows[1] - rows[0]) * (columns[1] - columns[0]);
    expect(parts.reduce((sum, part) => sum + size(part), 0)).toBe(220);
  });
});

describe('the server route', () => {
  it('adds the key for Google only, and passes the answer on', async () => {
    const google = vi.fn<typeof fetch>(async () => json({ status: 'completed' }));
    const answer = askGemini(ask('{"model":"m"}'), 'the-key', google);
    expect(await answer.json()).toEqual({ status: 'completed' });
    const [address, init] = google.mock.calls[0]!;
    expect(String(address)).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\//);
    expect(init!.headers).toMatchObject({ 'x-goog-api-key': 'the-key' });
    expect(JSON.stringify([...answer.headers])).not.toContain('the-key');
  });

  it('keeps the connection busy while Google thinks', async () => {
    const google = async () => {
      await new Promise((done) => setTimeout(done, 60));
      return json({ steps: [] });
    };
    const text = await askGemini(ask('{}'), 'k', google, 10).text();
    expect(text).toMatch(/^ +\{/);
    expect(JSON.parse(text)).toEqual({ steps: [] });
  });

  it('leaves Google alone while its answer comes in, and stops it when the player leaves', async () => {
    let stopped: AbortSignal | undefined;
    const slowly: typeof fetch = async (_, init) => {
      stopped = init!.signal!;
      const body = new ReadableStream({
        async start(controller) {
          for (const piece of ['{"steps"', ':[]}']) {
            await new Promise((done) => setTimeout(done, 20));
            controller.enqueue(new TextEncoder().encode(piece));
          }
          controller.close();
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'application/json' } });
    };
    expect(await askGemini(ask('{}'), 'k', slowly).json()).toEqual({ steps: [] });
    expect(stopped!.aborted).toBe(false);

    const never: typeof fetch = (_, init) => {
      stopped = init!.signal!;
      return new Promise(() => {});
    };
    await askGemini(ask('{}'), 'k', never, 5).body!.cancel();
    await vi.waitFor(() => expect(stopped!.aborted).toBe(true));
  });

  it('passes a refusal on, and turns a broken connection into one', async () => {
    const full = async () => json({ error: { code: 'quota_exceeded' } }, 429);
    expect(answerText(await askGemini(ask('{}'), 'k', full).text())).toEqual({
      problem: 'daily-limit',
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = async () => {
      throw new Error('secret page text');
    };
    expect(answerText(await askGemini(ask('{}'), 'k', down).text())).toEqual({ problem: 'busy' });
    expect(JSON.stringify(quiet.mock.calls)).not.toContain('secret');
    quiet.mockRestore();
  });

  it('refuses what is not a question or is too large', () => {
    const never = vi.fn<typeof fetch>();
    expect(askGemini(ask('x', { 'Content-Type': 'text/plain' }), 'k', never).status).toBe(415);
    expect(askGemini(ask('x', { 'Content-Length': '99000000' }), 'k', never).status).toBe(413);
    expect(never).not.toHaveBeenCalled();
  });
});

describe('Google’s answer', () => {
  it('gives the model’s text without its thoughts', () => {
    const steps = [
      { type: 'thought', content: [{ type: 'text', text: 'hm' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"a":1}' }] },
    ];
    expect(answerText(JSON.stringify({ steps }))).toEqual({ text: '{"a":1}' });
  });

  it.each([
    ['rate_limit_exceeded', 'busy'],
    ['authentication', 'key'],
    ['model_not_found', 'model'],
    ['prohibited_content', 'unreadable'],
  ])('explains %s', (code, problem) => {
    expect(answerText(JSON.stringify({ error: { code } }))).toEqual({ problem });
  });

  it('knows the daily limit, whatever its code', () => {
    const message = 'Rate limit exceeded (limit: 20 requests per day on Free Tier).';
    const error = { code: 'rate_limit_exceeded', message };
    expect(answerText(JSON.stringify({ error }))).toEqual({ problem: 'daily-limit' });
  });

  it('survives half an answer', () => {
    expect(answerText('   {"steps":[')).toEqual({ problem: 'unreadable' });
    expect(answerText('{"steps":[]}')).toEqual({ problem: 'unreadable' });
  });
});

describe('reading a board', () => {
  const room = (key: string, name: string) => ({ key, name, floor: 'wood', confidence: 'high' });
  const chair = { type: 'chair', name: 'Chair', squares: ['1,2'], confidence: 'medium' };
  const board = {
    roomMap: [
      ['A', 'A'],
      ['B', '.'],
    ],
    rooms: [room('A', 'Hall'), room('B', 'Den')],
    otherFloors: [{ floor: 'water', squares: ['2,1'] }],
    openings: [{ kind: 'door', square: '1,1', side: 'bottom', confidence: 'high' }],
  };
  const whole: Part = { rows: [0, 2], columns: [0, 2] };

  it('counts squares from the top left, from 0', () => {
    expect(readRooms(JSON.stringify(board), 2, 2)).toEqual({
      roomOf: { '0,0': 0, '0,1': 0, '1,0': 1 },
      missing: ['1,1'],
      rooms: [
        { name: 'Hall', floor: 'wood', sure: 'high' },
        { name: 'Den', floor: 'wood', sure: 'high' },
      ],
      floors: { '1,0': 'water' },
      openings: [{ edge: 'h:1:0', kind: 'door', sure: 'high' }],
      dropped: 0,
    });
    expect(readObjects(JSON.stringify({ objects: [chair] }), whole)).toEqual({
      objects: [{ type: 'chair', name: 'Chair', squares: ['0,1'], sure: 'medium' }],
      dropped: 0,
    });
  });

  it('leaves out what makes no sense and keeps the rest', () => {
    const odd = { ...chair, type: 'spaceship', name: 'Rocket' };
    const objects = [chair, odd, { ...chair, squares: ['9,9'] }, { type: 'chair' }, 7];
    const found = readObjects(JSON.stringify({ objects }), whole)!;
    expect(found.objects.map(({ type }) => type)).toEqual(['chair', 'other']);
    expect(found.dropped).toBe(3);
    const short = readRooms(
      JSON.stringify({ ...board, roomMap: [['A', 'Z']], openings: null }),
      2,
      2,
    )!;
    expect(short.roomOf).toEqual({ '0,0': 0, '0,1': 2 });
    expect(short.rooms[2]).toEqual({ name: '', sure: 'low' });
  });

  it('gives nothing for something else entirely', () => {
    for (const text of ['', 'Sorry!', '[]', '{}', '{"roomMap":"A"}']) {
      expect(readRooms(text, 2, 2)).toBeUndefined();
      expect(readObjects(text, whole)).toBeUndefined();
    }
  });
});

describe('reading the clues', () => {
  const person = { name: 'Ann', clue: 'She sat.', isVictim: false, group: '', confidence: 'high' };

  it('keeps text as text, and marks a gap as unsure', () => {
    const people = [person, { ...person, clue: 'He was [?] a <b>shelf</b>.' }];
    const found = readText(JSON.stringify({ title: 'Zoo', people }))!;
    expect(found.people.map(({ sure }) => sure)).toEqual(['high', 'low']);
    expect(found.people[1]!.clue).toBe('He was [?] a <b>shelf</b>.');
    expect(found.generalClues).toEqual([]);
  });

  it('drops fields nobody asked for', () => {
    const answer = { title: 'Zoo', murderer: 'Ann', people: [{ ...person, square: '1,1' }] };
    expect(JSON.stringify(readText(JSON.stringify(answer)))).not.toMatch(/murderer|square/);
  });
});

describe('measuring lines', () => {
  it('tells walls from thin lines in uneven light', () => {
    const size = 480;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [u, v] = [(x + 0.5) / 80, (y + 0.5) / 80];
        const offX = Math.abs(u - Math.round(u));
        const offY = Math.abs(v - Math.round(v));
        let light = 220;
        if (Math.min(offX, offY) < 0.013) light = 40;
        if (offX < 0.05 && Math.round(u) === 2) light = 30;
        if (offY < 0.05 && Math.round(v) === 4 && u > 2) light = 30;
        const at = (y * size + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = light * (0.5 + 0.5 * (x / size));
      }
    }
    const photo: Pixels = { data, width: size, height: size };
    const corners = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const lines = measureLines(straighten(photo, corners, 480, 480), 6, 6, 0);
    const thick = [...lines].filter(([, share]) => share > 0.6).map(([edge]) => edge);
    const across = [2, 3, 4, 5].map((column) => `h:4:${column}`);
    const down = [0, 1, 2, 3, 4, 5].map((row) => `v:${row}:2`);
    expect(thick.sort()).toEqual([...across, ...down].sort());
    expect(measureRooms(lines, 6, 6).count).toBe(3);
  });

  it('keeps rooms apart when art hides a piece of wall, and whole beside a dark object', () => {
    const lines = new Map<string, number>();
    for (let row = 0; row < 6; row++) {
      for (let column = 0; column < 6; column++) {
        if (row > 0) lines.set(`h:${row}:${column}`, 0);
        if (column > 0) lines.set(`v:${row}:${column}`, column === 3 ? 1 : 0);
      }
    }
    lines.set('v:2:3', 0);
    lines.set('h:1:0', 1);
    const { areaOf, count } = measureRooms(lines, 6, 6, new Set(['5,5']));
    expect(count).toBe(2);
    expect(areaOf['2,2']).not.toBe(areaOf['2,3']);
    expect(areaOf['0,0']).toBe(areaOf['5,2']);
    expect(areaOf).not.toHaveProperty('5,5');
  });
});
