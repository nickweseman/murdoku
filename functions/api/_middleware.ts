import type { Env } from '../../server/env.ts';
import { refuse } from '../../server/http.ts';

/** Runs before every /api route. */
export const onRequest: PagesFunction<Env> = async ({ request, next }) => {
  // Another website can't add this header, so it can't make the player's browser change anything.
  const reads = request.method === 'GET' || request.method === 'HEAD';
  if (!reads && request.headers.get('X-Requested-With') !== 'XMLHttpRequest') {
    return refuse(403, 'Not allowed');
  }
  return next();
};
