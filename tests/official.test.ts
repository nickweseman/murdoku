import { describe, expect, it } from 'vitest';
import { FLOORS } from '../src/model/floors.ts';
import { clueSegments, plainDirections, termSquares } from '../src/model/clueWords.ts';
import { addObject } from '../src/model/objects.ts';
import { OBJECT_TYPES, suggestTypes } from '../src/model/objectTypes.ts';
import { defaultParts, partsOf, PORTRAIT_PARTS } from '../src/model/portraits.ts';
import { createPuzzle } from '../src/model/puzzle.ts';

/**
 * Everything that stands on a board of murdoku.com or in the samples of its books (checked 2026-12-24),
 * by our id. A `+` means that people can occupy it there.
 */
const OFFICIAL = `
  plant chair+ television table rug+ bed+ crate tree palm campfire shelf trashcan horse+ cactus cow
  statue car+ shark register barrel weapons shrub catapult box lion pig crocodile bear elephant penguin
  cone bones boat+ flowerpot safe piano haybale carriage+ wagon+ monkey obelisk sphinx chest rope
  cannon hammock+ streetlight rock mammoth sarcophagus flag bicycle+ racecar+ stove counter sink fridge
  painting+ rubble sandpatch+ rowboat+ house+ present mud+ boar jar camel+ pumpkin bonsai locker
  punchingbag gaspump cat+ blackcat+ grain bus+ hole+ basket bow+ fish+ berries+ wolf+ tools+ stump
  sabertooth deadtree shell golfcart+ deepwater sloop+ frigate+ brig+ galleon+ tee+ lilypad easel
  camera buffalo tombstone coal sack ox+ dynamite oldregister treasure goldvein minecart column
  stoneblock canopicjar anubis anubissymbol+ rasymbol+ papyrus raft+ timemachine something teddybear
  oilslick+ paintspill+ path+ drumset pyrofire portabletoilet+ speaker sign dumbbell deer casket clock
  waterpuddle+ crumbs+ redcontainer bluecontainer kangaroo babygorilla volleyball+ cooler
  rocket guitarcase woodpile evaporator grandpiano jetrear jetfront+ projector moviescreen torpedo
  engine suitcase scooter+ ricesheaf watertank paperlantern dragoncostume+ mahjongtable dragonboat+
  temaki makiplate nigiriplate vine winespill+ robotarm bluecar+ whitecar+ skirack chairlift+ gondola+
  redbook+ yellowbook+ bluebook+ tomatosplat+ greenracecar+ finishline+ clocktower phonebooth+ eiffeltower
  jerrycan solarpanel transformer confetti+ float+ floatfront telescope mule+ tank drill flowerbush zebra jeep+ motorboat+ yacht+ bridge+ cauldron icehole waterbowl slotmachine cardtable barrier
`;
const OFFICIAL_FLOORS = `
  wood tile smalltile diamond lozenge cracked ornate brick paving planks boards cobble stone concrete
  grass tallgrass flowers sand water waves road track
`;
const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** Occupied there, not here. The player can switch a placed object. */
const DIFFERENT = ['sarcophagus', 'flag', 'mammoth', 'monkey'];

describe('what the official cases use', () => {
  it('is in the palette', () => {
    for (const word of words(OFFICIAL)) {
      const id = word.replace('+', '');
      const type = OBJECT_TYPES.find((t) => t.id === id);
      expect(type, id).toBeDefined();
      if (!DIFFERENT.includes(id)) expect(type!.canBeOccupied, id).toBe(word.endsWith('+'));
    }
  });

  it('has its floors', () => {
    const ids = FLOORS.map((floor) => floor.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of words(OFFICIAL_FLOORS)) expect(ids, id).toContain(id);
  });

  it('suggests objects for its rooms', () => {
    const rooms = [
      ...['Toys', 'Electronics', 'Checkout', 'Stockroom', 'Periodicals', 'Archives', 'Vault'],
      ...['Exhibition Hall', 'Conference Room', 'Cubicles', 'Gazebo', 'Pickleball Court', 'Pigsty'],
      ...[
        'Bus Stop',
        'Canyon',
        'Chapel',
        'Fort',
        'General Store',
        'Bank',
        'Tavern',
        'Loading Dock',
      ],
      ...['Training Ring', 'Tool Shed', 'Changing Room', 'Costumes', 'Makeup', 'Editing', 'Crypt'],
      ...['Fish Market', 'Boathouse', 'Laundry', 'Cell', 'Showers', 'Warden’s Office', 'Arboretum'],
      ...[
        'Judge’s Bench',
        'Jury Box',
        'Horse Track',
        'Santa’s Village',
        'Boat Rental',
        'Backstage',
      ],
      ...['Grocery Store', 'Lab', 'Bayou', 'Marshland', 'Savannah', 'Casino', 'Harbor'],
    ];
    for (const room of rooms) expect(suggestTypes(room).length, room).toBeGreaterThan(0);
  });
});

