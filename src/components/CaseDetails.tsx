import { useState } from 'react';
import {
  addGrid,
  gridTitle,
  MAX_GRIDS,
  removeGrid,
  renameGrid,
  shiftGrid,
} from '../model/grids.ts';
import { DIFFICULTIES } from '../model/library.ts';
import { removeRow, rowsFor, saveRow, type LineRow } from '../model/lineRows.ts';
import { addPeople, createPerson, missingFrom, parsePeople } from '../model/people.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { Icon } from './Icon.tsx';
import { NewBoard } from './NewBoard.tsx';
import { PagePanel } from './PagePanel.tsx';
import { PersonForm } from './PersonForm.tsx';
import { PhotosTab } from './Photos.tsx';
import { Initial, Portrait } from './Portrait.tsx';
import { Sheet } from './Sheet.tsx';
import { TextField } from './TextField.tsx';

export type CaseTab = 'case' | 'people' | 'rules' | 'grids' | 'photos';
const TABS: { value: CaseTab; label: string }[] = [
  { value: 'case', label: 'Case' },
  { value: 'people', label: 'People' },
  { value: 'rules', label: 'General clues' },
  { value: 'grids', label: 'Grids' },
  { value: 'photos', label: 'Photos' },
];

interface Props {
  puzzle: Puzzle;
  tab?: CaseTab;
  onEdit: (change: (puzzle: Puzzle) => Puzzle) => void;
  addPicture: (data: string) => string;
  /** False when this device's storage can't be opened. Then photos can't be kept. */
  canSave: boolean;
  onRead: () => void;
  onPrint: () => void;
  /** The person to open at once. */
  personId?: string;
  onClose: () => void;
}

/** Everything about the puzzle that isn't drawn on the board. All of it can wait. */
export function CaseDetails(props: Props) {
  const [tab, setTab] = useState<CaseTab>(props.tab ?? 'case');
  const [openPersonId, setOpenPersonId] = useState(props.personId);
  return (
    <Sheet title="Case details" size="medium" onClose={props.onClose}>
      <div className="chips" role="group" aria-label="Part of the case">
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            className="chip"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {(tab === 'case' || tab === 'people' || tab === 'rules') && <PagePanel />}
      {tab === 'case' && <CaseTabBody {...props} />}
      {tab === 'people' && (
        <PeopleTab {...props} openId={openPersonId} setOpenId={setOpenPersonId} />
      )}
      {tab === 'rules' && (
        <>
          <LineList
            title="General clues"
            add="Add a general clue"
            lines={props.puzzle.generalClues}
            onChange={(generalClues) => props.onEdit((p) => ({ ...p, generalClues }))}
          />
          <LineList
            title="Special rules"
            add="Add a special rule"
            lines={props.puzzle.specialRules}
            onChange={(specialRules) => props.onEdit((p) => ({ ...p, specialRules }))}
          />
        </>
      )}
      {tab === 'grids' && <GridsTab {...props} />}
      {tab === 'photos' && <PhotosTab {...props} />}
    </Sheet>
  );
}

