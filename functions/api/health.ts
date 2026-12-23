import type { Env } from '../../server/env.ts';

async function works(check: () => Promise<unknown>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch (error) {
    console.error('Health check failed', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const { DB, PHOTOS } = env;
  const [database, pictures] = await Promise.all([
    // Reads a real table, so a database without its migrations counts as not working.
    DB ? works(() => DB.prepare('SELECT COUNT(*) FROM puzzles').first()) : false,
    PHOTOS ? works(() => PHOTOS.head('health-check')) : false,
  ]);
  return Response.json({ database, pictures }, { headers: { 'Cache-Control': 'no-store' } });
};
