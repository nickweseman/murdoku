import type { ReactNode } from 'react';
import { pictureById } from '../model/assets.ts';
import { partsOf, type Parts } from '../model/portraits.ts';
import type { Person } from '../model/puzzle.ts';

const INK = '#3a3142';
const line = {
  stroke: INK,
  strokeWidth: 3,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
} as const;

/** Drawn behind the head. */
const HAIR_BACK: Record<string, string> = {
  bob: 'M24 44Q22 14 50 13Q78 14 76 44L78 66H22Z',
  long: 'M23 44Q20 12 50 12Q80 12 77 44L82 88H18Z',
  ponytail: 'M66 24Q92 22 88 52Q90 66 80 72Q82 50 70 40Z',
  fringe: 'M22 44Q20 12 50 12Q80 12 78 44L80 80H20Z',
  afro: 'M50 2Q66 -4 76 8Q92 12 90 28Q98 42 86 52Q84 66 72 64H28Q16 66 14 52Q2 42 10 28Q8 12 24 8Q34 -4 50 2Z',
  dreads: 'M22 40Q18 10 50 10Q82 10 78 40L84 78Q78 86 74 78L72 60H28L26 78Q22 86 16 78Z',
  braids:
    'M26 40Q14 48 20 56Q12 64 20 72Q14 80 20 92Q28 86 26 76Q32 68 27 60ZM74 40Q86 48 80 56Q88 64 80 72Q86 80 80 92Q72 86 74 76Q68 68 73 60Z',
  'side-ponytail': 'M72 26Q96 24 92 50Q96 72 82 84Q74 78 80 64Q74 50 70 42Z',
  pigtails: 'M30 6Q44 10 36 22Q24 30 16 20Q14 6 30 6ZM70 6Q56 10 64 22Q76 30 84 20Q86 6 70 6Z',
};
/** Drawn over the forehead. */
const HAIR_FRONT: Record<string, string> = {
  short: 'M26 42Q22 14 50 13Q78 14 74 42Q70 28 58 27Q42 32 32 28Q28 34 26 42Z',
  side: 'M26 44Q20 12 52 12Q80 14 74 44Q72 30 62 25Q46 36 28 34Z',
  curly:
    'M26 40Q16 34 24 26Q22 14 36 16Q44 6 54 13Q68 8 72 20Q84 26 74 40Q70 32 62 32Q56 26 48 32Q38 26 34 34Q28 32 26 40Z',
  spiky:
    'M26 42L20 24L32 26L34 10L46 21L54 7L60 21L74 12L70 27L80 28L74 42Q66 28 50 29Q32 28 26 42Z',
  bob: 'M25 46Q22 14 50 13Q78 14 75 46Q72 32 64 30H36Q28 32 25 46Z',
  long: 'M25 48Q20 12 50 12Q80 12 75 48Q72 30 50 25Q28 30 25 48Z',
  bun: 'M26 42Q24 18 50 17Q76 18 74 42Q68 28 50 28Q32 28 26 42Z',
  ponytail: 'M26 42Q22 13 50 13Q78 13 74 42Q68 26 46 27Q32 30 26 42Z',
  buzz: 'M27 38Q26 18 50 17Q74 18 73 38Q70 28 62 27H38Q30 28 27 38Z',
  receding: 'M25 50Q20 34 30 24Q30 34 29 50ZM75 50Q80 34 70 24Q70 34 71 50Z',
  fringe: 'M24 48Q20 12 50 12Q80 12 76 48L72 38H28Z',
  afro: 'M25 44Q20 14 50 14Q80 14 75 44Q70 30 60 30Q54 25 48 30Q42 25 36 31Q30 32 25 44Z',
  dreads:
    'M25 46Q20 12 50 12Q80 12 75 46Q72 34 66 28L62 34L56 26L50 33L44 26L38 34L34 28Q28 34 25 46Z',
  braids: 'M26 44Q22 13 50 13Q78 13 74 44Q70 30 50 22Q30 30 26 44Z',
  'side-ponytail': 'M26 42Q22 13 50 13Q78 13 74 40Q56 36 42 24Q32 30 26 42Z',
  pigtails: 'M26 42Q22 13 50 13Q78 13 74 42Q70 30 50 30Q30 30 26 42Z',
  mohawk: 'M42 32L38 12L44 14L44 0L51 8L57 0L57 14L62 12L58 32Q50 28 42 32Z',
};

