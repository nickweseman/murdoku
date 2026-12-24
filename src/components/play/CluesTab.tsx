import type { Person } from '../../model/puzzle.ts';
import { annotate } from '../../model/session.ts';
import { Icon } from '../Icon.tsx';
import { Initial, Portrait } from '../Portrait.tsx';
import type { PlayContext } from './context.ts';

export function CluesTab({ context }: { context: PlayContext }) {
  const { puzzle, attempt } = context;
  const pinned = [
    ...puzzle.generalClues.map((text) => ({ kind: 'Clue', text })),
    ...puzzle.specialRules.map((text) => ({ kind: 'Rule', text })),
  ];
  return (
    <>
      {pinned.length > 0 && (
        <ul className="pinned">
          {pinned.map(({ kind, text }, i) => (
            <li key={i}>
              <b>{kind}:</b> {text}
            </li>
          ))}
        </ul>
      )}
      {puzzle.people.length === 0 && (
        <p className="text-(--text-muted)">
          No people yet. Tap the title at the top, then People, to add them.
        </p>
      )}
      <div className="clue-cards">
        {puzzle.people.map((person) => (
          <ClueCard key={person.id} person={person} context={context} />
        ))}
        {attempt.board.lists.custom.map((row) => (
          <button
            key={row.id}
            className="clue-card row-card"
            aria-pressed={context.ownerId === row.id}
            onClick={() => context.tapOwner(row.id)}
          >
            <span className="initial" style={{ background: row.color }}>
              {row.symbol}
            </span>
            <span className="min-w-0 truncate font-bold">{row.name || 'Unnamed row'}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function ClueCard({ person, context }: { person: Person; context: PlayContext }) {
  const { attempt, change } = context;
  const { id } = person;
  const selected = context.ownerId === id;
  const picked = context.litTargets.some((t) => t.kind === 'person' && t.personId === id);
  const marks = attempt.clueMarks[id] ?? { used: false, highlighted: false };
  const struck = attempt.struckPeople.includes(id);
  const setMarks = (fields: Partial<typeof marks>) =>
    change((a) => annotate(a, { clueMarks: { ...a.clueMarks, [id]: { ...marks, ...fields } } }));
  return (
    <div
      className="clue-card"
      data-selected={selected}
      data-picked={picked}
      data-struck={struck}
      data-placed={attempt.board.placements[id] !== undefined}
      data-highlighted={marks.highlighted}
    >
      <button
        className="clue-main"
        aria-pressed={selected}
        onClick={(event) => context.tapOwner(id, event.shiftKey)}
      >
        <span className="flex items-center gap-2">
          <Portrait person={person} className="h-11 w-11 flex-none" />
          <Initial person={person} />
          <span className="min-w-0">
            <span className="block truncate font-bold">{person.name}</span>
            <span className="block truncate text-xs text-(--text-muted)">
              {[
                person.isVictim && 'Victim',
                person.gender && (person.gender === 'man' ? '♂ Man' : '♀ Woman'),
                person.group,
                ...person.traits,
                attempt.board.placements[id] && 'Placed',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          {attempt.notes.people[id] && <span className="note-dot" title="Has a note" />}
        </span>
        {person.clue && (
          <span className={`clue-text ${marks.used ? 'used' : ''}`}>{person.clue}</span>
        )}
      </button>
      {selected && !context.picking && (
        <div className="clue-actions">
          <button
            className="chip"
            aria-pressed={marks.used}
            onClick={() => setMarks({ used: !marks.used })}
          >
            Used
          </button>
          <button
            className="chip"
            aria-pressed={marks.highlighted}
            aria-label="Highlight this clue"
            onClick={() => setMarks({ highlighted: !marks.highlighted })}
          >
            <Icon name={marks.highlighted ? 'starred' : 'star'} size={16} />
          </button>
          <button
            className="chip"
            aria-pressed={struck}
            onClick={() =>
              change((a) =>
                annotate(a, {
                  struckPeople: struck
                    ? a.struckPeople.filter((other) => other !== id)
                    : [...a.struckPeople, id],
                }),
              )
            }
          >
            Strike off
          </button>
          <button className="chip" onClick={() => context.openNote(id)}>
            Note
          </button>
        </div>
      )}
    </div>
  );
}
