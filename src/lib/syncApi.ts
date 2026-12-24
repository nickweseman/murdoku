import {
  decodeRecord,
  encodeRecord,
  type Changes,
  type Kind,
  type PullInfo,
  type PushInfo,
  type PushResult,
  type RecordBody,
} from '../../server/wire.ts';

export type SyncProblem =
  /** No connection, or no answer. */
  | 'offline'
  | 'signed-out'
  /** The server answered, but can't do it now. */
  | 'trouble'
  /** This record can't be saved, however often it's tried. The rest can. */
  | 'refused';

export class SyncError extends Error {
  constructor(readonly problem: SyncProblem) {
    super(problem);
  }
}

export type PictureKind = 'page' | 'object' | 'portrait';

/** The server as syncing sees it. Every call throws a SyncError when it doesn't work out. */
export interface SyncApi {
  changes(since: number): Promise<Changes>;
  /** Undefined when it doesn't exist. */
  pull(
    kind: Kind,
    id: string,
    have?: { steps: number; generation: string | null },
  ): Promise<{ info: PullInfo; body: RecordBody } | undefined>;
  push(kind: Kind, id: string, info: PushInfo, body: RecordBody): Promise<PushResult>;
  /** With `since`, only if no marks were added to the board after that change. */
  remove(kind: Kind, id: string, pushId: string, base: number, since?: number): Promise<PushResult>;
  putPicture(id: string, data: string, kind: PictureKind): Promise<void>;
  /** As a data URL. Undefined when it doesn't exist. */
  getPicture(id: string): Promise<string | undefined>;
}

const TIMEOUT_MS = 30_000;

export function createApi(fetcher: typeof fetch = (...args) => fetch(...args)): SyncApi {
  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(`/api/${path}`, {
        ...init,
        // An expired Access login answers with a redirect to another site. Don't follow it.
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'X-Requested-With': 'XMLHttpRequest', ...init.headers },
      });
    } catch {
      throw new SyncError('offline');
    }
    if (response.type === 'opaqueredirect' || response.status === 401) {
      throw new SyncError('signed-out');
    }
    if (response.ok || response.status === 404 || response.status === 409) return response;
    throw new SyncError([400, 413, 415].includes(response.status) ? 'refused' : 'trouble');
  }

  /** A connection that drops halfway through an answer counts as offline. */
  const read = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch {
      throw new SyncError('offline');
    }
  };
  const json = async <T>(response: Response) => {
    if (response.status === 404) throw new SyncError('trouble');
    return read(response.json() as Promise<T>);
  };

  return {
    changes: async (since) => json(await call(`changes?since=${since}`)),
    async pull(kind, id, have) {
      const query = have
        ? `?steps=${have.steps}${have.generation ? `&generation=${have.generation}` : ''}`
        : '';
      const response = await call(`records/${kind}/${id}${query}`);
      if (response.status === 404) return undefined;
      const record = decodeRecord(await read(response.text()));
      if (!record) throw new SyncError('trouble');
      return { info: record.info as unknown as PullInfo, body: record.body };
    },
    push: async (kind, id, info, body) =>
      json(await call(`records/${kind}/${id}`, { method: 'PUT', body: encodeRecord(info, body) })),
    async remove(kind, id, pushId, base, since) {
      const query = `push=${pushId}&base=${base}${since === undefined ? '' : `&since=${since}`}`;
      return json(await call(`records/${kind}/${id}?${query}`, { method: 'DELETE' }));
    },
    async putPicture(id, data, kind) {
      const [, type, base64] = /^data:([^;]+);base64,(.*)$/s.exec(data) ?? [];
      if (!type || !base64) throw new SyncError('refused');
      let binary: string;
      try {
        binary = atob(base64);
      } catch {
        // Damaged, so it will never work. The others mustn't wait for it.
        throw new SyncError('refused');
      }
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      await json(
        await call(`pictures/${id}?kind=${kind}`, {
          method: 'PUT',
          body: bytes,
          headers: { 'Content-Type': type },
        }),
      );
    },
    async getPicture(id) {
      const response = await call(`pictures/${id}`);
      if (response.status === 404) return undefined;
      const bytes = new Uint8Array(await read(response.arrayBuffer()));
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return `data:${response.headers.get('Content-Type')};base64,${btoa(binary)}`;
    },
  };
}
