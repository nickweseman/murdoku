import type { Env } from '../../server/env.ts';
import { refuse } from '../../server/http.ts';
import { askGemini } from '../../server/gemini.ts';

/** Passes a question about page photos on to Google. */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.GEMINI_API_KEY) return refuse(503, 'Reading is not configured');
  return askGemini(request, env.GEMINI_API_KEY);
};
