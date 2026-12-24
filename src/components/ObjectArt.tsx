import type { ReactNode } from 'react';
import { objectBounds, objectType } from '../model/objects.ts';
import type { BoardObject } from '../model/puzzle.ts';

/** Original art, seen from above. One unit is one square; each picture fills its type's size. */
const INK = '#3a3142';
const line = { stroke: INK, strokeWidth: 0.035, strokeLinejoin: 'round' as const };
const thin = { stroke: INK, strokeWidth: 0.022, strokeLinecap: 'round' as const, fill: 'none' };

const ART: Record<string, ReactNode> = {
  chair: (
    <>
      <rect x=".2" y=".26" width=".6" height=".58" rx=".12" fill="#d98a4e" {...line} />
      <rect x=".28" y=".4" width=".44" height=".36" rx=".09" fill="#f0b77e" />
      <rect x=".15" y=".13" width=".7" height=".19" rx=".09" fill="#a85f33" {...line} />
    </>
  ),
  table: (
    <>
      <rect x=".08" y=".08" width=".84" height=".84" rx=".1" fill="#b97a4a" {...line} />
      <rect x=".16" y=".16" width=".68" height=".68" rx=".06" fill="#cf935f" />
      <path d="M.24 .34H.6M.4 .5H.76M.24 .67H.54" {...thin} opacity=".35" />
    </>
  ),
  bed: (
    <>
      <rect x=".08" y=".06" width=".84" height="1.88" rx=".1" fill="#8a5a3c" {...line} />
      <rect x=".14" y=".2" width=".72" height="1.66" rx=".08" fill="#fbf6ea" />
      <rect x=".22" y=".26" width=".56" height=".34" rx=".12" fill="#fff" {...line} />
      <path
        d="M.14 .82H.86V1.76Q.86 1.86 .76 1.86H.24Q.14 1.86 .14 1.76Z"
        fill="#5f8fb8"
        {...line}
      />
      <path d="M.14 .82H.86V1.02H.14Z" fill="#9cc0dc" {...line} />
      <path d="M.38 1.14V1.74M.62 1.14V1.74" {...thin} opacity=".3" />
    </>
  ),
  sofa: (
    <>
      <rect x=".08" y=".1" width="1.84" height=".78" rx=".16" fill="#7a5a94" {...line} />
      <rect x=".28" y=".34" width=".7" height=".48" rx=".09" fill="#ab8bc4" {...line} />
      <rect x="1.02" y=".34" width=".7" height=".48" rx=".09" fill="#ab8bc4" {...line} />
      <circle cx=".44" cy=".44" r=".12" fill="#f0c765" {...line} />
    </>
  ),
  television: (
    <>
      <rect x=".08" y=".56" width=".84" height=".3" rx=".06" fill="#a56d43" {...line} />
      <path d="M.38 .12L.5 .24L.66 .08" {...thin} strokeWidth=".035" />
      <rect x=".12" y=".22" width=".76" height=".5" rx=".08" fill="#3f3a4c" {...line} />
      <rect x=".19" y=".28" width=".52" height=".37" rx=".06" fill="#9fd4d8" />
      <path
        d="M.27 .52L.42 .34"
        stroke="#fff"
        strokeWidth=".05"
        strokeLinecap="round"
        opacity=".7"
      />
      <circle cx=".8" cy=".38" r=".03" fill="#f0c765" />
      <circle cx=".8" cy=".52" r=".03" fill="#e58a76" />
    </>
  ),
  shelf: (
    <>
      <rect x=".08" y=".1" width=".84" height=".8" rx=".05" fill="#8a5a3c" {...line} />
      <path d="M.15 .17H.85V.46H.15ZM.15 .55H.85V.83H.15Z" fill="#5d3b28" />
      <path d="M.18 .2h.1v.26h-.1zM.42 .22h.09v.24h-.09zM.64 .19h.1v.27h-.1z" fill="#d9654f" />
      <path d="M.3 .24h.1v.22h-.1zM.54 .2h.08v.26h-.08zM.2 .59h.1v.24h-.1z" fill="#5fa08a" />
      <path d="M.33 .57h.08v.26h-.08zM.76 .24h.07v.22h-.07zM.44 .6h.1v.23h-.1z" fill="#f0c765" />
      <circle cx=".7" cy=".73" r=".09" fill="#9cc0dc" />
    </>
  ),
  box: (
    <>
      <rect x=".12" y=".12" width=".76" height=".76" rx=".05" fill="#d6a566" {...line} />
      <path d="M.12 .5H.88" {...thin} />
      <rect x=".41" y=".12" width=".18" height=".76" fill="#f0d5a4" />
      <path d="M.41 .12V.88M.59 .12V.88" {...thin} opacity=".5" />
      <path d="M.68 .74l.05-.07l.05 .07M.73 .68V.8" {...thin} />
    </>
  ),
  shrub: (
    <>
      <path
        d="M.5 .07Q.66 .02 .73 .17Q.91 .18 .88 .36Q1 .5 .88 .64Q.9 .82 .73 .84Q.63 .98 .5 .9Q.36 .98 .27 .84Q.1 .82 .12 .64Q0 .5 .12 .36Q.1 .18 .27 .17Q.35 .02 .5 .07Z"
        fill="#5c9a5f"
        {...line}
      />
      <circle cx=".42" cy=".42" r=".22" fill="#7fbb78" />
      <path
        d="M.32 .4q.07-.1 .14 0M.55 .33q.07-.1 .14 0M.5 .62q.07-.1 .14 0M.27 .64q.07-.1 .14 0"
        {...thin}
      />
      <circle cx=".7" cy=".55" r=".045" fill="#e58a76" />
      <circle cx=".45" cy=".76" r=".045" fill="#e58a76" />
    </>
  ),
  rug: (
    <>
      <path
        d="M.2 .12V1.88M.4 .12V1.88M.6 .12V1.88M.8 .12V1.88M1 .12V1.88M1.2 .12V1.88M1.4 .12V1.88M1.6 .12V1.88M1.8 .12V1.88"
        {...thin}
        strokeWidth=".05"
        opacity=".5"
      />
      <rect x=".12" y=".2" width="1.76" height="1.6" rx=".05" fill="#b9574d" {...line} />
      <rect
        x=".25"
        y=".33"
        width="1.5"
        height="1.34"
        rx=".04"
        fill="none"
        stroke="#f3d9a4"
        strokeWidth=".06"
      />
      <path d="M1 .48L1.52 1L1 1.52L.48 1Z" fill="#f3d9a4" />
      <path d="M1 .7L1.3 1L1 1.3L.7 1Z" fill="#46798a" />
    </>
  ),
  stove: (
    <>
      <rect x=".1" y=".08" width=".8" height=".84" rx=".08" fill="#e9e5dc" {...line} />
      <g fill="#55505f" {...line}>
        <circle cx=".32" cy=".29" r=".13" />
        <circle cx=".68" cy=".29" r=".13" />
        <circle cx=".32" cy=".6" r=".13" />
        <circle cx=".68" cy=".6" r=".13" />
      </g>
      <circle cx=".68" cy=".6" r=".06" fill="#e97f4f" />
      <path d="M.24 .83h.01M.41 .83h.01M.58 .83h.01M.75 .83h.01" {...thin} strokeWidth=".07" />
    </>
  ),
  lamp: (
    <>
      <circle cx=".5" cy=".5" r=".44" fill="#ffe9a3" opacity=".55" />
      <circle cx=".5" cy=".5" r=".3" fill="#f0c765" {...line} />
      <path
        d="M.5 .2V.36M.5 .64V.8M.2 .5H.36M.64 .5H.8M.29 .29L.4 .4M.6 .6L.71 .71M.71 .29L.6 .4M.4 .6L.29 .71"
        {...thin}
        opacity=".5"
      />
      <circle cx=".5" cy=".5" r=".11" fill="#fffbe8" {...line} />
    </>
  ),
  car: (
    <>
      <path d="M.35 .1h.3v.8h-.3zM1.35 .1h.3v.8h-.3z" fill={INK} {...line} />
      <rect x=".07" y=".16" width="1.86" height=".68" rx=".24" fill="#cf4f43" {...line} />
      <path d="M1.2 .23Q1.42 .5 1.2 .77L1.02 .7V.3Z" fill="#b8dfe6" {...line} />
      <path d="M.5 .25Q.36 .5 .5 .75L.64 .69V.31Z" fill="#b8dfe6" {...line} />
      <rect x=".64" y=".28" width=".38" height=".44" rx=".07" fill="#e2695b" {...line} />
      <path
        d="M1.84 .29v.08M1.84 .63v.08"
        stroke="#ffe9a3"
        strokeWidth=".09"
        strokeLinecap="round"
      />
    </>
  ),
};

