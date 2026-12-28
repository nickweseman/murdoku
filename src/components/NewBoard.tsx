import { useState } from 'react';
import { MAX_SIDE, MIN_SIDE } from '../model/geometry.ts';
import { Icon } from './Icon.tsx';
import { Sheet } from './Sheet.tsx';

const QUICK_SIZES = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

/** Picks a size for fresh graph paper. */
export function NewBoard(props: {
  title: string;
  note?: string;
  onCreate: (rows: number, columns: number) => void;
  /** Looks for a printed case by a photo. Missing where no boards can be kept. */
  onFind?: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(6);
  const [columns, setColumns] = useState(6);

  const stepper = (label: string, value: number, set: (value: number) => void) => (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <button
          className="button"
          aria-label={`Fewer ${label.toLowerCase()}`}
          disabled={value <= MIN_SIDE}
          onClick={() => set(value - 1)}
        >
          −
        </button>
        <output className="w-7 text-center font-bold">{value}</output>
        <button
          className="button"
          aria-label={`More ${label.toLowerCase()}`}
          disabled={value >= MAX_SIDE}
          onClick={() => set(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );

  return (
    <Sheet title={props.title} onClose={props.onClose}>
      {props.note && <p className="text-(--text-muted)">{props.note}</p>}
      <div className="grid grid-cols-4 gap-2">
        {QUICK_SIZES.map((n) => (
          <button key={n} className="button px-0" onClick={() => props.onCreate(n, n)}>
            {n} × {n}
          </button>
        ))}
      </div>
      {stepper('Rows', rows, setRows)}
      {stepper('Columns', columns, setColumns)}
      <button className="button primary px-4" onClick={() => props.onCreate(rows, columns)}>
        Create {rows} × {columns}
      </button>
      {props.onFind && (
        <div className="flex flex-col gap-2 border-t border-(--border) pt-4">
          <p className="text-sm text-(--text-muted)">
            Is it a printed case? Then it is probably in Boards already. A photo of the page finds
            it, and can start a new board if it isn’t there.
          </p>
          <button className="button self-start px-3" onClick={props.onFind}>
            <Icon name="photo" size={18} /> Find by photo
          </button>
        </div>
      )}
    </Sheet>
  );
}