const HATS: Record<string, ReactNode> = {
  cap: (
    <>
      <path d="M26 32Q26 8 50 8Q74 8 74 32Z" fill="#d2553f" {...line} />
      <path d="M50 32H90Q88 24 72 25" fill="#a3402f" {...line} />
    </>
  ),
  fedora: (
    <>
      <path d="M30 28L34 8Q50 14 66 8L70 28Z" fill="#6d5a4a" {...line} />
      <path d="M31 22H69V29H31Z" fill={INK} />
      <path d="M14 30Q50 22 86 30Q50 40 14 30Z" fill="#6d5a4a" {...line} />
    </>
  ),
  top: (
    <>
      <path d="M32 28V2H68V28Z" fill="#3f3a4c" {...line} />
      <path d="M32 20H68V27H32Z" fill="#b03a48" />
      <path d="M18 27H82V33H18Z" fill="#3f3a4c" {...line} />
    </>
  ),
  sun: (
    <>
      <path d="M30 28Q32 8 50 8Q68 8 70 28Z" fill="#f0d28a" {...line} />
      <path d="M6 32Q50 16 94 32Q50 46 6 32Z" fill="#f0d28a" {...line} />
      <path d="M30 26Q50 20 70 26" fill="none" stroke="#d9654f" strokeWidth="6" />
    </>
  ),
  beanie: (
    <>
      <circle cx="50" cy="7" r="6" fill="#fff" {...line} />
      <path d="M27 30Q27 9 50 9Q73 9 73 30Z" fill="#5f8fb8" {...line} />
      <path d="M24 26H76V35H24Z" fill="#9cc0dc" {...line} />
    </>
  ),
  crown: <path d="M27 31L23 8L38 19L50 4L62 19L77 8L73 31Z" fill="#fbd35a" {...line} />,
  'backwards-cap': (
    <>
      <path d="M26 34Q26 8 50 8Q74 8 74 34Q50 24 26 34Z" fill="#4d84b5" {...line} />
      <path d="M39 27Q50 12 61 27" fill="#fff" fillOpacity=".5" {...line} />
      <path d="M26 34Q50 24 74 34" fill="none" {...line} />
    </>
  ),
  bowler: (
    <>
      <path d="M29 28Q28 4 50 4Q72 4 71 28Z" fill="#4b4657" {...line} />
      <path d="M29 21H71V28H29Z" fill={INK} />
      <path d="M18 25Q22 31 50 29Q78 31 82 25Q82 36 50 36Q18 36 18 25Z" fill="#4b4657" {...line} />
    </>
  ),
  headband: <path d="M25 36Q50 24 75 36L74 27Q50 16 26 27Z" fill="#d2553f" {...line} />,
  bandana: (
    <>
      <path d="M74 30L90 26L86 36L92 46L74 36Z" fill="#a3402f" {...line} />
      <path d="M25 36Q24 10 50 10Q76 10 75 36Q50 24 25 36Z" fill="#d2553f" {...line} />
      <path
        d="M38 20v.1M50 16v.1M62 20v.1M44 25v.1M56 25v.1"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </>
  ),
  hood: (
    <path
      d="M12 84Q8 4 50 3Q92 4 88 84L72 82Q82 60 75 40Q70 22 50 21Q30 22 25 40Q18 60 28 82Z"
      fill="#5d5470"
      {...line}
    />
  ),
  helmet: (
    <>
      <path d="M22 44Q18 6 50 6Q82 6 78 44L72 34H28Z" fill="#5c9a5f" {...line} />
      <path d="M44 7H56V33H44Z" fill="#fff" {...line} />
      <path d="M26 44Q28 76 46 80M74 44Q72 76 54 80" fill="none" {...line} strokeWidth="2.500" />
    </>
  ),
  'hard-hat': (
    <>
      <path d="M26 30Q26 8 50 8Q74 8 74 30Z" fill="#f7c948" {...line} />
      <path d="M44 7H56V30H44Z" fill="#fbe07f" {...line} />
      <path d="M20 29H80Q82 36 76 36H24Q18 36 20 29Z" fill="#f7c948" {...line} />
    </>
  ),
  santa: (
    <>
      <path d="M27 30Q30 6 56 6Q84 8 86 38Q78 24 72 30Z" fill="#d2553f" {...line} />
      <circle cx="86" cy="40" r="7" fill="#fff" {...line} />
      <rect x="22" y="26" width="56" height="10" rx="5" fill="#fff" {...line} />
    </>
  ),
  captain: (
    <>
      <path d="M22 18Q26 6 50 6T78 18L72 28H28Z" fill="#fbfaf5" {...line} />
      <path d="M28 26H72V34H28Z" fill="#3a4f78" {...line} />
      <path d="M28 34Q50 30 72 34Q64 42 50 41Q36 42 28 34Z" fill={INK} {...line} />
      <circle cx="50" cy="24" r="5" fill="#fbd35a" {...line} strokeWidth="2" />
    </>
  ),
  cowboy: (
    <>
      <path d="M32 28Q30 6 42 8Q50 14 58 8Q70 6 68 28Z" fill="#a56d43" {...line} />
      <path d="M6 24Q26 34 50 30Q74 34 94 24Q86 42 50 38Q14 42 6 24Z" fill="#a56d43" {...line} />
    </>
  ),
};

