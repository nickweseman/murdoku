import type { Person } from './puzzle.ts';

/** Choices for a portrait built from parts. The drawings are in components/Portrait.tsx. */
export const PORTRAIT_PARTS = {
  skin: ['#f6d7bd', '#eec09a', '#d79f73', '#b57a4e', '#8a5636', '#5f3a26'],
  hair: ['none', 'short', 'side', 'curly', 'spiky', 'bob', 'long', 'bun', 'ponytail'],
  hairColor: ['#2f2430', '#5b3a25', '#a5672f', '#e0b04f', '#c2502e', '#b9b4ae', '#f2efe8'],
  hat: ['none', 'cap', 'fedora', 'top', 'sun', 'beanie', 'crown', 'cowboy'],
  glasses: ['none', 'round', 'square', 'dark', 'monocle'],
  beard: ['none', 'moustache', 'goatee', 'full', 'stubble'],
  clothes: ['#4d84b5', '#b9574d', '#5c9a5f', '#7a5a94', '#e0a83f', '#3f3a4c', '#d6d2cb', '#d98cab'],
} as const;

export type PartName = keyof typeof PORTRAIT_PARTS;
export type Parts = Record<PartName, string>;
export const PART_NAMES: { part: PartName; label: string }[] = [
  { part: 'skin', label: 'Skin' },
  { part: 'hair', label: 'Hair' },
  { part: 'hairColor', label: 'Hair color' },
  { part: 'hat', label: 'Hat' },
  { part: 'glasses', label: 'Glasses' },
  { part: 'beard', label: 'Beard' },
  { part: 'clothes', label: 'Clothes' },
];

function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.codePointAt(0)!, 16777619);
  return value >>> 0;
}

/** A face for somebody without a portrait. The same person always gets the same one. */
export function defaultParts({ id, gender }: Pick<Person, 'id' | 'gender'>): Parts {
  const pick = <T extends string>(part: string, options: readonly T[]) =>
    options[hash(`${part} ${id}`) % options.length]!;
  const hair = {
    man: ['short', 'side', 'curly', 'spiky'],
    woman: ['bob', 'long', 'bun', 'ponytail', 'curly'],
  };
  return {
    skin: pick('skin', PORTRAIT_PARTS.skin),
    hair: pick('hair', gender ? hair[gender] : PORTRAIT_PARTS.hair.slice(1)),
    hairColor: pick('hairColor', PORTRAIT_PARTS.hairColor.slice(0, 5)),
    hat: 'none',
    glasses: pick('glasses', ['none', 'none', 'none', 'round', 'square']),
    beard:
      gender === 'man' ? pick('beard', ['none', 'none', 'moustache', 'full', 'goatee']) : 'none',
    clothes: pick('clothes', PORTRAIT_PARTS.clothes),
  };
}

/** Saved parts, with the default for any that are missing or unknown. */
export function partsOf(person: Pick<Person, 'id' | 'gender' | 'portrait'>): Parts {
  const parts = defaultParts(person);
  if (person.portrait?.kind !== 'parts') return parts;
  for (const { part } of PART_NAMES) {
    const saved = person.portrait.parts[part];
    if (saved && (PORTRAIT_PARTS[part] as readonly string[]).includes(saved)) parts[part] = saved;
  }
  return parts;
}
