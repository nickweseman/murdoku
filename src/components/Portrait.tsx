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
  const { skin, hair, hairColor, hat, glasses, beard, clothes } = parts;
  const back = HAIR_BACK[hair];
  const front = HAIR_FRONT[hair];
  return (
    <>
      <rect width="100" height="100" fill={background} opacity=".28" />
      {back && <path d={back} fill={hairColor} {...line} />}
      {hair === 'bun' && <circle cx="50" cy="12" r="10" fill={hairColor} {...line} />}
      <path d="M12 104Q14 80 38 78H62Q86 80 88 104Z" fill={clothes} {...line} />
      <path d="M41 68V80Q50 88 59 80V68Z" fill={skin} {...line} />
      <circle cx="26" cy="50" r="5" fill={skin} {...line} />
      <circle cx="74" cy="50" r="5" fill={skin} {...line} />
      <path d="M26 44Q26 20 50 20Q74 20 74 44Q75 76 50 78Q25 76 26 44Z" fill={skin} {...line} />
      <Beard kind={beard} color={hairColor} />
      <circle cx="39" cy="48" r="3" fill={INK} />
      <circle cx="61" cy="48" r="3" fill={INK} />
      <path d="M50 50V57H47" fill="none" {...line} strokeWidth="2" />
      <path d="M43 68Q50 73 57 68" fill="none" {...line} strokeWidth="2.500" />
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
