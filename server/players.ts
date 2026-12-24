import type { Database } from './records.ts';

/** The names to choose from at the top, or null before they are set. The device checks them. */
export async function listPlayers(db: Database): Promise<unknown> {
  const [found] = await db.batch([db.prepare("SELECT value FROM settings WHERE key = 'players'")]);
  const [row] = (found?.results ?? []) as { value: string }[];
  return row ? JSON.parse(row.value) : null;
}
