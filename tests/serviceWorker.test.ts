import { beforeEach, describe, expect, it } from 'vitest';
import { serviceWorker } from '../pwa/plugin.ts';

const FILES = ['/assets/app-1.js', '/icon.svg'];
const PAGE = '<script src="/assets/app-1.js"></script>';

type Answer = { body: string; type?: string; status?: number; redirected?: boolean };
let server: Record<string, Answer>;
let online: boolean;
let stored: Map<string, Map<string, Response>>;
let skipped: boolean;
let handlers: Record<string, (event: unknown) => void>;

function start(source = serviceWorker(FILES, [PAGE])) {
  handlers = {};
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (name: string, handler: (event: unknown) => void) =>
      void (handlers[name] = handler),
    skipWaiting: async () => void (skipped = true),
  };
  const caches = {
    open: async (name: string) => {
      const cache = stored.get(name) ?? new Map<string, Response>();
      stored.set(name, cache);
      return {
        put: async (path: string, response: Response) => void cache.set(path, response),
        match: async (path: string) => cache.get(path)?.clone(),
      };
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
  };
  const fetcher = async (target: string | { url: string }) => {
    if (!online) throw new TypeError('offline');
    const path = typeof target === 'string' ? target : new URL(target.url).pathname;
    const { body, type = 'text/plain', status = 200, redirected = false } = server[path]!;
    const response = new Response(body, { status, headers: { 'Content-Type': type } });
    Object.defineProperty(response, 'redirected', { value: redirected });
    return response;
  };
  new Function('self', 'caches', 'fetch', source)(self, caches, fetcher);
}

async function run(name: 'install' | 'activate') {
  let work: Promise<unknown> | undefined;
  handlers[name]!({ waitUntil: (promise: Promise<unknown>) => void (work = promise) });
  await work;
}

/** Undefined when the request goes to the server as if there were no service worker. */
async function ask(path: string, mode = 'cors', method = 'GET') {
  let answer: Promise<Response> | undefined;
  handlers.fetch!({
    request: { url: new URL(path, 'https://app.test').href, mode, method },
    respondWith: (promise: Promise<Response>) => void (answer = promise),
  });
  return answer && (await answer).text();
}

beforeEach(() => {
  online = true;
  skipped = false;
  stored = new Map();
  server = {
    '/': { body: PAGE, type: 'text/html' },
    '/assets/app-1.js': { body: 'code', type: 'text/javascript' },
    '/icon.svg': { body: 'icon', type: 'image/svg+xml' },
  };
  start();
});

describe('opening the app from the device', () => {
  it('works without a connection', async () => {
    await run('install');
    online = false;
    expect(await ask('/', 'navigate')).toBe(PAGE);
    expect(await ask('/anything', 'navigate')).toBe(PAGE);
    expect(await ask('/assets/app-1.js')).toBe('code');
  });

  it('leaves data, signing in and other sites alone', async () => {
    await run('install');
    expect(await ask('/api/changes?since=0')).toBeUndefined();
    expect(await ask('/api/sign-in', 'navigate')).toBeUndefined();
    expect(await ask('/cdn-cgi/access/authorized', 'navigate')).toBeUndefined();
    expect(await ask('https://elsewhere.test/', 'navigate')).toBeUndefined();
    expect(await ask('/', 'cors', 'POST')).toBeUndefined();
    // The page's own second try for a damaged file has to get past what is kept.
    expect(await ask('/assets/app-1.js?retry=1')).toBeUndefined();
  });
});

describe('what is kept', () => {
  it.each<[string, () => void]>([
    ['the sign-in page', () => (server['/']!.redirected = true)],
    ['an error', () => (server['/icon.svg']!.status = 500)],
    ['a page in place of a file', () => (server['/assets/app-1.js']!.type = 'text/html')],
    ['the page of another build', () => (server['/']!.body = '/assets/app-2.js')],
  ])('is never %s', async (_, spoil) => {
    spoil();
    await expect(run('install')).rejects.toThrow();
    expect(stored.size).toBe(0);
  });

  it('is replaced only when the new version takes over', async () => {
    await run('install');
    const [old] = stored.keys();
    stored.set('something-else', new Map());
    start(serviceWorker(FILES, ['changed']));
    await run('install');
    expect(stored.has(old!)).toBe(true);
    expect(skipped).toBe(false);
    handlers.message!({ data: 'use-now' });
    expect(skipped).toBe(true);
    await run('activate');
    expect(stored.has(old!)).toBe(false);
    expect(stored.size).toBe(2);
  });
});
