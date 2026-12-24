import type { Env } from '../../server/env.ts';
import { answer, guarded } from '../../server/http.ts';
import { listPlayers } from '../../server/players.ts';

export const onRequestGet: PagesFunction<Env> = ({ env }) =>
  guarded(async () => answer(await listPlayers(env.DB!)));
