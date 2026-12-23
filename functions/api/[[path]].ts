import type { Env } from '../../server/env.ts';

/** Unknown /api addresses. Without this, Pages would answer them with the app's own page. */
export const onRequest: PagesFunction<Env> = () =>
  Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
