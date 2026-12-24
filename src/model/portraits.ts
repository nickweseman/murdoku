import type { Person } from './puzzle.ts';

/** Choices for a portrait built from parts. The drawings are in components/Portrait.tsx. */
export const PORTRAIT_PARTS = {
  skin: [
    ...['#f6d7bd', '#eec09a', '#d79f73', '#b57a4e', '#8a5636', '#5f3a26'],
    ...['#9fb79c', '#86b5b0'],
  ],
  hair: [
    ...['none', 'short', 'side', 'curly', 'spiky', 'bob', 'long', 'bun', 'ponytail'],
    ...['buzz', 'receding', 'fringe', 'afro', 'dreads', 'braids', 'side-ponytail', 'pigtails'],
    ...['mohawk'],
  ],
  hairColor: [
    ...['#2f2430', '#5b3a25', '#a5672f', '#e0b04f', '#c2502e', '#b9b4ae', '#f2efe8'],
    ...['#fbe26a', '#4d84b5', '#5fa86a', '#e58ab4', '#8f6bb5'],
  ],
  hat: [
    ...['none', 'cap', 'fedora', 'top', 'sun', 'beanie', 'crown', 'cowboy'],
    ...['backwards-cap', 'bowler', 'headband', 'bandana', 'hood', 'helmet', 'hard-hat', 'santa'],
    ...['captain'],
  ],
  glasses: ['none', 'round', 'square', 'dark', 'monocle'],
  beard: ['none', 'moustache', 'goatee', 'full', 'stubble'],
  face: ['none', 'mask', 'bandit', 'cowl', 'eyepatch', 'cigarette', 'bandage'],
  clothes: [
    ...['#4d84b5', '#b9574d', '#5c9a5f', '#7a5a94', '#e0a83f', '#3f3a4c', '#d6d2cb', '#d98cab'],
    ...['#fbfaf5', '#ee8448', '#4fa9a3', '#8a5a3c'],
  ],
  outfit: [
    ...['plain', 'shirt', 'suit', 'scarf', 'stripes', 'plaid', 'coat', 'overalls', 'hoodie'],
    ...['necklace'],
  ],
} satisfies Record<string, string[]>;

export type PartName = keyof typeof PORTRAIT_PARTS;
export type Parts = Record<PartName, string>;
export const PART_NAMES: { part: PartName; label: string }[] = [
  { part: 'skin', label: 'Skin' },
  { part: 'hair', label: 'Hair' },
  { part: 'hairColor', label: 'Hair color' },
  { part: 'hat', label: 'Hat' },
  { part: 'glasses', label: 'Glasses' },
  { part: 'beard', label: 'Beard' },
  { part: 'face', label: 'On the face' },
  { part: 'clothes', label: 'Clothes color' },
  { part: 'outfit', label: 'Clothes' },
];

function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.codePointAt(0)!, 16777619);
  return value >>> 0;
}

/**
 * A face for somebody without a portrait. The same person always gets the same one, so these choose from
 * the first options only: a longer list would give everybody another face.
 */
export function defaultParts({ id, gender }: Pick<Person, 'id' | 'gender'>): Parts {
  const pick = <T extends string>(part: string, options: readonly T[]) =>
    options[hash(`${part} ${id}`) % options.length]!;
  const hair = {
    man: ['short', 'side', 'curly', 'spiky'],
    woman: ['bob', 'long', 'bun', 'ponytail', 'curly'],
  };
  return {
    skin: pick('skin', PORTRAIT_PARTS.skin.slice(0, 6)),
    hair: pick('hair', gender ? hair[gender] : PORTRAIT_PARTS.hair.slice(1, 9)),
    hairColor: pick('hairColor', PORTRAIT_PARTS.hairColor.slice(0, 5)),
    hat: 'none',
    glasses: pick('glasses', ['none', 'none', 'none', 'round', 'square']),
    beard:
      gender === 'man' ? pick('beard', ['none', 'none', 'moustache', 'full', 'goatee']) : 'none',
    face: 'none',
    clothes: pick('clothes', PORTRAIT_PARTS.clothes.slice(0, 8)),
    outfit: 'plain',
  };
}

/** Saved parts, with the default for any that are missing or unknown. */
export function partsOf(person: Pick<Person, 'id' | 'gender' | 'portrait'>): Parts {
  const parts = defaultParts(person);
  if (person.portrait?.kind !== 'parts') return parts;
  for (const { part } of PART_NAMES) {
    const saved = person.portrait.parts[part];
    if (saved && PORTRAIT_PARTS[part].includes(saved)) parts[part] = saved;
  }
  return parts;
}