const GLASSES: Record<string, ReactNode> = {
  round: (
    <g fill="#fff" fillOpacity=".35" {...line}>
      <circle cx="39" cy="48" r="9" />
      <circle cx="61" cy="48" r="9" />
      <path d="M48 47H52" />
    </g>
  ),
  square: (
    <g fill="#fff" fillOpacity=".35" {...line}>
      <path d="M29 41H47V54H29ZM53 41H71V54H53ZM47 46H53" />
    </g>
  ),
  dark: <path d="M27 42H73L70 53Q60 57 53 47H47Q40 57 30 53Z" fill={INK} {...line} />,
  monocle: (
    <g fill="#fff" fillOpacity=".35" {...line}>
      <circle cx="61" cy="48" r="9" />
      <path d="M69 53Q74 66 70 78" fill="none" strokeWidth="2" />
    </g>
  ),
};

/** Over the beard, under the glasses. */
const FACES: Record<string, ReactNode> = {
  mask: (
    <>
      <path d="M27 52L34 57M73 52L66 57" fill="none" {...line} strokeWidth="2" />
      <path d="M33 56Q50 50 67 56V70Q50 82 33 70Z" fill="#cfe6ee" {...line} />
      <path d="M38 62H62M38 67H62" stroke="#7fa6bf" strokeWidth="2" />
    </>
  ),
  bandit: (
    <>
      <path d="M26 54Q50 48 74 54L70 74L50 90L30 74Z" fill="#b03a48" {...line} />
      <path
        d="M38 62v.1M50 60v.1M62 62v.1M44 70v.1M56 70v.1M50 79v.1"
        stroke="#fff"
        strokeWidth="3.500"
        strokeLinecap="round"
      />
    </>
  ),
  cowl: (
    <path
      d="M26 58L25 40L28 38Q50 32 72 38L75 40L74 58Q62 62 56 54H44Q38 62 26 58ZM33 48Q39 41 45 49Q39 53 33 48ZM55 49Q61 41 67 48Q61 53 55 49Z"
      fill="#4b4657"
      fillRule="evenodd"
      {...line}
      strokeWidth="2.500"
    />
  ),
  eyepatch: (
    <>
      <path d="M26 36L74 46" {...line} />
      <path d="M52 42L70 45Q70 56 61 57Q52 56 52 42Z" fill={INK} {...line} />
    </>
  ),
  cigarette: (
    <>
      <path d="M54 69L74 74" stroke={INK} strokeWidth="7" />
      <path d="M55 69.300L70 73" stroke="#fff" strokeWidth="3.500" />
      <path d="M70 73L73 73.800" stroke="#ee7f45" strokeWidth="3.500" />
      <path d="M77 70Q72 64 78 59T78 48" fill="none" stroke="#8d879a" strokeWidth="2" />
    </>
  ),
  bandage: (
    <g transform="rotate(-24 62 61)">
      <rect x="53" y="57" width="18" height="8" rx="4" fill="#f3d2a8" {...line} strokeWidth="2" />
      <path d="M59 57V65M65 57V65" {...line} strokeWidth="1.500" />
    </g>
  ),
};

