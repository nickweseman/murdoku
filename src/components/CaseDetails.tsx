import { DIFFICULTIES } from '../model/library.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { Sheet } from './Sheet.tsx';

/** Title, source and difficulty. Everything is optional. */
export function CaseDetails(props: {
  puzzle: Puzzle;
  onSave: (change: (puzzle: Puzzle) => Puzzle) => void;
  onClose: () => void;
}) {
  const { puzzle } = props;
  const field = (
    name: string,
    label: string,
    value: string | undefined,
    max: number,
    list = '',
  ) => (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-(--text-muted)">{label}</span>
      <input
        name={name}
        className="field"
        defaultValue={value ?? ''}
        maxLength={max}
        autoComplete="off"
        list={list || undefined}
      />
    </label>
  );
  return (
    <Sheet title="Case details" onClose={props.onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const read = (name: string) => String(data.get(name) ?? '').trim();
          props.onSave((before) => {
            const { difficulty: _, ...rest } = before;
            const source: Puzzle['source'] = {};
            for (const key of ['book', 'caseNumber', 'page'] as const) {
              if (read(key)) source[key] = read(key);
            }
            return {
              ...rest,
              title: read('title'),
              source,
              ...(read('difficulty') ? { difficulty: read('difficulty') } : {}),
              status: data.has('ready') ? 'ready' : 'draft',
            };
          });
          props.onClose();
        }}
      >
        {field('title', 'Title', puzzle.title, 200)}
        {field('book', 'Book', puzzle.source.book, 120)}
        <div className="grid grid-cols-2 gap-3">
          {field('caseNumber', 'Case number', puzzle.source.caseNumber, 40)}
          {field('page', 'Page', puzzle.source.page, 40)}
        </div>
        {field('difficulty', 'Difficulty', puzzle.difficulty, 40, 'difficulties')}
        <datalist id="difficulties">
          {DIFFICULTIES.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            name="ready"
            className="h-5 w-5"
            defaultChecked={puzzle.status === 'ready'}
          />
          The board is finished and ready to play
        </label>
        <button className="button primary px-4">Save</button>
      </form>
    </Sheet>
  );
}
