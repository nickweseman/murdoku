export interface ObjectType {
  id: string;
  name: string;
  /** Size in squares before rotation. */
  width: number;
  height: number;
  canBeOccupied: boolean;
  /** `box` can be made wider or longer. `shape` can also bend, into an L for example. */
  stretch?: 'box' | 'shape';
  /** Flat things, such as rugs, stay under everything else. */
  flat?: boolean;
  themes: Theme[];
  /** Other words that find it, including names of rooms it suits. */
  words?: string;
}

export const THEMES = [
  'Home',
  'Office',
  'Shop',
  'Garden',
  'Beach',
  'Street',
  'Zoo',
  'Farm',
  'Stone Age',
  'Medieval',
  'Egypt',
  'Pirate',
  'Wild West',
  'World',
] as const;
export type Theme = (typeof THEMES)[number];

type Extra = Pick<ObjectType, 'stretch' | 'flat'>;

/** `size` is width by height. A trailing `+` means people can occupy it. */
function type(
  id: string,
  name: string,
  size: string,
  themes: string,
  words = '',
  extra: Extra = {},
): ObjectType {
  const [width, height] = size.replace('+', '').split('x').map(Number) as [number, number];
  return {
    id,
    name,
    width,
    height,
    canBeOccupied: size.endsWith('+'),
    themes: themes.split(', ') as Theme[],
    words,
    ...extra,
  };
}
const box: Extra = { stretch: 'box' };
const shape: Extra = { stretch: 'shape' };

/**
 * Occupancy follows the official legend for chair, bed, car, television, shelf, box, table and shrub.
 * The owner confirmed sofa and rug (yes), and stove and lamp (no). The rest follow the same idea:
 * seats, vehicles and flat things can be occupied.
 */
