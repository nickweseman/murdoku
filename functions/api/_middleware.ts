import { authorize } from '../../server/access.ts';
import type { Env } from '../../server/env.ts';

/** Runs before every /api route. */
export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  let decision: Awaited<ReturnType<typeof authorize>>;
  try {
    decision = await authorize(request, env);
  } catch (error) {
    console.error('Access check failed', error instanceof Error ? error.message : 'unknown error');
    return refuse(503, 'Sign-in could not be checked');
  }
  if (decision === 'not-configured') return refuse(503, 'Sign-in is not configured');
  if (decision === 'denied') return refuse(401, 'Sign-in required');
  return next();
};

function refuse(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}
