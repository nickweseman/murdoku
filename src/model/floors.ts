export interface FloorType {
  id: string;
  name: string;
  color: string;
  /** Lets the room's own color show, as the plain floor does. Outdoor floors keep their color. */
  tinted?: boolean;
}

/** Floor textures. All can be occupied. The patterns are drawn in BoardArt.tsx. */
export const FLOORS: FloorType[] = [
  { id: 'wood', name: 'Wood', color: '#d9a871', tinted: true },
  { id: 'tile', name: 'Tile', color: '#e9e6e0', tinted: true },
  { id: 'checker', name: 'Checkered', color: '#f3ead2', tinted: true },
  { id: 'carpet', name: 'Carpet', color: '#c98f8a', tinted: true },
  { id: 'stone', name: 'Stone', color: '#b9b4ae' },
  { id: 'concrete', name: 'Concrete', color: '#cfcfcb' },
  { id: 'grass', name: 'Grass', color: '#a9cf7e' },
  { id: 'flowers', name: 'Flowers', color: '#eaa4c4' },
  { id: 'wheat', name: 'Wheat', color: '#f0cb4b' },
  { id: 'dirt', name: 'Dirt', color: '#c19a72' },
  { id: 'sand', name: 'Sand', color: '#f1dda6' },
  { id: 'snow', name: 'Snow', color: '#eef5fa' },
  { id: 'ice', name: 'Ice', color: '#cfe9f3' },
  { id: 'water', name: 'Water', color: '#86c5e3' },
  { id: 'road', name: 'Road', color: '#9b9ba3' },
  { id: 'lava', name: 'Lava', color: '#ee7f45' },
  { id: 'planks', name: 'Wide planks', color: '#c9955f', tinted: true },
  { id: 'boards', name: 'Old boards', color: '#a98a6d', tinted: true },
  { id: 'smalltile', name: 'Small tiles', color: '#dfe6e4', tinted: true },
  { id: 'diamond', name: 'Diamond tile', color: '#e6dcc8', tinted: true },
  { id: 'lozenge', name: 'Lozenges', color: '#dccfe0', tinted: true },
  { id: 'cracked', name: 'Cracked tile', color: '#d3cfc6', tinted: true },
  { id: 'ornate', name: 'Ornate', color: '#d9b36a', tinted: true },
  { id: 'brick', name: 'Brick', color: '#c98268', tinted: true },
  { id: 'paving', name: 'Paving slabs', color: '#d8d0bd', tinted: true },
  { id: 'cobble', name: 'Cobblestone', color: '#aaa7a6' },
  { id: 'tallgrass', name: 'Tall grass', color: '#8fbf68' },
  { id: 'leaves', name: 'Autumn leaves', color: '#e3b04e' },
  { id: 'mud', name: 'Mud', color: '#94674a' },
  { id: 'marsh', name: 'Marsh', color: '#8fae8a' },
  { id: 'waves', name: 'Waves', color: '#5fa9d6' },
  { id: 'track', name: 'Race track', color: '#85858f' },
];

/** Ways to vary a floor. The first of each is the floor as it is, and isn't written down. */
export const TONES = [
  { id: 'n', name: 'Usual' },
  { id: 'l', name: 'Light', mix: '#ffffff', share: 0.38 },
  { id: 'd', name: 'Dark', mix: '#2a2430', share: 0.22 },
  { id: 'w', name: 'Warm', mix: '#f0a030', share: 0.3 },
  { id: 'c', name: 'Cool', mix: '#4d86d8', share: 0.28 },
] as const;
export const SIZES = [
  { id: 'm', name: 'Usual', scale: 1 },
  { id: 's', name: 'Fine', scale: 0.5 },
  { id: 'b', name: 'Bold', scale: 1.75 },
] as const;
export const TURNS = [
  { id: '0', name: 'No', degrees: 0 },
  { id: '1', name: 'Diagonal', degrees: 45 },
  { id: '2', name: 'Sideways', degrees: 90 },
] as const;

export interface FloorLook {
  base: string;
  tone: string;
  size: string;
  turn: string;
}

/**
 * A square's floor is a type, or a type with three letters for how it varies, such as `grass~ds1`. Being
 * one text, it needs no other field in saved boards.
 */
export function readFloor(id: string): FloorLook {
  const [base = '', look = ''] = id.split('~');
  const pick = (options: readonly { id: string }[], at: number) =>
    (options.find((option) => option.id === look[at]) ?? options[0]!).id;
  return { base, tone: pick(TONES, 0), size: pick(SIZES, 1), turn: pick(TURNS, 2) };
}

export function floorId({ base, tone, size, turn }: FloorLook): string {
  const look = tone + size + turn;
  return look === TONES[0].id + SIZES[0].id + TURNS[0].id ? base : `${base}~${look}`;
}

/** What to do to the pattern of a floor. Empty for one that isn't varied. */
export function floorTransform(id: string): string {
  const { size, turn } = readFloor(id);
  const scale = SIZES.find((option) => option.id === size)!.scale;
  const degrees = TURNS.find((option) => option.id === turn)!.degrees;
  return [degrees && `rotate(${degrees})`, scale !== 1 && `scale(${scale})`]
    .filter(Boolean)
    .join(' ');
}

function mixed(color: string, other: string, share: number): string {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) => Math.round(part(color, at) * (1 - share) + part(other, at) * share))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function floorType(id: string): FloorType {
  const look = readFloor(id);
  const base = FLOORS.find((floor) => floor.id === look.base);
  if (!base) return { id, name: look.base, color: '#ddd8cf' };
  const tone = TONES.find((option) => option.id === look.tone)!;
  return {
    ...base,
    id,
    color: 'mix' in tone ? mixed(base.color, tone.mix, tone.share) : base.color,
  };
}
