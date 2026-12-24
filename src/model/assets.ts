import {
  customObjectSchema,
  pictureDataSchema,
  setCustomObjects,
  type CustomObject,
} from './customObjects.ts';
import type { Puzzle } from './puzzle.ts';

/**
 * What boards point to but don't contain: the player's own objects, and portrait pictures by id.
 * A picture never changes under its id; a new crop gets a new one.
 */
export interface Assets {
  customObjects: CustomObject[];
  pictures: Record<string, string>;
}

let known: Assets = { customObjects: [], pictures: {} };

/** Puts them where drawing can find them by id. */
export function setAssets(assets: Assets): void {
  known = assets;
  setCustomObjects(assets.customObjects);
}

export const pictureById = (id: string): string | undefined => known.pictures[id];

/** The part of the assets that these boards need. */
export function usedAssets(puzzles: Puzzle[], { customObjects, pictures }: Assets): Assets {
  const types = new Set(
    puzzles.flatMap((p) => p.grids.flatMap((grid) => grid.objects.map((object) => object.type))),
  );
  const ids = new Set(
    puzzles.flatMap((p) =>
      p.people.flatMap(({ portrait }) => (portrait?.kind === 'picture' ? portrait.pictureId : [])),
    ),
  );
  return {
    customObjects: customObjects.filter((object) => types.has(object.id)),
    pictures: Object.fromEntries(Object.entries(pictures).filter(([id]) => ids.has(id))),
  };
}

/** Takes the readable assets out of a file and leaves the rest. */
export function readAssets(customObjects: unknown, pictures: unknown): Assets {
  const objects = (Array.isArray(customObjects) ? customObjects : []).flatMap((item) => {
    const parsed = customObjectSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  const entries = typeof pictures === 'object' && pictures !== null ? Object.entries(pictures) : [];
  return {
    customObjects: objects,
    pictures: Object.fromEntries(
      entries.flatMap(([id, data]) => {
        const parsed = pictureDataSchema.safeParse(data);
        return parsed.success && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? [[id, parsed.data]] : [];
      }),
    ),
  };
}
