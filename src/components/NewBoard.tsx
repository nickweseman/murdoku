import { useEffect, useRef, useState } from 'react';

const QUICK_SIZES = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

/** Picks a size for fresh graph paper. */
export function NewBoard(props: {
  hasContent: boolean;
  onCreate: (rows: number, columns: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState(6);
  const [columns, setColumns] = useState(6);

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  const stepper = (label: string, value: number, set: (value: number) => void) => (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <button
          className="button"
          aria-label={`Fewer ${label.toLowerCase()}`}
          disabled={value <= 4}
          onClick={() => set(value - 1)}
        >
          −
        </button>
        <output className="w-7 text-center font-bold">{value}</output>
        <button
          className="button"
          aria-label={`More ${label.toLowerCase()}`}
          disabled={value >= 24}
          onClick={() => set(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );

  return (
    <dialog
      ref={dialog}
      aria-labelledby="new-board-title"
      className="sheet"
      onClose={props.onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="flex flex-col gap-4 p-5">
        <h2 id="new-board-title" className="text-xl font-bold">
          New board
        </h2>
        {props.hasContent && (
          <p className="text-(--text-muted)">
            This replaces the board you’re working on. Undo brings it back.
          </p>
        )}
        <div className="grid grid-cols-4 gap-2">
          {QUICK_SIZES.map((n) => (
            <button key={n} className="button px-0" onClick={() => props.onCreate(n, n)}>
              {n} × {n}
            </button>
          ))}
        </div>
        {stepper('Rows', rows, setRows)}
        {stepper('Columns', columns, setColumns)}
        <div className="flex justify-end gap-2">
          <button className="button px-4" onClick={() => dialog.current!.close()}>
            Cancel
          </button>
          <button className="button primary px-4" onClick={() => props.onCreate(rows, columns)}>
            Create {rows} × {columns}
          </button>
        </div>
      </div>
    </dialog>
  );
}
