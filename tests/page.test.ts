import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('the page around the app', () => {
  it('asks again only for scripts and style sheets that didn’t arrive', () => {
    let onError = (_: object) => {};
    const added: Record<string, string>[] = [];
    const window = { addEventListener: (_: string, listener: never) => void (onError = listener) };
    const document = {
      createElement: (tagName: string) => ({ tagName }),
      head: { appendChild: (el: Record<string, string>) => void added.push(el) },
    };
    const script = /<script>([\s\S]*?)<\/script>/.exec(page)![1]!;
    new Function('window', 'document', 'setTimeout', script)(window, document, () => {});
    const fail = (tagName: string, rel?: string) => {
      const address = 'https://x.test/assets/a';
      const target = tagName === 'SCRIPT' ? { src: address } : { href: address, rel };
      onError({ target: { tagName, ...target } });
    };
    for (const rel of ['icon', 'modulepreload', 'preload', 'manifest']) fail('LINK', rel);
    expect(added).toEqual([]);
    fail('LINK', 'stylesheet');
    fail('SCRIPT');
    expect(added.map((el) => el.rel ?? el.type)).toEqual(['stylesheet', 'module']);
  });
});