export const OBJECT_TYPES: ObjectType[] = [
  type('chair', 'Chair', '1x1+', 'Home, Office, Shop', 'seat kitchen dining cafe restaurant'),
  type('table', 'Table', '1x1', 'Home, Office, Shop, Garden', 'kitchen dining cafe', shape),
  type('bed', 'Bed', '1x2+', 'Home', 'bedroom cabin quarters hotel hospital', box),
  type('sofa', 'Sofa', '2x1+', 'Home, Office', 'couch living lounge lobby salon', box),
  type('television', 'Television', '1x1', 'Home', 'tv living lounge bedroom'),
  type('shelf', 'Shelf', '1x1', 'Home, Office, Shop', 'bookcase library study', shape),
  type('box', 'Box', '1x1', 'Home, Office, Shop', 'parcel storage garage attic warehouse'),
  type('rug', 'Rug', '2x2+', 'Home', 'carpet living bedroom hall', { ...box, flat: true }),
  type('stove', 'Stove', '1x1', 'Home', 'cooker oven kitchen galley'),
  type('lamp', 'Lamp', '1x1', 'Home, Office', 'light bedroom living study'),
  type('counter', 'Counter', '1x1', 'Home, Shop', 'worktop kitchen galley bar', shape),
  type('armchair', 'Armchair', '1x1+', 'Home', 'seat living lounge library'),
  type('sink', 'Sink', '1x1', 'Home', 'basin kitchen bathroom washroom galley'),
  type('fridge', 'Fridge', '1x1', 'Home, Shop', 'refrigerator freezer kitchen galley'),
  type('bathtub', 'Bathtub', '1x2+', 'Home', 'bath bathroom spa jacuzzi'),
  type('toilet', 'Toilet', '1x1+', 'Home', 'bathroom restroom washroom wc'),
  type('plant', 'Plant', '1x1', 'Home, Office, Garden', 'pot living lobby conservatory salon'),
  type('fireplace', 'Fireplace', '2x1', 'Home, Medieval', 'living lounge hall'),
  type('piano', 'Piano', '2x1', 'Home, Wild West', 'music ballroom saloon living'),
  type('wardrobe', 'Wardrobe', '1x1', 'Home, Shop', 'closet bedroom dressing'),
  type('mirror', 'Mirror', '1x1', 'Home, Shop', 'bathroom dressing bedroom'),

  type('desk', 'Desk', '2x1', 'Office, Home', 'study classroom reception', box),
  type('computer', 'Computer', '1x1', 'Office, Shop', 'laptop study control bridge'),
  type('cabinet', 'Filing cabinet', '1x1', 'Office', 'drawers archive study'),
  type('printer', 'Printer', '1x1', 'Office', 'copier'),
  type('whiteboard', 'Whiteboard', '2x1', 'Office', 'meeting classroom'),
  type('safe', 'Safe', '1x1', 'Office, Shop', 'vault bank'),
  type('watercooler', 'Water cooler', '1x1', 'Office', 'break'),

  type('register', 'Cash register', '1x1', 'Shop', 'till checkout'),
  type('cart', 'Shopping cart', '1x1', 'Shop', 'trolley'),
  type('crate', 'Crate', '1x1', 'Shop, Farm, Pirate', 'storage warehouse dock cellar'),
  type('barrel', 'Barrel', '1x1', 'Shop, Farm, Medieval, Pirate, Wild West', 'cellar dock saloon'),
  type('clothesrack', 'Clothes rack', '2x1', 'Shop', 'fitting dressing'),
  type('display', 'Display case', '1x1', 'Shop', 'glass museum gallery jewel', shape),
  type('bar', 'Bar', '2x1', 'Shop, Wild West', 'pub saloon club casino', shape),

  type('shrub', 'Shrub', '1x1', 'Garden, Street', 'bush yard park'),
  type('tree', 'Tree', '1x1', 'Garden, Street, Farm', 'park yard forest'),
  type('flowerpot', 'Flowers', '1x1', 'Garden, Shop', 'pot balcony greenhouse'),
  type('fountain', 'Fountain', '2x2', 'Garden, Street', 'park courtyard plaza'),
  type('bench', 'Bench', '2x1+', 'Garden, Street, Zoo', 'seat park', box),
  type('hedge', 'Hedge', '1x1', 'Garden', 'bush maze park yard', shape),
  type('pond', 'Pond', '2x2+', 'Garden, Zoo, Farm', 'water pool park', { ...shape, flat: true }),
  type('beehive', 'Beehive', '1x1', 'Garden, Farm', 'bees'),
  type('wheelbarrow', 'Wheelbarrow', '1x1', 'Garden, Farm', 'shed'),
  type('birdbath', 'Birdbath', '1x1', 'Garden', 'yard'),
  type('fence', 'Fence', '1x1', 'Garden, Zoo, Farm', 'yard habitat', shape),

  type('umbrella', 'Umbrella', '1x1', 'Beach, Garden', 'parasol patio terrace'),
  type('towel', 'Towel', '1x2+', 'Beach', 'pool sundeck', { flat: true }),
  type('deckchair', 'Deck chair', '1x1+', 'Beach, Garden', 'seat pool sundeck patio'),
  type('palm', 'Palm tree', '1x1', 'Beach, Pirate, Egypt', 'island oasis'),
  type('sandcastle', 'Sandcastle', '1x1', 'Beach', ''),
  type('boat', 'Boat', '2x1+', 'Beach, Pirate', 'ship harbor dock lake sea', box),
  type('surfboard', 'Surfboard', '1x2+', 'Beach', ''),

  type('car', 'Car', '2x1+', 'Street', 'garage parking driveway', box),
  type('truck', 'Truck', '3x1+', 'Street, Farm', 'lorry van parking'),
  type('racecar', 'Race car', '1x1+', 'Street', 'track pit'),
  type('bicycle', 'Bicycle', '1x1+', 'Street', 'bike garage'),
  type('motorcycle', 'Motorcycle', '1x1+', 'Street', 'motorbike garage'),
  type('streetlight', 'Streetlight', '1x1', 'Street', 'lamppost park'),
  type('hydrant', 'Hydrant', '1x1', 'Street', 'fire'),
  type('trashcan', 'Trash can', '1x1', 'Street, Home, Office', 'bin garbage kitchen'),
  type('cone', 'Traffic cone', '1x1', 'Street', 'road works'),
  type('mailbox', 'Mailbox', '1x1', 'Street', 'post'),

  type('elephant', 'Elephant', '2x2', 'Zoo', 'savanna habitat'),
  type('giraffe', 'Giraffe', '1x2', 'Zoo', 'savanna habitat'),
  type('lion', 'Lion', '1x1', 'Zoo', 'savanna habitat den'),
  type('bear', 'Bear', '1x1', 'Zoo', 'habitat den forest'),
  type('monkey', 'Monkey', '1x1', 'Zoo', 'jungle habitat'),
  type('penguin', 'Penguin', '1x1', 'Zoo', 'ice arctic habitat'),
  type('shark', 'Shark', '1x1', 'Zoo, Beach', 'fish water sea habitat'),
  type('crocodile', 'Crocodile', '1x1', 'Zoo, Egypt', 'alligator reptile water habitat'),
  type('snake', 'Snake', '1x1', 'Zoo, Egypt', 'reptile terrarium'),
  type('parrot', 'Parrot', '1x1', 'Zoo, Pirate', 'bird aviary'),
  type('rock', 'Rock', '1x1', 'Zoo, Garden, Stone Age', 'boulder cave stone'),

  type('cow', 'Cow', '1x1', 'Farm', 'barn pasture field'),
  type('pig', 'Pig', '1x1', 'Farm', 'pigsty sty barn'),
  type('sheep', 'Sheep', '1x1', 'Farm', 'barn pasture field'),
  type('horse', 'Horse', '1x1+', 'Farm, Medieval, Wild West', 'stable barn'),
  type('chicken', 'Chicken', '1x1', 'Farm', 'coop hen barn'),
  type('haybale', 'Hay bale', '1x1', 'Farm, Wild West', 'straw barn stable'),
  type('tractor', 'Tractor', '2x1+', 'Farm', 'barn field'),
  type('windmill', 'Windmill', '1x1', 'Farm, World', 'mill field'),

  type('campfire', 'Campfire', '1x1', 'Stone Age, Wild West, Pirate', 'fire camp cave'),
  type('mammoth', 'Mammoth', '2x2', 'Stone Age', 'ice tundra'),
  type('totem', 'Totem', '1x1', 'Stone Age, World', ''),
  type('bones', 'Bones', '1x1', 'Stone Age, Pirate', 'cave'),
  type('hut', 'Hut', '1x1+', 'Stone Age, World', 'village camp'),

  type('throne', 'Throne', '1x1+', 'Medieval, Egypt', 'seat castle hall'),
  type('catapult', 'Catapult', '1x1', 'Medieval', 'castle courtyard'),
  type('weapons', 'Weapon rack', '1x1', 'Medieval, Pirate', 'sword axe armory'),
  type('chest', 'Chest', '1x1', 'Medieval, Pirate, Egypt', 'treasure vault cabin'),
  type('armor', 'Armor', '1x1', 'Medieval', 'knight armory hall'),
  type('carriage', 'Carriage', '2x1+', 'Medieval', 'coach stable'),
  type('tent', 'Tent', '2x2+', 'Medieval, Egypt, World', 'camp desert', box),

  type('sarcophagus', 'Sarcophagus', '1x2+', 'Egypt', 'mummy coffin tomb temple'),
  type('sphinx', 'Sphinx', '2x1', 'Egypt', 'statue temple desert'),
  type('obelisk', 'Obelisk', '1x1', 'Egypt', 'temple desert'),
  type('vase', 'Vase', '1x1', 'Egypt, Home, World', 'pot urn tomb museum'),

  type('cannon', 'Cannon', '1x1', 'Pirate, Medieval', 'ship deck fort'),
  type('rope', 'Rope', '1x1', 'Pirate', 'coil dock ship deck'),
  type('shipwheel', 'Ship’s wheel', '1x1', 'Pirate', 'helm bridge deck'),
  type('anchor', 'Anchor', '1x1', 'Pirate', 'dock ship deck'),
  type('hammock', 'Hammock', '2x1+', 'Pirate, Beach, Garden', 'bed cabin quarters'),

  type('cactus', 'Cactus', '1x1', 'Wild West', 'desert'),
  type('wagon', 'Wagon', '2x1+', 'Wild West', 'cart camp'),
  type('trough', 'Water trough', '2x1', 'Wild West, Farm', 'stable barn'),
  type('tumbleweed', 'Tumbleweed', '1x1', 'Wild West', 'desert'),
  type('poster', 'Wanted poster', '1x1', 'Wild West', 'sheriff jail'),

  type('stall', 'Market stall', '2x1', 'World, Medieval, Shop', 'bazaar market'),
  type('lantern', 'Lantern', '1x1', 'World', 'garden temple'),
  type('statue', 'Statue', '1x1', 'World, Garden, Egypt', 'museum plaza'),
  type('igloo', 'Igloo', '1x1+', 'World', 'ice snow arctic'),
  type('cherrytree', 'Cherry tree', '1x1', 'World, Garden', 'sakura blossom park'),
  type('flag', 'Flag', '1x1', 'World, Street', 'station'),
];

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Matches the start of any word in the name, themes or extra words. */
export function searchTypes(types: ObjectType[], search: string): ObjectType[] {
  const wanted = wordsOf(search);
  return types.filter((item) => {
    const words = wordsOf(`${item.name} ${item.themes.join(' ')} ${item.words ?? ''}`);
    return wanted.every((want) => words.some((word) => word.startsWith(want)));
  });
}

/** Likely objects for a room, from the words in its name. The player still places everything. */
export function suggestTypes(roomName: string, limit = 6): ObjectType[] {
  const wanted = wordsOf(roomName).map((word) => word.replace(/s$/, ''));
  if (wanted.length === 0) return [];
  return OBJECT_TYPES.filter((item) => {
    const words = wordsOf(`${item.words ?? ''} ${item.themes.join(' ')}`);
    return wanted.some((want) => want.length > 2 && words.includes(want));
  }).slice(0, limit);
}
