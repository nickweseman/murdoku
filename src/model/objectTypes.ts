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
  /** Squares under its middle can stay free, though it is drawn over them. */
  arch?: boolean;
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
  'Forest',
  'Sports',
  'Stage',
] as const;
export type Theme = (typeof THEMES)[number];

type Extra = Pick<ObjectType, 'stretch' | 'flat' | 'arch'>;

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
 * Mammoth, monkey, flag and sarcophagus differ from murdoku.com; a placed object can be switched.
 */
export const OBJECT_TYPES: ObjectType[] = [
  type(
    'chair',
    'Chair',
    '1x1+',
    'Home, Office, Shop',
    'seat kitchen dining cafe restaurant office conference meeting jury courtroom gallery',
  ),
  type(
    'table',
    'Table',
    '1x1',
    'Home, Office, Shop, Garden',
    'kitchen dining cafe conference meeting restaurant casino lab tavern',
    shape,
  ),
  type(
    'bed',
    'Bed',
    '1x2+',
    'Home',
    'bedroom cabin quarters hotel hospital cell infirmary ward',
    box,
  ),
  type('sofa', 'Sofa', '2x1+', 'Home, Office', 'couch living lounge lobby salon', box),
  type('television', 'Television', '1x1', 'Home', 'tv living lounge bedroom electronic media'),
  type(
    'shelf',
    'Shelf',
    '1x1',
    'Home, Office, Shop',
    'bookcase library study stockroom periodical archive aisle grocery general reading fiction',
    shape,
  ),
  type(
    'box',
    'Box',
    '1x1',
    'Home, Office, Shop',
    'parcel storage garage attic warehouse stockroom toy loading mail',
  ),
  type('rug', 'Rug', '2x2+', 'Home', 'carpet living bedroom hall', { ...shape, flat: true }),
  type('stove', 'Stove', '1x1', 'Home', 'cooker oven kitchen galley'),
  type('lamp', 'Lamp', '1x1', 'Home, Office', 'light bedroom living study reading'),
  type(
    'counter',
    'Counter',
    '1x1',
    'Home, Shop',
    'worktop kitchen galley bar coffee checkout bank',
    shape,
  ),
  type('armchair', 'Armchair', '1x1+', 'Home', 'seat living lounge library reading waiting'),
  type(
    'sink',
    'Sink',
    '1x1',
    'Home',
    'basin kitchen bathroom washroom galley laundry shower restroom',
  ),
  type('fridge', 'Fridge', '1x1', 'Home, Shop', 'refrigerator freezer kitchen galley'),
  type('bathtub', 'Bathtub', '1x2+', 'Home', 'bath bathroom spa jacuzzi'),
  type('toilet', 'Toilet', '1x1+', 'Home', 'bathroom restroom washroom wc cell shower'),
  type(
    'plant',
    'Plant',
    '1x1',
    'Home, Office, Garden',
    'pot living lobby conservatory salon arboretum',
  ),
  type('fireplace', 'Fireplace', '2x1', 'Home, Medieval', 'living lounge hall'),
  type('piano', 'Piano', '2x1', 'Home, Wild West', 'music ballroom saloon living'),
  type('wardrobe', 'Wardrobe', '1x1', 'Home, Shop', 'closet bedroom dressing costume'),
  type('mirror', 'Mirror', '1x1', 'Home, Shop', 'bathroom dressing bedroom makeup changing'),

  type(
    'desk',
    'Desk',
    '2x1',
    'Office, Home',
    'study classroom reception judge warden cubicle office',
    box,
  ),
  type(
    'computer',
    'Computer',
    '1x1',
    'Office, Shop',
    'laptop study control bridge cubicle editing electronic',
  ),
  type('cabinet', 'Filing cabinet', '1x1', 'Office', 'drawers archive study warden'),
  type('printer', 'Printer', '1x1', 'Office', 'copier'),
  type('whiteboard', 'Whiteboard', '2x1', 'Office', 'meeting classroom conference'),
  type('safe', 'Safe', '1x1', 'Office, Shop', 'vault bank'),
  type('watercooler', 'Water cooler', '1x1', 'Office', 'break hallway'),

  type('register', 'Cash register', '1x1', 'Shop', 'till checkout gift'),
  type('cart', 'Shopping cart', '1x1', 'Shop', 'trolley'),
  type(
    'crate',
    'Crate',
    '1x1',
    'Shop, Farm, Pirate',
    'storage warehouse dock cellar stockroom loading boathouse',
  ),
  type(
    'barrel',
    'Barrel',
    '1x1',
    'Shop, Farm, Medieval, Pirate, Wild West',
    'cellar dock saloon tavern brewery',
  ),
  type('clothesrack', 'Clothes rack', '2x1', 'Shop', 'fitting dressing costume changing clothing'),
  type(
    'display',
    'Display case',
    '1x1',
    'Shop',
    'glass museum gallery jewel exhibition exhibit',
    shape,
  ),
  type('bar', 'Bar', '2x1', 'Shop, Wild West', 'pub saloon club casino tavern lounge', shape),

  type('shrub', 'Shrub', '1x1', 'Garden, Street', 'bush yard park gazebo court'),
  type(
    'tree',
    'Tree',
    '1x1',
    'Garden, Street, Farm',
    'park yard forest arboretum trail island isle',
  ),
  type('flowerpot', 'Flowers', '1x1', 'Garden, Shop', 'pot balcony greenhouse'),
  type('fountain', 'Fountain', '2x2', 'Garden, Street', 'park courtyard plaza'),
  type(
    'bench',
    'Bench',
    '2x1+',
    'Garden, Street, Zoo',
    'seat park gazebo court courtroom witness chapel locker stand boardwalk',
    box,
  ),
  type('hedge', 'Hedge', '1x1', 'Garden', 'bush maze park yard', shape),
  type('pond', 'Pond', '2x2+', 'Garden, Zoo, Farm', 'water pool park', { ...shape, flat: true }),
  type('beehive', 'Beehive', '1x1', 'Garden, Farm', 'bees'),
  type('wheelbarrow', 'Wheelbarrow', '1x1', 'Garden, Farm', 'shed'),
  type('birdbath', 'Birdbath', '1x1', 'Garden', 'yard'),
  type('fence', 'Fence', '1x1', 'Garden, Zoo, Farm', 'yard habitat', shape),

  type('umbrella', 'Umbrella', '1x1', 'Beach, Garden', 'parasol patio terrace'),
  type('towel', 'Towel', '1x2+', 'Beach', 'pool sundeck', { flat: true }),
  type('deckchair', 'Deck chair', '1x1+', 'Beach, Garden', 'seat pool sundeck patio'),
  type('palm', 'Palm tree', '1x1', 'Beach, Pirate, Egypt', 'island oasis isle'),
  type('sandcastle', 'Sandcastle', '1x1', 'Beach', ''),
  type(
    'boat',
    'Boat',
    '2x1+',
    'Beach, Pirate',
    'ship harbor dock lake sea boathouse rental marina',
    box,
  ),
  type('surfboard', 'Surfboard', '1x2+', 'Beach', ''),

  type('car', 'Car', '2x1+', 'Street', 'garage parking driveway dealership', box),
  type('truck', 'Truck', '3x1+', 'Street, Farm', 'lorry van parking'),
  type('racecar', 'Race car', '1x1+', 'Street', 'track pit garage'),
  type('bicycle', 'Bicycle', '1x1+', 'Street', 'bike garage'),
  type('motorcycle', 'Motorcycle', '1x1+', 'Street', 'motorbike garage'),
  type('streetlight', 'Streetlight', '1x1', 'Street', 'lamppost park'),
  type('hydrant', 'Hydrant', '1x1', 'Street', 'fire'),
  type('trashcan', 'Trash can', '1x1', 'Street, Home, Office', 'bin garbage kitchen court alley'),
  type('cone', 'Traffic cone', '1x1', 'Street', 'road works'),
  type('mailbox', 'Mailbox', '1x1', 'Street', 'post'),

  type('elephant', 'Elephant', '2x2', 'Zoo', 'savanna habitat savannah'),
  type('giraffe', 'Giraffe', '1x2', 'Zoo', 'savanna habitat savannah'),
  type('lion', 'Lion', '1x1', 'Zoo', 'savanna habitat den savannah'),
  type('bear', 'Bear', '1x1', 'Zoo', 'habitat den forest'),
  type('monkey', 'Monkey', '1x1', 'Zoo', 'jungle habitat'),
  type('penguin', 'Penguin', '1x1', 'Zoo', 'ice arctic habitat'),
  type('shark', 'Shark', '1x1', 'Zoo, Beach', 'fish water sea habitat'),
  type(
    'crocodile',
    'Crocodile',
    '1x1',
    'Zoo, Egypt',
    'alligator reptile water habitat bayou marsh marshland swamp',
  ),
  type('snake', 'Snake', '1x1', 'Zoo, Egypt', 'reptile terrarium'),
  type('parrot', 'Parrot', '1x1', 'Zoo, Pirate', 'bird aviary'),
  type(
    'rock',
    'Rock',
    '1x1',
    'Zoo, Garden, Stone Age',
    'boulder cave stone canyon summit trail island',
  ),

  type('cow', 'Cow', '1x1', 'Farm', 'barn pasture field'),
  type('pig', 'Pig', '1x1', 'Farm', 'pigsty sty barn'),
  type('sheep', 'Sheep', '1x1', 'Farm', 'barn pasture field'),
  type(
    'horse',
    'Horse',
    '1x1+',
    'Farm, Medieval, Wild West',
    'stable barn jockey track pasture stand',
  ),
  type('chicken', 'Chicken', '1x1', 'Farm', 'coop hen barn'),
  type('haybale', 'Hay bale', '1x1', 'Farm, Wild West', 'straw barn stable pasture'),
  type('tractor', 'Tractor', '2x1+', 'Farm', 'barn field'),
  type('windmill', 'Windmill', '1x1', 'Farm, World', 'mill field'),

  type('campfire', 'Campfire', '1x1', 'Stone Age, Wild West, Pirate', 'fire camp cave'),
  type('mammoth', 'Mammoth', '2x2', 'Stone Age', 'ice tundra'),
  type('totem', 'Totem', '1x1', 'Stone Age, World', ''),
  type('bones', 'Bones', '1x1', 'Stone Age, Pirate', 'cave crypt pit'),
  type('hut', 'Hut', '1x1+', 'Stone Age, World', 'village camp'),

  type('throne', 'Throne', '1x1+', 'Medieval, Egypt', 'seat castle hall'),
  type('catapult', 'Catapult', '1x1', 'Medieval', 'castle courtyard'),
  type('weapons', 'Weapon rack', '1x1', 'Medieval, Pirate', 'sword axe armory fort training'),
  type('chest', 'Chest', '1x1', 'Medieval, Pirate, Egypt', 'treasure vault cabin bank'),
  type('armor', 'Armor', '1x1', 'Medieval', 'knight armory hall training'),
  type('carriage', 'Carriage', '2x1+', 'Medieval', 'coach stable'),
  type('tent', 'Tent', '2x2+', 'Medieval, Egypt, World', 'camp desert', box),

  type('sarcophagus', 'Sarcophagus', '1x2+', 'Egypt', 'mummy coffin tomb temple crypt'),
  type('sphinx', 'Sphinx', '2x1', 'Egypt', 'statue temple desert'),
  type('obelisk', 'Obelisk', '1x1', 'Egypt', 'temple desert'),
  type('vase', 'Vase', '1x1', 'Egypt, Home, World', 'pot urn tomb museum'),

  type('cannon', 'Cannon', '1x1', 'Pirate, Medieval', 'ship deck fort'),
  type('rope', 'Rope', '1x1', 'Pirate', 'coil dock ship deck'),
  type('shipwheel', 'Ship’s wheel', '1x1', 'Pirate', 'helm bridge deck'),
  type('anchor', 'Anchor', '1x1', 'Pirate', 'dock ship deck'),
  type('hammock', 'Hammock', '2x1+', 'Pirate, Beach, Garden', 'bed cabin quarters'),

  type('cactus', 'Cactus', '1x1', 'Wild West', 'desert canyon'),
  type('wagon', 'Wagon', '2x1+', 'Wild West', 'cart camp'),
  type('trough', 'Water trough', '2x1', 'Wild West, Farm', 'stable barn'),
  type('tumbleweed', 'Tumbleweed', '1x1', 'Wild West', 'desert'),
  type('poster', 'Wanted poster', '1x1', 'Wild West', 'sheriff jail'),

  type('stall', 'Market stall', '2x1', 'World, Medieval, Shop', 'bazaar market fish boardwalk'),
  type('lantern', 'Lantern', '1x1', 'World', 'garden temple'),
  type(
    'statue',
    'Statue',
    '1x1',
    'World, Garden, Egypt',
    'museum plaza chapel altar exhibition sculpting',
  ),
  type('igloo', 'Igloo', '1x1+', 'World', 'ice snow arctic'),
  type('cherrytree', 'Cherry tree', '1x1', 'World, Garden', 'sakura blossom park'),
  type('flag', 'Flag', '1x1', 'World, Street', 'station'),
  // Everything below came with the check against murdoku.com. Occupancy follows its own list.
  type(
    'painting',
    'Painting',
    '1x1+',
    'Home, Office, Stage',
    'picture frame art gallery museum exhibition studio',
  ),
  type('present', 'Present', '1x1', 'Home, Shop', 'gift christmas santa village toy birthday'),
  type('teddybear', 'Teddy bear', '1x1', 'Home, Shop', 'toy nursery playroom'),
  type('clock', 'Grandfather clock', '1x1', 'Home', 'hall study'),
  type('jar', 'Jar', '1x1', 'Home, Shop', 'kitchen pantry lab apothecary'),
  type('basket', 'Basket', '1x1', 'Home, Shop, Farm', 'laundry picnic grocery'),
  type('cauldron', 'Cauldron', '1x1', 'Medieval, Home', 'pot apothecary kitchen witch'),
  type('sack', 'Sack', '1x1', 'Farm, Shop, Wild West', 'bag flour storage stockroom'),
  type('bonsai', 'Bonsai', '1x1', 'Home, Garden, World', 'tree arboretum'),
  type('cat', 'Cat', '1x1+', 'Home, Street, Farm', 'pet alley'),
  type('blackcat', 'Black cat', '1x1+', 'Home, Street', 'pet alley witch'),
  type('waterbowl', 'Water bowl', '1x1', 'Home, Zoo', 'pet basin dish'),
  type('locker', 'Locker', '1x1', 'Office, Sports', 'changing gym shower jockey'),
  type('sign', 'Sign', '1x1', 'Shop, Street, Forest', 'board notice trail'),
  type('oldregister', 'Old register', '1x1', 'Shop, Wild West', 'till checkout cash general'),
  type('slotmachine', 'Slot machine', '1x1', 'Shop, Wild West', 'casino gambling'),
  type('cardtable', 'Card table', '1x1', 'Shop, Wild West', 'casino poker gambling saloon'),

  type('house', 'House', '1x1+', 'Street, Forest, World', 'cabin cottage village home', box),
  type('bus', 'Bus', '3x1+', 'Street', 'stop station coach', box),
  type('jeep', 'Jeep', '2x1+', 'Street, Zoo', 'safari car ranger', box),
  type('gaspump', 'Gas pump', '1x1', 'Street', 'petrol fuel station'),
  type('portabletoilet', 'Portable toilet', '1x1+', 'Street, Stage', 'restroom festival'),
  type('oilslick', 'Oil slick', '1x1+', 'Street', 'spill garage track pit', { flat: true }),
  type('rubble', 'Rubble', '1x1', 'Street, Stone Age, Egypt', 'debris ruin'),
  type('path', 'Path', '1x1+', 'Garden, Street, Forest', 'stepping stones trail', {
    ...shape,
    flat: true,
  }),
  type('bridge', 'Bridge', '2x1+', 'Garden, Forest, World', 'river', { ...box, flat: true }),

  type('sandpatch', 'Sand', '1x1+', 'Beach, Sports, Egypt', 'pit bunker', { ...shape, flat: true }),
  type('mud', 'Mud puddle', '1x1+', 'Farm, Forest, Zoo', 'pigsty sty swamp', {
    ...shape,
    flat: true,
  }),
  type('waterpuddle', 'Water puddle', '1x1+', 'Street, Garden', 'rain wet sidewalk road', {
    flat: true,
  }),
  type(
    'redcontainer',
    'Red container',
    '2x1',
    'Street, Shop',
    'shipping cargo freight ship deck dock harbor port',
    box,
  ),
  type(
    'bluecontainer',
    'Blue container',
    '2x1',
    'Street, Shop',
    'shipping cargo freight ship deck dock harbor port',
    box,
  ),
  type('crumbs', 'Crumbs', '1x1+', 'Home', 'cookie biscuit cake kitchen floor', { flat: true }),
  type('kangaroo', 'Kangaroo', '1x1', 'Zoo', 'outback bushland australia'),
  type('babygorilla', 'Baby gorilla', '1x1', 'Zoo', 'ape monkey jungle habitat'),
  type('volleyball', 'Volleyball', '1x1+', 'Beach, Sports', 'ball court net', { flat: true }),
  type('cooler', 'Cooler', '1x1', 'Beach, Shop', 'icebox drinks picnic kiosk boardwalk'),
  type('jerrycan', 'Jerrycan', '1x1', 'World, Garden', 'fuel petrol water canister village'),
  type('solarpanel', 'Solar panel', '1x1', 'World, Street', 'energy power field'),
  type('transformer', 'Transformer', '1x1', 'World, Street', 'power electric substation'),
  type('confetti', 'Confetti', '1x1+', 'World, Street', 'carnival party parade streamers', {
    flat: true,
  }),
  type('float', 'Float', '2x2+', 'World, Street', 'carnival parade rear boulevard'),
  type('floatfront', 'Float (front)', '2x2', 'World, Street', 'carnival parade boulevard'),
  type('telescope', 'Telescope', '2x2', 'World', 'dish antenna radio observatory array'),
  type('mule', 'Mule', '2x1+', 'World, Street', 'locomotive engine canal track train'),
  type('tank', 'Tank', '1x1', 'World, Street', 'oil water processing rig refinery'),
  type('drill', 'Drill', '2x2', 'World, Street', 'oil rig derrick drilling'),
  type('flowerbush', 'Flower bush', '1x1', 'Garden', 'flowers blossom hydrangea shrub'),
  type('rocket', 'Rocket', '2x3', 'World', 'space launch pad shuttle'),
  type('guitarcase', 'Guitar case', '1x1', 'Stage, Street', 'music busker musician'),
  type('woodpile', 'Woodpile', '1x1', 'Forest, Farm', 'logs firewood sugar bush yard'),
  type('evaporator', 'Evaporator', '2x1', 'Forest, Farm', 'maple syrup boiling room sugar'),
  type('grandpiano', 'Grand piano', '1x1', 'Stage, Home', 'music band'),
  type('jetrear', 'Jet (rear)', '2x1', 'World, Street', 'plane airplane aircraft hangar airport'),
  type('jetfront', 'Jet (front)', '1x1+', 'World, Street', 'plane cockpit aircraft hangar airport'),
  type('projector', 'Projector', '1x1', 'Stage', 'film movie cinema theater projection'),
  type('moviescreen', 'Movie screen', '3x1', 'Stage', 'film cinema theater drive-in'),
  type('torpedo', 'Torpedo', '2x1', 'World', 'submarine weapon'),
  type('engine', 'Engine', '1x1', 'World, Street', 'submarine turbine motor engineering'),
  type('suitcase', 'Suitcase', '1x1', 'World, Home', 'luggage bag train travel'),
  type('scooter', 'Scooter', '1x1+', 'Street, World', 'moped motorbike boulevard'),
  type('ricesheaf', 'Rice stack', '1x1', 'Farm, World', 'harvest terrace field sheaf'),
  type('watertank', 'Water tank', '1x1', 'Street, World', 'rooftop roof'),
  type('paperlantern', 'Paper lantern', '1x1', 'World, Street', 'festival light riddles'),
  type('dragoncostume', 'Dragon costume', '2x1+', 'World, Stage', 'festival dance parade'),
  type('mahjongtable', 'Mahjong table', '1x1', 'World, Home', 'game tiles tournament'),
  type('dragonboat', 'Dragon boat', '7x1+', 'World, Sports', 'race canal rowing water'),
  type('temaki', 'Temaki plate', '1x1', 'World, Shop', 'sushi hand roll restaurant food'),
  type('makiplate', 'Maki plate', '1x1', 'World, Shop', 'sushi roll restaurant food'),
  type('nigiriplate', 'Nigiri plate', '1x1', 'World, Shop', 'sushi shrimp restaurant food'),
  type('vine', 'Vine', '1x1', 'Farm, Garden', 'grapes wine vineyard'),
  type('winespill', 'Wine spill', '1x1+', 'Farm, Home', 'puddle cellar fermentation', {
    flat: true,
  }),
  type('robotarm', 'Robotic arm', '1x1', 'World, Office', 'factory assembly machine paint'),
  type('bluecar', 'Blue car', '2x1+', 'Street', 'factory garage parking', box),
  type('whitecar', 'White car', '2x1+', 'Street', 'factory garage parking', box),
  type('skirack', 'Ski rack', '1x1', 'Sports, World', 'skis snow lodge resort'),
  type('chairlift', 'Chairlift', '2x1+', 'Sports, World', 'ski snow summit seat'),
  type('gondola', 'Gondola', '3x1+', 'World', 'canal boat water'),
  type('redbook', 'Red book square', '1x1+', 'Shop, Home', 'reading marked genre', { flat: true }),
  type('yellowbook', 'Yellow book square', '1x1+', 'Shop, Home', 'reading marked genre', {
    flat: true,
  }),
  type('bluebook', 'Blue book square', '1x1+', 'Shop, Home', 'reading marked genre', {
    flat: true,
  }),
  type('tomatosplat', 'Tomato splatter', '1x1+', 'World, Street', 'festival food fight', {
    flat: true,
  }),
  type('greenracecar', 'Green race car', '1x1+', 'Sports, Street', 'track formula'),
  type('finishline', 'Finish line', '1x1+', 'Sports, Street', 'race track checkered', {
    flat: true,
  }),
  type('clocktower', 'Clock tower', '2x3', 'World, Street', 'landmark'),
  type('phonebooth', 'Phone booth', '1x1+', 'World, Street', 'telephone box'),
  type('eiffeltower', 'Eiffel Tower', '4x3', 'World, Street', 'landmark plaza', { arch: true }),
  type('deepwater', 'Deep water', '1x1', 'Beach, Zoo, Garden, Sports', 'lake sea river blocked', {
    ...shape,
    flat: true,
  }),
  type('lilypad', 'Lily pad', '1x1', 'Garden, Forest', 'pond bayou marsh marshland swamp'),
  type('shell', 'Shell', '1x1', 'Beach', 'sea'),
  type('fish', 'Fish', '1x1+', 'Beach, Shop, Pirate', 'market sea dock'),
  type('icehole', 'Ice hole', '1x1', 'World', 'fishing lake snow'),

  type('rowboat', 'Rowboat', '1x1+', 'Beach, Garden', 'dock lake island isle boathouse rental'),
  type('raft', 'Raft', '1x1+', 'Beach, Egypt, Pirate', 'river'),
  type(
    'motorboat',
    'Motorboat',
    '2x1+',
    'Beach',
    'speedboat dock marina harbor boathouse rental',
    box,
  ),
  type('yacht', 'Yacht', '3x1+', 'Beach', 'ship marina harbor', box),
  type('sloop', 'Sloop', '2x1+', 'Pirate', 'ship sail harbor sea', box),
  type('brig', 'Brig', '3x1+', 'Pirate', 'ship sail harbor sea', box),
  type('frigate', 'Frigate', '4x1+', 'Pirate', 'ship sail harbor sea', box),
  type('galleon', 'Galleon', '4x2+', 'Pirate', 'ship sail harbor sea', box),

  type('boar', 'Boar', '1x1', 'Forest, Medieval', 'wild pig island'),
  type('wolf', 'Wolf', '1x1+', 'Forest, Zoo', 'wild den'),
  type('deer', 'Deer', '1x1', 'Forest, Zoo', 'stag wild'),
  type('buffalo', 'Buffalo', '1x1', 'Wild West, Zoo', 'bison plain'),
  type('camel', 'Camel', '1x1+', 'Egypt, Zoo', 'desert oasis'),
  type('zebra', 'Zebra', '1x1', 'Zoo', 'savanna savannah habitat'),
  type('ox', 'Ox', '1x1+', 'Farm, Wild West', 'bull pasture'),
  type('sabertooth', 'Sabertooth', '1x1', 'Stone Age', 'tiger cat den'),

  type('deadtree', 'Dead tree', '1x1', 'Forest, Wild West', 'hollow bare swamp bayou marsh crypt'),
  type('stump', 'Stump', '1x1', 'Forest, Farm', 'log trail'),
  type('berries', 'Berries', '1x1+', 'Forest, Stone Age', 'bush'),
  type('pumpkin', 'Pumpkin', '1x1', 'Farm, Garden', 'patch halloween field'),
  type('grain', 'Grain', '1x1', 'Farm', 'wheat field mill silo'),
  type('tools', 'Tools', '1x1+', 'Garden, Farm, Stone Age', 'tool shed axe hammer workshop garage'),
  type('bow', 'Bow', '1x1+', 'Stone Age, Medieval, Forest', 'arrow archery training'),

  type('tombstone', 'Tombstone', '1x1', 'Wild West, Medieval', 'grave cemetery graveyard crypt'),
  type('casket', 'Casket', '1x2', 'Medieval, Wild West', 'coffin crypt funeral chapel'),
  type('column', 'Column', '1x1', 'Egypt, Medieval, World', 'pillar temple altar chapel'),
  type('stoneblock', 'Stone block', '1x1', 'Egypt, Stone Age', 'brick quarry pyramid'),
  type('canopicjar', 'Canopic jar', '1x1', 'Egypt', 'tomb urn'),
  type('anubis', 'Anubis statue', '1x1', 'Egypt', 'temple tomb'),
  type('anubissymbol', 'Anubis symbol', '1x1+', 'Egypt', 'temple tomb', { flat: true }),
  type('rasymbol', 'Ra symbol', '1x1+', 'Egypt', 'temple tomb sun', { flat: true }),
  type('papyrus', 'Papyrus', '1x1', 'Egypt', 'scroll reed library'),

  type('dynamite', 'Dynamite', '1x1', 'Wild West', 'mine explosive tnt'),
  type('coal', 'Coal', '1x1', 'Wild West', 'mine cellar'),
  type('goldvein', 'Gold vein', '1x1', 'Wild West', 'mine ore'),
  type('minecart', 'Mining cart', '1x1', 'Wild West', 'mine rail'),
  type('treasure', 'Treasure', '1x1', 'Pirate, Egypt', 'gold coins vault island'),

  type('hole', 'Golf hole', '1x1+', 'Sports', 'flag green course'),
  type('tee', 'Tee', '1x1+', 'Sports', 'golf course', { flat: true }),
  type('golfcart', 'Golf cart', '1x1+', 'Sports', 'course clubhouse'),
  type('punchingbag', 'Punching bag', '1x1', 'Sports', 'boxing gym training ring'),
  type('dumbbell', 'Dumbbell', '1x1', 'Sports', 'weights gym training'),
  type('barrier', 'Barrier', '1x1', 'Sports, Street', 'race track pit fence', shape),

  type('drumset', 'Drum set', '1x1', 'Stage', 'drums music band backstage'),
  type('speaker', 'Speaker', '1x1', 'Stage', 'music sound band electronic'),
  type('camera', 'Camera', '1x1', 'Stage', 'film movie set studio electronic'),
  type('easel', 'Easel', '1x1', 'Stage, Home', 'painting art studio'),
  type('paintspill', 'Paint spill', '1x1+', 'Stage, Home', 'art studio painting', { flat: true }),
  type('pyrofire', 'Stage fire', '1x1', 'Stage', 'pyro flame'),
  type('timemachine', 'Time machine', '1x1', 'Stage, World', 'lab laboratory science'),
  type('hunttask', 'Hunter square', '1x1+', 'Stone Age', 'task marked bow spear', { flat: true }),
  type('fishtask', 'Fisher square', '1x1+', 'Stone Age', 'task marked fish', { flat: true }),
  type('tooltask', 'Toolmaker square', '1x1+', 'Stone Age', 'task marked axe', { flat: true }),
  type('gathertask', 'Gatherer square', '1x1+', 'Stone Age', 'task marked berries basket', {
    flat: true,
  }),
  type('wolftask', 'Wolf Tamer square', '1x1+', 'Stone Age', 'task marked wolf', { flat: true }),
  type('waterwheel', 'Waterwheel', '2x1', 'Medieval, Farm', 'mill river water wheel'),
  type('loom', 'Loom', '1x1', 'Medieval, Home', 'weaver weaving tapestry workshop cloth'),
  type('well', 'Well', '1x1', 'Medieval, Farm, Garden', 'water village square courtyard'),
  type(
    'traintrack',
    'Tracks',
    '1x1+',
    'Wild West, Street',
    'train railway railroad rails station',
    {
      flat: true,
    },
  ),
  type('blood', 'Blood', '1x1+', 'Pirate, Home', 'pool stain crime scene', { flat: true }),
  type('lavapool', 'Lava', '1x1', 'Stone Age, Pirate, World', 'volcano blocked', {
    ...shape,
    flat: true,
  }),
  type('something', 'Something', '1x1', 'Stage, World', 'unknown mystery covered'),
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
