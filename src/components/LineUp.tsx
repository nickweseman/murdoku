import { useEffect, useRef, useState } from 'react';
import { readPixels, usePage } from '../lib/pages.ts';
import { MAX_SIDE, MIN_SIDE } from '../model/geometry.ts';
import type { Grid, GridPhoto } from '../model/puzzle.ts';
import {
  areUsable,
  DEFAULT_CORNERS,
  findBend,
  guessSize,
  onPhoto,
  type Bend,
  type Pixels,
  type Spot,
} from '../model/straighten.ts';
import { isUndrawn } from '../model/tracing.ts';
import { PageView } from './PageView.tsx';
import { Sheet } from './Sheet.tsx';

/** Sets a grid's corners on a page photo, and how many squares are printed between them. */
export function LineUp(props: {
  grid: Grid;
  /** Ids of the page photos to choose from. */
  pages: string[];
  /** What the grid is called without a name. Only when there are several is a name asked for. */
  nameless?: string;
  onDone: (photo: Omit<GridPhoto, 'at'>, name: string) => void;
  onClose: () => void;
}) {
  const { grid, pages } = props;
  const { photo } = grid;
  const undrawn = isUndrawn(grid);
  const [pictureId, setPictureId] = useState(photo?.pictureId ?? pages[0]!);
  const [corners, setCorners] = useState<Spot[]>(photo?.corners ?? DEFAULT_CORNERS);
  const [name, setName] = useState(grid.name);
  const [rows, setRows] = useState(photo?.rows ?? grid.rows);
  const [columns, setColumns] = useState(photo?.columns ?? grid.columns);
  /** The app only guesses until the player has said how many there are. */
  const [guessing, setGuessing] = useState(!photo && undrawn);
  const [guessed, setGuessed] = useState(false);
  const page = usePage(pictureId);
  const usable = areUsable(corners);

  const pixels = useRef<{ page: string; read: Promise<Pixels> }>(undefined);
  const readPage = (from: string) => {
    if (pixels.current?.page !== from) {
      pixels.current = { page: from, read: readPixels(from, 1600) };
    }
    return pixels.current.read;
  };
  useEffect(() => {
    // Until a corner is moved, there's nothing to go by.
    if (!guessing || !page || corners === DEFAULT_CORNERS) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const found = await readPage(page)
        .then((read) => guessSize(read, corners))
        .catch(() => undefined);
      if (stale) return;
      setGuessed(found !== undefined);
      if (!found) return;
      setRows(found.rows);
      setColumns(found.columns);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [guessing, page, corners]);

  /** How the page curves, for the corners and size it was found with. */
  const [curve, setCurve] = useState<{ of: string; bend: Bend | undefined }>();
  const place = JSON.stringify([pictureId, corners, rows, columns]);
  useEffect(() => {
    if (!page || corners === DEFAULT_CORNERS) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const bend = await readPage(page)
        .then((read) => findBend(read, corners, rows, columns))
        .catch(() => undefined);
      if (!stale) setCurve({ of: place, bend });
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [page, place]);
  const bend = curve?.of === place ? curve.bend : undefined;

  const stepper = (label: string, value: number, set: (value: number) => void) => (
    <span className="flex items-center gap-1">
      <span className="-order-2 w-16">{label}</span>
      {([-1, 1] as const).map((by) => (
        <button
          key={by}
          className="button"
          style={{ order: by }}
          aria-label={`${by < 0 ? 'Fewer' : 'More'} ${label.toLowerCase()}`}
          disabled={value + by < MIN_SIDE || value + by > MAX_SIDE}
          onClick={() => {
            setGuessing(false);
            set(value + by);
          }}
        >
          {by < 0 ? '−' : '+'}
        </button>
      ))}
      <output className="w-7 text-center font-bold">{value}</output>
    </span>
  );

  return (
    <Sheet title="Line up the photo" wide onClose={props.onClose}>
      <p className="text-sm text-(--text-muted)">
        Drag the four dots onto the corners of the printed grid. Then set the rows and columns so
        the blue lines lie on the printed ones. They follow a page that curves.
      </p>
      {props.nameless && (
        <label className="flex items-center gap-2">
          Name
          <input
            className="field min-w-0 flex-1"
            value={name}
            maxLength={80}
            placeholder={`${props.nameless}, or as printed on the page`}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      {pages.length > 1 && (
        <div className="chips" role="group" aria-label="Page">
          {pages.map((id, i) => (
            <button
              key={id}
              className="chip"
              aria-pressed={id === pictureId}
              onClick={() => setPictureId(id)}
            >
              Page {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className="line-up">
        {page && (
          <PageView page={page} corners={corners} onCorners={setCorners}>
            {({ width, height }) =>
              usable && (
                <path
                  d={gridLines(corners, bend, rows, columns, width, height)}
                  fill="none"
                  stroke="#1f7ae0"
                  strokeOpacity=".85"
                  // As thin under the magnifier, so it doesn't hide the corner.
                  vectorEffect="non-scaling-stroke"
                  strokeWidth="1.5"
                />
              )
            }
          </PageView>
        )}
        {page === null && <p className="p-4">This photo isn’t on this device yet.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {stepper('Rows', rows, setRows)}
        {stepper('Columns', columns, setColumns)}
        <p role="status" className="min-w-0 flex-1 basis-48 text-sm text-(--text-muted)">
          {!usable
            ? 'The corners are crossed or too close together.'
            : guessing && guessed
              ? 'The app guessed the count. Check it against the page.'
              : undrawn
                ? 'The board takes this size.'
                : `The board keeps its size, ${grid.rows} × ${grid.columns}.`}
        </p>
        <button
          className="button primary px-4"
          disabled={!usable || !page}
          onClick={() => props.onDone({ pictureId, corners, rows, columns }, name.trim())}
        >
          Done
        </button>
      </div>
    </Sheet>
  );
}

function gridLines(
  corners: Spot[],
  bend: Bend | undefined,
  rows: number,
  columns: number,
  width: number,
  height: number,
): string {
  const place = onPhoto(corners, bend);
  /** A line in short pieces, because a page can curve. */
  const line = (at: (along: number) => Spot) =>
    Array.from({ length: bend ? 25 : 2 }, (_, i, last = bend ? 24 : 1) => at(i / last))
      .map(({ x, y }, i) => `${i ? 'L' : 'M'}${x * width} ${y * height}`)
      .join('');
  let path = '';
  for (let i = 0; i <= rows; i++) path += line((along) => place(along, i / rows));
  for (let i = 0; i <= columns; i++) path += line((along) => place(i / columns, along));
  return path;
}