describe('portrait options', () => {
  it('never changes the face somebody already had', () => {
    const faces = Array.from({ length: 200 }, (_, i) => defaultParts({ id: `person-${i}` }));
    const old = { skin: 6, hair: 9, hairColor: 5, clothes: 8 };
    for (const [part, count] of Object.entries(old)) {
      const first = PORTRAIT_PARTS[part as keyof typeof old].slice(0, count);
      const used = new Set(faces.map((face) => face[part as keyof typeof old]));
      expect(
        [...used].every((option) => first.includes(option)),
        part,
      ).toBe(true);
    }
    // Worked out with the build before the new options.
    expect(defaultParts({ id: 'person-1', gender: 'man' })).toEqual({
      skin: '#eec09a',
      hair: 'short',
      hairColor: '#a5672f',
      hat: 'none',
      glasses: 'square',
      beard: 'full',
      face: 'none',
      clothes: '#d6d2cb',
      outfit: 'plain',
    });
  });

  it('keeps the new parts, and fills them in for portraits from before', () => {
    const portrait = { kind: 'parts' as const, parts: { hat: 'crown' } };
    expect(partsOf({ id: 'a', portrait })).toMatchObject({
      hat: 'crown',
      face: 'none',
      outfit: 'plain',
    });
    const dressed = { kind: 'parts' as const, parts: { face: 'mask', outfit: 'suit' } };
    expect(partsOf({ id: 'a', portrait: dressed })).toMatchObject({ face: 'mask', outfit: 'suit' });
  });
});

describe('words of the official clues', () => {
  const board = (...types: string[]) => {
    const puzzle = createPuzzle(8, 6);
    const grid = types.reduce(
      (now, type, i) => addObject(now, type, [`${i},0`], `o${i}`),
      puzzle.grids[0]!,
    );
    return { ...puzzle, grids: [grid] };
  };
  const objects = (clue: string, ...types: string[]) =>
    clueSegments(board(...types), clue).flatMap((segment) => segment.objects);

  it('finds objects by the names the clues use', () => {
    expect(objects('beside a boulder', 'rock', 'tree')).toEqual(['o0']);
    expect(objects('beside a tree', 'deadtree', 'tree', 'rock')).toEqual(['o0', 'o1']);
    expect(objects('beside an animal', 'cow', 'rock', 'cat')).toEqual(['o0', 'o2']);
    expect(objects('at the cash register', 'register', 'oldregister')).toEqual(['o0', 'o1']);
    expect(objects('beside the shelves', 'shelf')).toEqual(['o0']);
    expect(objects('on a boat', 'sloop', 'rowboat', 'boat')).toEqual(['o0', 'o1', 'o2']);
    expect(objects('inside a jet', 'jetrear', 'jetfront')).toEqual(['o0', 'o1']);
    expect(objects('inside a white car', 'bluecar', 'whitecar')).toEqual(['o1']);
    expect(objects('beside a plate', 'temaki', 'makiplate', 'table')).toEqual(['o0', 'o1']);
    expect(objects('on a tomato splatter', 'tomatosplat', 'winespill')).toEqual(['o0']);
  });

  it('knows the first and last lines', () => {
    const lines = (clue: string, puzzle = board()) =>
      clueSegments(puzzle, clue).flatMap((s) => s.line ?? []);
    expect(lines('in the top row or the last column')).toEqual([
      { kind: 'row', number: 1 },
      { kind: 'column', number: 6 },
    ]);
    expect(lines('in the bottom row')).toEqual([{ kind: 'row', number: 8 }]);
    // On grids of different sizes it could be more than one row.
    const two = { ...board(), grids: [board().grids[0]!, createPuzzle(5, 6).grids[0]!] };
    expect(lines('in the bottom row', two)).toEqual([]);
    expect(lines('in the last column', two)).toEqual([{ kind: 'column', number: 6 }]);
  });

  it('explains the directions in between and the furthest ones', () => {
    const terms = (clue: string) => clueSegments(board(), clue).flatMap((s) => s.term ?? []);
    expect(terms('the northernmost, northeast or south west')).toEqual([
      'furthest',
      'between',
      'between',
    ]);
    expect(plainDirections(board(), 'the northmost one')).toBe('the top one');
    expect(plainDirections(board(), 'the westernmost one')).toBe('the left one');
  });

  it('counts waves as water', () => {
    const puzzle = board();
    const grid = { ...puzzle.grids[0]!, floors: { '1,1': 'waves', '2,2': 'water', '3,3': 'sand' } };
    const found = termSquares({ ...puzzle, grids: [grid] }, 'water').get(grid.id);
    expect([...found!].sort()).toEqual(['1,1', '2,2']);
  });
});
