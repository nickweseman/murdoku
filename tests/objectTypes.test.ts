import { describe, expect, it } from 'vitest';
import { hasArt } from '../src/components/ObjectArt.tsx';
import { OBJECT_TYPES, searchTypes, suggestTypes, THEMES } from '../src/model/objectTypes.ts';
import { idSchema } from '../src/model/puzzle.ts';

describe('palette', () => {
  it('has a picture, a valid id and a theme for every object', () => {
    expect(new Set(OBJECT_TYPES.map((t) => t.id)).size).toBe(OBJECT_TYPES.length);
    for (const type of OBJECT_TYPES) {
      expect(hasArt(type.id), type.id).toBe(true);
      expect(idSchema.safeParse(type.id).success, type.id).toBe(true);
      expect(
        type.themes.every((theme) => THEMES.includes(theme)),
        type.id,
      ).toBe(true);
    }
    for (const theme of THEMES) {
      expect(OBJECT_TYPES.filter((t) => t.themes.includes(theme)).length, theme).toBeGreaterThan(4);
    }
  });

  it('keeps the occupancy from the legend and the owner', () => {
    const occupied = (id: string) => OBJECT_TYPES.find((t) => t.id === id)!.canBeOccupied;
    for (const id of ['chair', 'bed', 'car', 'sofa', 'rug']) expect(occupied(id), id).toBe(true);
    for (const id of ['television', 'shelf', 'box', 'table', 'shrub', 'stove', 'lamp']) {
      expect(occupied(id), id).toBe(false);
    }
  });

  it('finds objects by the start of any word', () => {
    const ids = (search: string) => searchTypes(OBJECT_TYPES, search).map((t) => t.id);
    expect(ids('couch')).toEqual(['sofa']);
    expect(ids('hay b')).toEqual(['haybale']);
    expect(ids('zzz')).toEqual([]);
  });

  it('suggests objects from a room name', () => {
    expect(suggestTypes('Kitchen').map((t) => t.id)).toContain('stove');
    expect(suggestTypes('Bedrooms').map((t) => t.id)).toContain('bed');
    expect(suggestTypes('???')).toEqual([]);
    expect(suggestTypes('')).toEqual([]);
  });
});