/** Drawn on the clothes, inside their outline. */
const OUTFITS: Record<string, ReactNode> = {
  shirt: (
    <>
      <path
        d="M40 78L50 90L60 78L66 84L56 97L50 90L44 97L34 84Z"
        fill="#fff"
        {...line}
        strokeWidth="2"
      />
      <path d="M50 92V100" {...line} strokeWidth="2" />
    </>
  ),
  suit: (
    <>
      <path d="M38 79L50 102L62 79L50 88Z" fill="#fff" {...line} strokeWidth="2" />
      <path d="M46 88H54L52 92L55 104H45L48 92Z" fill="#b03a48" {...line} strokeWidth="2" />
      <path
        d="M36 79L30 90L38 92L46 104M64 79L70 90L62 92L54 104"
        fill="none"
        {...line}
        strokeWidth="2"
      />
    </>
  ),
  scarf: (
    <>
      <path d="M56 86L66 104H54L50 88Z" fill="#d9822b" {...line} />
      <path d="M36 76Q50 86 64 76L67 86Q50 97 33 86Z" fill="#ee9b45" {...line} />
    </>
  ),
  stripes: (
    <path
      d="M24 85Q50 95 76 85M17 94Q50 104 83 94"
      fill="none"
      stroke="#fff"
      strokeWidth="4"
      strokeOpacity=".85"
    />
  ),
  plaid: (
    <>
      <path
        d="M22 90H78M18 97H82M28 84V100M40 88V100M60 88V100M72 84V100"
        stroke={INK}
        strokeWidth="3"
        strokeOpacity=".35"
      />
      <path
        d="M34 82V100M66 82V100M20 93.500H80"
        stroke="#fff"
        strokeWidth="1.500"
        strokeOpacity=".7"
      />
    </>
  ),
  coat: (
    <>
      <path d="M12 104Q14 80 38 78L44 104ZM88 104Q86 80 62 78L56 104Z" fill="#fbfaf5" {...line} />
      <path d="M38 78L34 90L42 94M62 78L66 90L58 94" fill="none" {...line} strokeWidth="2" />
    </>
  ),
  overalls: (
    <>
      <path d="M32 79L36 92M68 79L64 92" stroke={INK} strokeWidth="9" />
      <path d="M32 79L36 92M68 79L64 92" stroke="#4a6fa0" strokeWidth="5" />
      <path d="M32 91H68V104H32Z" fill="#4a6fa0" {...line} />
      <path d="M37 94v.1M63 94v.1" stroke="#fbd35a" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  hoodie: (
    <>
      <path d="M32 80Q50 100 68 80L64 76Q50 88 36 76Z" fill={INK} fillOpacity=".25" {...line} />
      <path d="M44 90V100M56 90V100" stroke="#fff" strokeWidth="2.500" strokeLinecap="round" />
    </>
  ),
  necklace: (
    <>
      <path
        d="M36 80Q50 100 64 80"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeDasharray="1 5"
        strokeLinecap="round"
      />
      <path
        d="M36 80Q50 100 64 80"
        fill="none"
        stroke="#fffbe8"
        strokeWidth="3.500"
        strokeDasharray="1 5"
        strokeLinecap="round"
      />
    </>
  ),
};

function Beard({ kind, color }: { kind: string; color: string }) {
  switch (kind) {
    case 'moustache':
      return (
        <path d="M36 63Q43 55 50 60Q57 55 64 63Q56 67 50 63Q44 67 36 63Z" fill={color} {...line} />
      );
    case 'goatee':
      return <path d="M42 70Q50 67 58 70Q58 82 50 83Q42 82 42 70Z" fill={color} {...line} />;
    case 'full':
      return (
        <path
          d="M26 50Q30 62 38 61Q50 56 62 61Q70 62 74 50Q76 82 50 84Q24 82 26 50ZM42 67Q50 73 58 67Z"
          fill={color}
          fillRule="evenodd"
          {...line}
        />
      );
    case 'stubble':
      return (
        <path
          d="M29 58Q32 78 50 79Q68 78 71 58Q62 68 50 68Q38 68 29 58Z"
          fill={color}
          opacity=".3"
        />
      );
    default:
      return null;
  }
}

function PartsPortrait({ parts, background }: { parts: Parts; background: string }) {
  const { skin, hair, hairColor, hat, glasses, beard, clothes, face, outfit } = parts;
  const back = HAIR_BACK[hair];
  const front = HAIR_FRONT[hair];
  return (
    <>
      <rect width="100" height="100" fill={background} opacity=".34" />
      {/* Light behind the head, darker corners, and the shadow the person casts on the wall. */}
      <circle cx="50" cy="44" r="38" fill="#fff" opacity=".3" />
      <path
        d="M0 0H100V100H0ZM50 -8A58 58 0 0 0 50 108A58 58 0 0 0 50 -8Z"
        fill={INK}
        fillRule="evenodd"
        opacity=".1"
      />
      <g fill={INK} opacity=".14">
        <path d="M17 104Q19 82 43 80H67Q91 82 93 104Z" />
        <ellipse cx="55" cy="47" rx="30" ry="36" />
      </g>
      {back && <path d={back} fill={hairColor} {...line} />}
      {hair === 'bun' && <circle cx="50" cy="12" r="10" fill={hairColor} {...line} />}
      <path d="M12 104Q14 80 38 78H62Q86 80 88 104Z" fill={clothes} {...line} />
      <path d="M64 79.500Q85 82 86.500 102.500H76Q76 88 60 80Z" fill={INK} opacity=".13" />
      <path d="M36 79.500Q50 98 64 79.500" fill="none" {...line} strokeWidth="2" opacity=".45" />
      {OUTFITS[outfit]}
      <path d="M41 68V80Q50 88 59 80V68Z" fill={skin} {...line} />
      <path d="M42.500 74Q50 79 57.500 74V79Q50 84.500 42.500 79Z" fill={INK} opacity=".2" />
      <circle cx="26" cy="50" r="5" fill={skin} {...line} />
      <circle cx="74" cy="50" r="5" fill={skin} {...line} />
      <path d="M26 44Q26 20 50 20Q74 20 74 44Q75 76 50 78Q25 76 26 44Z" fill={skin} {...line} />
      <path
        d="M62 24Q72.500 30 72.500 46Q73 66 60 74.500Q68 62 67 46Q67 32 62 24Z"
        fill={INK}
        opacity=".07"
      />
      <g fill="#dd5a4a" opacity=".22">
        <ellipse cx="34" cy="58" rx="5" ry="3.200" />
        <ellipse cx="66" cy="58" rx="5" ry="3.200" />
      </g>
      <Beard kind={beard} color={hairColor} />
      <circle cx="39" cy="48" r="3" fill={INK} />
      <circle cx="61" cy="48" r="3" fill={INK} />
      <circle cx="40" cy="47" r="1" fill="#fff" />
      <circle cx="62" cy="47" r="1" fill="#fff" />
      <path
        d="M34 41Q39 37.500 44 40M56 40Q61 37.500 66 41"
        fill="none"
        {...line}
        strokeWidth="2.200"
        opacity=".75"
      />
      <path d="M50 50V57H47" fill="none" {...line} strokeWidth="2" />
      <path d="M43 68Q50 73 57 68" fill="none" {...line} strokeWidth="2.500" />
      {FACES[face]}
      {front && <path d={front} fill={hairColor} {...line} />}
      {GLASSES[glasses]}
      {HATS[hat]}
    </>
  );
}

/** The picture of a person, for use inside an SVG. Fills a 100 by 100 area. */
export function PortraitArt({ person }: { person: Person }) {
  const picture =
    person.portrait?.kind === 'picture' ? pictureById(person.portrait.pictureId) : undefined;
  if (picture) {
    return <image href={picture} width="100" height="100" preserveAspectRatio="xMidYMid slice" />;
  }
  return <PartsPortrait parts={partsOf(person)} background={person.color} />;
}

export function Portrait({ person, className }: { person: Person; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={`portrait ${className ?? ''}`} aria-hidden="true">
      <PortraitArt person={person} />
    </svg>
  );
}

/** The person's letters on their color. */
export function Initial({ person }: { person: Person }) {
  return (
    <span className="initial" style={{ background: person.color }}>
      {person.initial || '?'}
    </span>
  );
}
