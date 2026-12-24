import type { Env } from '../../server/env.ts';
import { answer, guarded, refuse } from '../../server/http.ts';
import { listChanges } from '../../server/records.ts';

/** What changed after the last change this device saw. */
export const onRequestGet: PagesFunction<Env> = ({ request, env }) =>
  guarded(async () => {
    const since = Number(new URL(request.url).searchParams.get('since') ?? 0);
    if (!Number.isSafeInteger(since) || since < 0) return refuse(400, 'Not a change number');
    return answer(await listChanges(env.DB!, since));
  });
