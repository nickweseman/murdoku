import type { AccessEnv } from './access.ts';

/** Bindings and settings configured on the Pages project. */
export interface Env extends AccessEnv {
  DB?: D1Database;
  PHOTOS?: R2Bucket;
  /** An encrypted secret. Only ever sent to Google. */
  GEMINI_API_KEY?: string;
}
