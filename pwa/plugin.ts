import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const read = (name: string) => readFileSync(new URL(name, import.meta.url));

/** Fills in what the service worker keeps. `contents` holds everything that should count as a change. */
export function serviceWorker(files: string[], contents: (string | Uint8Array)[]): string {
  const hash = createHash('sha256');
  for (const content of [...files, ...contents]) hash.update(content);
  return read('service-worker.js')
    .toString()
    .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
    .replace("['__FILES__']", JSON.stringify(files));
}

/** Writes `sw.js`, and puts the home-screen icon in the page. */
export function offline(): Plugin {
  return {
    name: 'offline',
    enforce: 'post',
    // A phone may fetch the icon without the sign-in cookie, so it can't be a file of its own.
    transformIndexHtml: () => [
      {
        tag: 'link',
        attrs: {
          rel: 'apple-touch-icon',
          href: `data:image/png;base64,${read('home-screen-icon.png').toString('base64')}`,
        },
        injectTo: 'head',
      },
    ],
    generateBundle(_, bundle) {
      const built = Object.values(bundle).filter(
        (file) =>
          file.fileName !== 'index.html' &&
          // Parts that are fetched when needed, such as the photo converter, aren't named in the page.
          !(file.type === 'chunk' && file.isDynamicEntry),
      );
      const page = bundle['index.html'];
      if (page?.type !== 'asset') this.error('The page has to be built before the service worker.');
      const fixed = readdirSync(new URL('../public/', import.meta.url)).filter(
        (name) => name !== '_headers',
      );
      const files = [...built.map((file) => file.fileName), ...fixed].map((name) => `/${name}`);
      const contents = [page.source, ...fixed.map((name) => read(`../public/${name}`))];
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: serviceWorker(files.sort(), contents),
      });
    },
  };
}
