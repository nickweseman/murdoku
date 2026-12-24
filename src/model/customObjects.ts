import { z } from 'zod';
import type { ObjectType } from './objectTypes.ts';
import { idSchema, timestampSchema } from './puzzle.ts';

/** A picture kept as text, so it can go into the database and into export files as it is. */
export const pictureDataSchema = z
  .string()
  .max(2_000_000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/);

/** The player's own palette object: a name with an emoji or a picture. */
export const customObjectSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(80),
  emoji: z.string().max(16).optional(),
  picture: pictureDataSchema.optional(),
  width: z.number().int().min(1).max(6),
  height: z.number().int().min(1).max(6),
  canBeOccupied: z.boolean(),
  /** Taken out of the palette. Boards that use it still show it. */
  hidden: z.boolean(),
  createdAt: timestampSchema,
});
export type CustomObject = z.infer<typeof customObjectSchema>;

/** Known custom objects. Drawing looks them up by id, the same way as the built-in types. */
const known = new Map<string, CustomObject>();

export function setCustomObjects(objects: CustomObject[]): void {
  known.clear();
  for (const object of objects) known.set(object.id, object);
}

export const customObject = (id: string): CustomObject | undefined => known.get(id);

export const asObjectType = (object: CustomObject): ObjectType => ({
  id: object.id,
  name: object.name,
  width: object.width,
  height: object.height,
  canBeOccupied: object.canBeOccupied,
  themes: [],
});
