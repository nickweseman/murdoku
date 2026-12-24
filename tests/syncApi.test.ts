import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/lib/syncApi.ts';

describe('sending a picture', () => {
  it('refuses damaged data, so the rest of the queue goes on', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({}));
    const api = createApi(fetcher);
    await expect(
      api.putPicture('face', 'data:image/png;base64,not base64!', 'portrait'),
    ).rejects.toMatchObject({ problem: 'refused' });
    expect(fetcher).not.toHaveBeenCalled();
    await api.putPicture('face', 'data:image/png;base64,AAAA', 'portrait');
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

describe('deleting', () => {
  it('says how far this device has looked, unless the player already decided', async () => {
    const asked: string[] = [];
    const api = createApi(async (address) => {
      asked.push(String(address));
      return Response.json({ state: 'saved', revision: 0, change: 1 });
    });
    await api.remove('puzzle', 'zoo', 'p1', 3, 40);
    await api.remove('puzzle', 'zoo', 'p2', 3);
    expect(asked).toEqual([
      '/api/records/puzzle/zoo?push=p1&base=3&since=40',
      '/api/records/puzzle/zoo?push=p2&base=3',
    ]);
  });
});
