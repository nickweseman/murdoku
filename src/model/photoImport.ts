import { z } from 'zod';
import { idSchema, timestampSchema } from './puzzle.ts';

/** Record of reading a book page, kept so a failed or partial read loses nothing. */
const pointSchema = z.strictObject({ x: z.number(), y: z.number() });

export const photoImportSchema = z.strictObject({
  id: idSchema,
  puzzleId: idSchema.optional(),
  status: z.enum(['captured', 'read', 'partial', 'failed', 'accepted']),
  photoIds: z.array(idSchema).min(1).max(4),
  /** One entry per printed grid: its corners clockwise from the top left, in photo pixels. */
  grids: z.array(
    z.strictObject({
      photoId: idSchema,
      corners: z.tuple([pointSchema, pointSchema, pointSchema, pointSchema]),
    }),
  ),
  /** The model's answer exactly as received. Untrusted: only ever shown as plain text. */
  rawResult: z.string().optional(),
  /** Path of each item read, with the model's confidence from 0 to 1. */
  confidence: z.record(z.string(), z.number().min(0).max(1)),
  corrections: z.array(z.strictObject({ path: z.string(), value: z.json() })),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export type PhotoImport = z.infer<typeof photoImportSchema>;
