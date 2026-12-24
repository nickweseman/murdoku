// Keeps the app's own files on the device, so it opens without a connection and with an expired
// sign-in. The build fills in the two constants. Boards, marks and /api never go through here.

/** Changes whenever a file does. */
const VERSION = '__VERSION__';
/** Every built file besides the page itself. */
const FILES = ['__FILES__'];

const PREFIX = 'murdoku-app-';
const CACHE = PREFIX + VERSION;

async function download(path) {
  const response = await fetch(path, { cache: 'no-store', credentials: 'same-origin' });
  // With an expired sign-in every address leads to the sign-in page. That must never be kept.
  if (!response.ok || response.redirected) throw new Error(`Couldn't get ${path}`);
  return response;
}

/** During a deploy the server can still have the previous page, or answer with a page for a file. */
async function store() {
  const page = await download('/');
  const text = await page.clone().text();
  const scripts = FILES.filter((path) => path.startsWith('/assets/'));
  if (!scripts.every((path) => text.includes(path)))
    throw new Error('This page is from another build');
  const files = await Promise.all(
    FILES.map(async (path) => {
      const response = await download(path);
      if (response.headers.get('Content-Type')?.includes('text/html')) {
        throw new Error(`Got a page for ${path}`);
      }
      return [path, response];
    }),
  );
  const cache = await caches.open(CACHE);
  await Promise.all([...files, ['/', page]].map(([path, response]) => cache.put(path, response)));
}

// If anything is missing the install fails, the version in use stays, and the browser tries later.
self.addEventListener('install', (event) => event.waitUntil(store()));

self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      ),
  ),
);

// A new version waits until the player asks for it.
self.addEventListener('message', (event) => {
  if (event.data === 'use-now') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Signing in happens under these addresses, so they must always reach the server.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/')) return;
  const path = request.mode === 'navigate' ? '/' : url.pathname + url.search;
  if (path !== '/' && !FILES.includes(path)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(path))
      .then((found) => found ?? fetch(request)),
  );
});
