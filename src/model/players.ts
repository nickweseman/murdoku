import { z } from 'zod';
import type { Attempt } from './attempt.ts';
import { FIRST_PLAYER, idSchema } from './puzzle.ts';

/**
 * Who can be chosen at the top. It keeps people's marks apart and is no protection: anyone who can
 * open the app can pick either. The names aren't in this public code; the server tells them.
 */
export interface Player {
  id: string;
  name: string;
}

export const UNNAMED: Player[] = [
  { id: FIRST_PLAYER, name: 'Player 1' },
  { id: 'player-2', name: 'Player 2' },
];

const playersSchema = z
  .array(z.object({ id: idSchema, name: z.string().trim().min(1).max(30) }))
  .max(8)
  // Without the first player, the older marks would belong to nobody.
  .refine((players) => players.some(({ id }) => id === FIRST_PLAYER))
  .refine((players) => new Set(players.map(({ id }) => id)).size === players.length);

/** Undefined when it isn't a list of players. */
export const readPlayers = (value: unknown): Player[] | undefined =>
  playersSchema.safeParse(value).data;

export const playerOf = ({ player }: Pick<Attempt, 'player'>): string => player ?? FIRST_PLAYER;