function CaseTabBody({ puzzle, onEdit, onPrint }: Props) {
  const missing = missingFrom(puzzle);
  const { source } = puzzle;
  const sourceField = (key: keyof Puzzle['source'], label: string, max: number) => (
    <TextField
      label={label}
      value={source[key] ?? ''}
      max={max}
      onSave={(value) =>
        onEdit((p) => {
          const { [key]: _, ...rest } = p.source;
          return { ...p, source: value ? { ...rest, [key]: value } : rest };
        })
      }
    />
  );
  return (
    <>
      <TextField
        label="Title"
        value={puzzle.title}
        max={200}
        onSave={(title) => onEdit((p) => ({ ...p, title }))}
      />
      {sourceField('book', 'Book', 120)}
      <div className="grid grid-cols-2 gap-3">
        {sourceField('caseNumber', 'Case number', 40)}
        {sourceField('page', 'Page', 40)}
      </div>
      <TextField
        label="Difficulty"
        value={puzzle.difficulty ?? ''}
        max={40}
        list="difficulties"
        onSave={(difficulty) =>
          onEdit(({ difficulty: _, ...rest }) => (difficulty ? { ...rest, difficulty } : rest))
        }
      />
      <datalist id="difficulties">
        {DIFFICULTIES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={puzzle.status === 'ready'}
          onChange={(event) => {
            const status = event.target.checked ? 'ready' : 'draft';
            onEdit((p) => ({ ...p, status }));
          }}
        />
        The board is finished
      </label>
      <button className="button self-start px-3" onClick={onPrint}>
        <Icon name="print" size={18} /> Print…
      </button>
      {missing.length > 0 && (
        <section className="text-(--text-muted)">
          <h3 className="text-sm font-bold">Not there yet</h3>
          <ul className="list-disc pl-5 text-sm">
            {missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-1 text-sm">You can play without any of these.</p>
        </section>
      )}
    </>
  );
}

function PeopleTab({
  puzzle,
  onEdit,
  addPicture,
  openId,
  setOpenId,
}: Props & { openId: string | undefined; setOpenId: (id: string | undefined) => void }) {
  const [text, setText] = useState('');
  const [pasting, setPasting] = useState(puzzle.people.length === 0);
  const found = parsePeople(text);
  const open = puzzle.people.find((person) => person.id === openId);
  if (open) {
    return (
      <PersonForm
        key={open.id}
        person={open}
        puzzle={puzzle}
        onEdit={onEdit}
        addPicture={addPicture}
        onDone={() => setOpenId(undefined)}
      />
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {puzzle.people.map((person) => (
          <li key={person.id}>
            <button className="person-row" onClick={() => setOpenId(person.id)}>
              <Portrait person={person} className="h-12 w-12 flex-none" />
              <Initial person={person} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">
                  {person.name || 'No name yet'}
                  {person.isVictim && ' · Victim'}
                </span>
                <span className="block truncate text-sm text-(--text-muted)">
                  {person.clue || (person.isVictim ? '' : 'No clue yet')}
                </span>
              </span>
              <Icon name="edit" size={18} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          className="button px-3"
          onClick={() => {
            const person = createPerson({ name: '', clue: '' }, puzzle.people);
            onEdit((p) => ({ ...p, people: [...p.people, person] }));
            setOpenId(person.id);
          }}
        >
          <Icon name="plus" size={18} /> Add a person
        </button>
        {!pasting && (
          <button className="button px-3" onClick={() => setPasting(true)}>
            Paste a list
          </button>
        )}
      </div>
      {pasting && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-(--text-muted)">
              Or paste a list, one person on each line. Add “(victim)” after the victim’s name.
            </span>
            <textarea
              className="field py-2"
              rows={6}
              value={text}
              placeholder={
                'Andy: He was in the Pigsty.\nVera (victim): She was alone with the murderer.'
              }
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <button
            className="button primary px-4"
            disabled={found.length === 0}
            onClick={() => {
              onEdit((p) => addPeople(p, found));
              setText('');
              setPasting(false);
            }}
          >
            {found.length === 0
              ? 'Add people'
              : `Add ${found.length === 1 ? found[0]!.name : `${found.length} people`}`}
          </button>
        </div>
      )}
    </>
  );
}

function LineList(props: {
  title: string;
  add: string;
  lines: string[];
  onChange: (lines: string[]) => void;
}) {
  const { title, lines, onChange } = props;
  const [adding, setAdding] = useState(false);
  const [known, setKnown] = useState<LineRow[]>([]);
  const rows = rowsFor(known, lines);
  if (rows !== known) setKnown(rows);
  const change = (next: LineRow[]) => {
    setKnown(next);
    onChange(next.map(({ text }) => text));
  };
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-bold">{title}</h3>
      {rows.map(({ key, text }, i) => (
        <div key={key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              label={`${title} ${i + 1}`}
              hideLabel
              value={text}
              max={2000}
              lines={2}
              onSave={(value) => change(saveRow(rows, key, value))}
            />
          </div>
          <button
            className="button"
            aria-label={`Remove: ${text.slice(0, 40)}`}
            onClick={() => change(removeRow(rows, key))}
          >
            <Icon name="delete" size={18} />
          </button>
        </div>
      ))}
      {adding ? (
        <div
          onBlur={(event) => {
            // Still the active one when only the window was left, to copy a clue for example.
            if (event.target !== document.activeElement) setAdding(false);
          }}
        >
          <TextField
            label={props.add}
            hideLabel
            autoFocus
            placeholder={props.add}
            value=""
            max={2000}
            lines={2}
            onSave={(value) => {
              onChange([...lines, value]);
              setAdding(false);
            }}
          />
        </div>
      ) : (
        <button className="button self-start px-3" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} /> {props.add}
        </button>
      )}
    </section>
  );
}

function GridsTab({ puzzle, onEdit }: Props) {
  const [adding, setAdding] = useState(false);
  const { grids } = puzzle;
  return (
    <>
      {grids.map((grid, i) => (
        <div key={grid.id} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              label={`Grid ${i + 1}: ${grid.rows} × ${grid.columns}`}
              value={grid.name}
              placeholder={gridTitle(grid, i)}
              max={80}
              onSave={(name) => onEdit((p) => renameGrid(p, grid.id, name))}
            />
          </div>
          {grids.length > 1 && (
            <>
              <button
                className="button"
                aria-label={`Move ${gridTitle(grid, i)} earlier`}
                disabled={i === 0}
                onClick={() => onEdit((p) => shiftGrid(p, grid.id, -1))}
              >
                ↑
              </button>
              <button
                className="button"
                aria-label={`Remove ${gridTitle(grid, i)}`}
                title="Remove. Undo brings it back."
                onClick={() => onEdit((p) => removeGrid(p, grid.id))}
              >
                <Icon name="delete" size={18} />
              </button>
            </>
          )}
        </div>
      ))}
      <button
        className="button self-start px-3"
        disabled={grids.length >= MAX_GRIDS}
        onClick={() => setAdding(true)}
      >
        <Icon name="plus" size={18} /> Add a grid
      </button>
      {grids.length > 1 && (
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm text-(--text-muted)">
            When a person is placed, shade their row and column
          </legend>
          {(
            [
              ['separate', 'On their own grid only'],
              ['rows', 'Rows run across all grids'],
              ['columns', 'Columns run across all grids'],
              ['continuous', 'Both run across all grids'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="shading"
                className="h-5 w-5"
                checked={puzzle.multiGridShading === value}
                onChange={() => onEdit((p) => ({ ...p, multiGridShading: value }))}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {adding && (
        <NewBoard
          title="Add a grid"
          onClose={() => setAdding(false)}
          onCreate={(rows, columns) => {
            setAdding(false);
            onEdit((p) => addGrid(p, rows, columns));
          }}
        />
      )}
    </>
  );
}
