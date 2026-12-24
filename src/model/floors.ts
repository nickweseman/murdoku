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

export const floorType = (id: string): FloorType =>
  FLOORS.find((floor) => floor.id === id) ?? { id, name: id, color: '#ddd8cf' };
