import { useRef, useState } from 'react';
import { savePages } from '../lib/draftStore.ts';
import { toPage, turned, usePage } from '../lib/pages.ts';
import { gridTitle, MAX_GRIDS } from '../model/grids.ts';
import { createGrid, type Grid, type Puzzle } from '../model/puzzle.ts';
import {
  addPages,
  MAX_PAGES,
  newPageId,
  placePhoto,
  removeGridPhoto,
  removePage,
  turnPage,
} from '../model/tracing.ts';
import { Icon } from './Icon.tsx';
import { LineUp } from './LineUp.tsx';

/** Takes or chooses photos and hands them over by their new ids. It doesn't store them. */
export function AddPages(props: {
  label: string;
  primary?: boolean;
  /** How many more fit. */
  room: number;
  /** `message` says which photos were left out. */
  onAdd: (pages: Record<string, string>, message?: string) => void | Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  const add = async (files: File[]) => {
    const pages: Record<string, string> = {};
    let failed = 0;
    // One at a time, because several large photos at once can be too much for a phone.
    for (const file of files.slice(0, props.room)) {
      try {
        pages[newPageId()] = await toPage(file);
      } catch {
        failed++;
      }
    }
    const problems = [
      failed > 0 &&
        `${failed === 1 ? 'One file' : `${failed} files`} couldn’t be opened as a picture. iPhone photos can need a connection the first time.`,
      files.length > props.room && `Only ${props.room} more could be added.`,
    ].filter(Boolean);
    const leftOut = problems.join(' ') || undefined;
    setMessage(leftOut);
    if (Object.keys(pages).length > 0) await props.onAdd(pages, leftOut);
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        className={`button px-3 ${props.primary ? 'primary' : ''}`}
        disabled={busy || props.room < 1}
        onClick={() => input.current!.click()}
      >
        <Icon name="photo" size={18} /> {busy ? 'Preparing…' : props.label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length === 0) return;
          setBusy(true);
          setMessage(undefined);
          add(files)
            .catch(() => setMessage('The photo couldn’t be saved on this device.'))
            .finally(() => setBusy(false));
        }}
      />
      {message && (
        <p role="status" className="text-(--problem)">
          {message}
        </p>
      )}
    </div>
  );
}

/** The photos of the book's pages, and which grid is where on them. */
export function PhotosTab(props: {
  puzzle: Puzzle;
  canSave: boolean;
  onEdit: (change: (puzzle: Puzzle) => Puzzle) => void;
  onRead: () => void;
}) {
  const { puzzle, onEdit } = props;
  const { grids } = puzzle;
  const photos = puzzle.photos ?? [];
  /** The grid being lined up. One that isn't on the board yet is added at the end. */
  const [lining, setLining] = useState<Grid>();
  const liningIndex = grids.findIndex(({ id }) => id === lining?.id);
  const [failed, setFailed] = useState(false);

  const turn = async (id: string, page: string) => {
    const newId = newPageId();
    await savePages({ [newId]: await turned(page) });
    onEdit((p) => turnPage(p, id, newId));
  };

  if (!props.canSave) return <p>Photos can’t be kept, because this device isn’t saving.</p>;
  return (
    <>
      {photos.length === 0 && (
        <p className="text-(--text-muted)">
          Take a photo of the page from straight above, in even light. It appears faintly behind the
          board while you build, so you can draw over it.
        </p>
      )}
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((id, i) => (
            <PageCard
              key={id}
              id={id}
              name={`Page ${i + 1}`}
              onTurn={(page) => {
                setFailed(false);
                return turn(id, page).catch(() => setFailed(true));
              }}
              onRemove={() => onEdit((p) => removePage(p, id))}
            />
          ))}
        </ul>
      )}
      {failed && <p className="text-(--problem)">The page couldn’t be turned.</p>}
      {photos.length < MAX_PAGES && (
        <AddPages
          label={photos.length ? 'Add another page' : 'Add a photo'}
          room={MAX_PAGES - photos.length}
          onAdd={async (pages) => {
            await savePages(pages);
            onEdit((p) => addPages(p, Object.keys(pages)));
          }}
        />
      )}
      {photos.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-bold">Line up the board</h3>
          {grids.map((grid, i) => {
            const page = grid.photo ? photos.indexOf(grid.photo.pictureId) : -1;
            return (
              <div key={grid.id} className="flex flex-wrap items-center gap-2">
                <span className="mr-auto">
                  {grids.length > 1 ? gridTitle(grid, i) : 'Board'}, {grid.rows} × {grid.columns}
                  {page >= 0 && <span className="text-(--text-muted)"> · on page {page + 1}</span>}
                </span>
                <button
                  className={`button px-3 ${grid.photo ? '' : 'primary'}`}
                  onClick={() => setLining(grid)}
                >
                  {grid.photo ? 'Adjust' : 'Set the corners'}
                </button>
                {grid.photo && (
                  <button
                    className="button px-3"
                    onClick={() =>
                      onEdit((p) => ({
                        ...p,
                        grids: p.grids.map((g) => (g.id === grid.id ? removeGridPhoto(g) : g)),
                      }))
                    }
                  >
                    Take photo off
                  </button>
                )}
              </div>
            );
          })}
          {grids.some((grid) => grid.photo) && (
            <button className="button primary self-start px-4" onClick={props.onRead}>
              Read the page…
            </button>
          )}
          {grids.every((grid) => grid.photo) && grids.length < MAX_GRIDS && (
            <button className="button self-start px-3" onClick={() => setLining(createGrid())}>
              <Icon name="plus" size={18} /> Another grid is printed on the page
            </button>
          )}
        </section>
      )}
      {lining && (
        <LineUp
          grid={lining}
          pages={photos}
          onClose={() => setLining(undefined)}
          nameless={
            grids.length > 1 || liningIndex < 0
              ? gridTitle({ ...lining, name: '' }, liningIndex < 0 ? grids.length : liningIndex)
              : undefined
          }
          onDone={(photo, name) => {
            const place = (grid: Grid) => ({ ...placePhoto(grid, photo), name });
            onEdit((p) => ({
              ...p,
              grids: p.grids.some(({ id }) => id === lining.id)
                ? p.grids.map((g) => (g.id === lining.id ? place(g) : g))
                : [...p.grids, place(lining)],
            }));
            setLining(undefined);
          }}
        />
      )}
    </>
  );
}

function PageCard(props: {
  id: string;
  name: string;
  onTurn: (page: string) => Promise<void>;
  onRemove: () => void;
}) {
  const page = usePage(props.id);
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex flex-col gap-1">
      <div className="grid h-36 place-items-center overflow-hidden rounded-lg border border-(--border) text-center text-sm text-(--text-muted)">
        {page ? (
          <img src={page} alt={props.name} className="max-h-36" />
        ) : page === null ? (
          'Not on this device yet'
        ) : (
          'Loading…'
        )}
      </div>
      <div className="flex items-center">
        <span className="mr-auto text-sm">{props.name}</span>
        <button
          className="button ghost"
          aria-label={`Turn ${props.name}`}
          title="Turn a quarter to the right"
          disabled={!page || busy}
          onClick={() => {
            setBusy(true);
            void props.onTurn(page!).finally(() => setBusy(false));
          }}
        >
          <Icon name="rotate" size={18} />
        </button>
        <button
          className="button ghost"
          aria-label={`Remove ${props.name}`}
          title="Remove. Undo brings it back."
          onClick={props.onRemove}
        >
          <Icon name="delete" size={18} />
        </button>
      </div>
    </li>
  );
}
