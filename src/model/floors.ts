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
];

export const floorType = (id: string): FloorType =>
  FLOORS.find((floor) => floor.id === id) ?? { id, name: id, color: '#ddd8cf' };
