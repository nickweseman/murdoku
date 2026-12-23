import { describe, expect, it } from 'vitest';
import { checkHealth } from '../src/lib/health.ts';

const answer = (res: Partial<Response>) => (async () => res) as unknown as typeof fetch;

describe('checkHealth', () => {
  it('reports each service', async () => {
    const fetcher = async () => Response.json({ database: true, pictures: false });
    expect(await checkHealth(fetcher)).toEqual({ state: 'ready', database: true, pictures: false });
  });

  it('tells an expired sign-in apart from an unreachable server', async () => {
    expect(await checkHealth(answer({ type: 'opaqueredirect', status: 0 }))).toEqual({
      state: 'signed-out',
    });
    expect(await checkHealth(answer({ status: 401 }))).toEqual({ state: 'signed-out' });
    expect(await checkHealth(answer({ status: 503, ok: false }))).toEqual({ state: 'unavailable' });
    const offline = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    expect(await checkHealth(offline)).toEqual({ state: 'unavailable' });
  });
});
