import { useState } from 'react';
import { pictureById } from '../model/assets.ts';
import {
  changeClue,
  changePerson,
  initialOwner,
  PERSON_COLORS,
  removePerson,
  setVictim,
} from '../model/people.ts';
import { PART_NAMES, partsOf, PORTRAIT_PARTS } from '../model/portraits.ts';
import type { Person, Puzzle } from '../model/puzzle.ts';
import { ColorField } from './ColorField.tsx';
import { PicturePicker } from './PicturePicker.tsx';
import { Portrait } from './Portrait.tsx';
import { TextField } from './TextField.tsx';

/** Everything about one person. Each change is saved as it is made. */
export function PersonForm(props: {
  person: Person;
  puzzle: Puzzle;
  onEdit: (change: (puzzle: Puzzle) => Puzzle) => void;
  addPicture: (data: string) => string;
  onDone: () => void;
}) {
  const { person, puzzle, onEdit } = props;
  const { id } = person;
  const [faceOpen, setFaceOpen] = useState(false);
  const [picture, setPicture] = useState<string>();
  const set = (fields: Partial<Person>) => onEdit((p) => changePerson(p, id, fields));
  const parts = partsOf(person);
  const groups = [
    ...new Set([
      ...puzzle.people.flatMap((p) => p.group ?? []),
      // A heading is often the name of a location.
      ...(puzzle.grids.length > 1 ? puzzle.grids.flatMap((g) => g.name || []) : []),
    ]),
  ];
  const saved =
    person.portrait?.kind === 'picture' ? pictureById(person.portrait.pictureId) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <Portrait person={person} className="h-20 w-20 flex-none" />
        <div className="grid min-w-0 flex-1 grid-cols-[1fr_5rem] gap-3">
          <TextField label="Name" value={person.name} max={80} onSave={(name) => set({ name })} />
          <TextField
            label="Initial"
            value={person.initial}
            max={2}
            problem={(initial) => {
              const owner = initial && initialOwner(puzzle.people, id, initial);
              return owner ? `Used by ${owner.name}` : undefined;
            }}
            onSave={(initial) => set({ initial })}
          />
        </div>
      </div>
      <TextField
        label="Clue, as printed"
        value={person.clue}
        max={2000}
        lines={3}
        onSave={(clue) => onEdit((p) => changeClue(p, id, clue))}
      />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Man or woman">
        {(['man', 'woman'] as const).map((gender) => (
          <button
            key={gender}
            className="chip"
            aria-pressed={person.gender === gender}
            onClick={() => set({ gender: person.gender === gender ? undefined : gender })}
          >
            {gender === 'man' ? 'Man' : 'Woman'}
          </button>
        ))}
        <button
          className="chip"
          aria-pressed={person.isVictim}
          onClick={() => onEdit((p) => setVictim(p, person.isVictim ? undefined : id))}
        >
          Victim
        </button>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Color</legend>
        <div className="grid grid-cols-8 gap-1.5">
          {PERSON_COLORS.map((color, i) => (
            <button
              key={color}
              className="swatch"
              style={{ background: color }}
              aria-label={`Color ${i + 1}`}
              aria-pressed={person.color === color}
              onClick={() => set({ color })}
            />
          ))}
        </div>
        <ColorField
          label="Any other color"
          value={person.color}
          onSave={(color) => set({ color })}
        />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Group, such as Crew"
          value={person.group ?? ''}
          max={80}
          list="person-groups"
          onSave={(group) => set({ group })}
        />
        <TextField
          label="Traits, separated by commas"
          value={person.traits.join(', ')}
          max={400}
          onSave={(text) =>
            set({
              traits: text
                .split(',')
                .map((trait) => trait.trim().slice(0, 80))
                .filter(Boolean),
            })
          }
        />
        <datalist id="person-groups">
          {groups.map((group) => (
            <option key={group} value={group} />
          ))}
        </datalist>
      </div>

      <button
        className="button justify-start px-3"
        aria-expanded={faceOpen}
        onClick={() => setFaceOpen(!faceOpen)}
      >
        {faceOpen ? 'Close portrait' : 'Change portrait'}
      </button>
      {faceOpen && (
        <div className="flex flex-col gap-3">
          {PART_NAMES.map(({ part, label }) => (
            <div key={part} className="flex flex-col gap-1">
              <span className="text-sm text-(--text-muted)">{label}</span>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {PORTRAIT_PARTS[part].map((option) => (
                  <button
                    key={option}
                    className="portrait-option"
                    aria-label={`${label}: ${option}`}
                    aria-pressed={person.portrait?.kind !== 'picture' && parts[part] === option}
                    onClick={() =>
                      set({ portrait: { kind: 'parts', parts: { ...parts, [part]: option } } })
                    }
                  >
                    {option.startsWith('#') ? (
                      <span className="block h-9 w-9 rounded-lg" style={{ background: option }} />
                    ) : (
                      <Portrait
                        className="h-12 w-12"
                        person={{
                          ...person,
                          portrait: { kind: 'parts', parts: { ...parts, [part]: option } },
                        }}
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="text-sm text-(--text-muted)">Or crop one from a photo:</p>
          <PicturePicker
            value={picture ?? saved}
            shape={1}
            onChange={(next) => {
              setPicture(next);
              if (!next && saved) set({ portrait: undefined });
            }}
          />
          {picture && (
            <button
              className="button primary px-4"
              onClick={() => {
                set({ portrait: { kind: 'picture', pictureId: props.addPicture(picture) } });
                setPicture(undefined);
                setFaceOpen(false);
              }}
            >
              Use this picture
            </button>
          )}
        </div>
      )}
      <div className="flex justify-between gap-2">
        <button
          className="button px-3"
          onClick={() => {
            props.onDone();
            onEdit((p) => removePerson(p, id));
          }}
        >
          Remove {person.name || 'person'}
        </button>
        <button className="button primary px-4" onClick={props.onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