const UNKNOWN = (
  <>
    <rect x=".12" y=".12" width=".76" height=".76" rx=".1" fill="#cfc8d6" {...line} />
    <path
      d="M.38 .4Q.38 .28 .5 .28T.62 .4Q.62 .5 .5 .54V.6M.5 .72v.01"
      {...thin}
      strokeWidth=".06"
    />
  </>
);

/** The picture before turning, with its corner at 0,0. */
export function TypeArt({ type }: { type: string }) {
  return ART[type] ?? UNKNOWN;
}

/** An object where it stands on the board. */
export function PlacedArt({ object }: { object: BoardObject }) {
  const { top, left, width, height } = objectBounds(object);
  const size = objectType(object.type);
  const move = `translate(${left + width / 2} ${top + height / 2})`;
  const turn = `rotate(${object.rotation}) scale(${object.flipped ? -1 : 1} 1)`;
  return (
    <g transform={`${move} ${turn} translate(${-size.width / 2} ${-size.height / 2})`}>
      <TypeArt type={object.type} />
    </g>
  );
}

/** A picture on its own, for the palette and the drag preview. */
export function TypePicture({ type, className }: { type: string; className?: string }) {
  const { width, height } = objectType(type);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden="true">
      <TypeArt type={type} />
    </svg>
  );
}
