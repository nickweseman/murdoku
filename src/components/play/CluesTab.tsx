import { useMemo, useState, type CSSProperties } from 'react';
import type { Attempt } from '../../model/attempt.ts';
import { roomTitle, whichGrid } from '../../model/grids.ts';
import { checkClues, checkVerdict, type Sentence } from '../../model/clueCheck.ts';
import { checkBasics } from '../../model/play.ts';
import type { Person } from '../../model/puzzle.ts';
import { annotate } from '../../model/session.ts';
import { useHold } from '../../lib/useHold.ts';
import { useSettings } from '../../lib/settings.ts';
import { ClueText } from './ClueText.tsx';
import { Icon } from '../Icon.tsx';
import { Initial, Portrait } from '../Portrait.tsx';
import { roomsOf, type PlayContext } from './context.ts';

export function CluesTab({ context }: { context: PlayContext }) {
  const { puzzle, attempt } = context;
  const { peopleAs, largerClues, checkTells } = useSettings();
  const pinned = [
    ...puzzle.generalClues.map((text) => ({ kind: 'Clue', text })),
    ...puzzle.specialRules.map((text) => ({ kind: 'Rule', text })),
  ];
  const headings = [...new Set(puzzle.people.map(({ group }) => group ?? ''))].sort(
    // In the printed order, with the people who have none at the end.
    (a, b) => Number(!a) - Number(!b),
  );
  const canFilter = headings.filter(Boolean).length > 1;
  // The heading can be gone after the case was changed.
  const { clueGroup, setClueGroup } = context;
  const heading = canFilter && headings.includes(clueGroup ?? '') ? clueGroup : undefined;
  const people = puzzle.people.filter(
    ({ group }) => heading === undefined || (group ?? '') === heading,
  );
  const { notes, status } = attempt;
  const placed = puzzle.people.filter(({ id }) => attempt.board.placements[id]).length;
  const isComplete = status === 'finished';
  // A result belongs to the board it was made from, so any change takes it away.
  const [checked, setChecked] = useState<{ board: unknown; puzzle: unknown }>();
  const showCheck = checked?.board === attempt.board && checked.puzzle === puzzle;
  const notedRooms = roomsOf(puzzle).filter(({ id }) => notes.rooms[id]?.trim());
  return (
    <>
      <div className="case-progress" data-complete={isComplete}>
        <span className="min-w-0 flex-1">
          {isComplete ? '✓ Complete' : `${placed} of ${puzzle.people.length} placed`}
        </span>
        {puzzle.people.length > 0 && (
          <button
            className="button px-3"
            title="Check rows, columns and the clues the app can read"
            onClick={() => setChecked({ board: attempt.board, puzzle })}
          >
            Check
          </button>
        )}
        <button
          className={`button px-3 ${!isComplete && placed === puzzle.people.length && placed > 0 ? 'primary' : ''}`}
          onClick={() => context.setComplete(!isComplete)}
        >
          {isComplete ? 'Open again' : 'Mark complete'}
        </button>
      </div>
      <div role="status">
        {showCheck &&
          (checkTells === 'verdict' ? (
            <Verdict context={context} />
          ) : (
            <CheckResult context={context} />
          ))}
      </div>
      {pinned.length > 0 && (
        <ul className="pinned">
          {pinned.map(({ kind, text }, i) => (
            <li key={i}>
              <b>{kind}:</b>{' '}
              <ClueText
                puzzle={puzzle}
                assets={context.assets}
                text={text}
                onPoint={context.pointAt}
              />
            </li>
          ))}
        </ul>
      )}
      <NoteField
        label="Notes about the case"
        value={notes.general}
        onChange={(general) => changeNotes(context, (now) => ({ ...now, general }))}
      />
      {notedRooms.length > 0 && (
        <ul className="room-notes" aria-label="Notes about rooms">
          {notedRooms.map((room) => (
            <li key={room.id}>
              <button title="Change this note" onClick={() => context.openNote(room.id)}>
                <b>{roomTitle(puzzle, room)}:</b> {notes.rooms[room.id]}
              </button>
            </li>
          ))}
        </ul>
      )}
      {puzzle.people.length === 0 && (
        <p className="text-(--text-muted)">
          No people yet. Tap the title at the top, then People, to add them.
        </p>
      )}
      {canFilter && (
        <div className="chips" role="group" aria-label="Whose clues to show">
          {[undefined, ...headings].map((group) => (
            <button
              key={group ?? 'all'}
              className="chip"
              aria-pressed={heading === group}
              onClick={() => setClueGroup(group)}
            >
              {group === undefined ? 'All' : group || 'No heading'}
            </button>
          ))}
        </div>
      )}
      <div className={`clue-cards as-${peopleAs}`} data-larger={largerClues}>
        {people.map((person) => (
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

const list = new Intl.ListFormat('en', { type: 'conjunction' });
const namesOf = (people: Person[]) =>
  list.format(people.map(({ name, initial }) => name || initial || 'Someone without a name'));

/** Only whether something is wrong. What it is stays for the player to find out. */
function Verdict({ context }: { context: PlayContext }) {
  const { puzzle, attempt } = context;
  const { board } = attempt;
  const verdict = useMemo(() => checkVerdict(puzzle, board), [puzzle, board]);
  const { result, unread } = verdict;
  return (
    <div className="check-result" data-good={result !== 'wrong'}>
      <p>
        <b>
          {result === 'wrong' && 'Something is wrong.'}
          {result === 'open' && 'Nothing is wrong so far.'}
          {result === 'right' && 'Everything is right.'}
        </b>
      </p>
      {unread > 0 && (
        <p>
          {unread === 1 ? '1 clue' : `${unread} clues`} couldn’t be checked, so look over the clues
          yourself too.
        </p>
      )}
    </div>
  );
}

function CheckResult({ context }: { context: PlayContext }) {
  const { puzzle, attempt } = context;
  const { board } = attempt;
  const { missing, shared } = useMemo(() => checkBasics(puzzle, board), [puzzle, board]);
  const clues = useMemo(() => checkClues(puzzle, board), [puzzle, board]);
  const { broken, fits, waiting, unread } = clues;
  const isGood = !missing.length && !shared.length && !broken.length;
  const clueList = (sentences: Sentence[]) =>
    sentences.map(({ person, text }, i) => (
      <li key={i}>
        {person && <b>{namesOf([person])}: </b>}
        <ClueText puzzle={puzzle} assets={context.assets} text={text} onPoint={context.pointAt} />
      </li>
    ));
  return (
    <div className="check-result" data-good={isGood}>
      {isGood ? (
        <p>
          <b>{unread.length || waiting.length ? 'Nothing is wrong so far.' : 'Everything fits.'}</b>{' '}
          Everybody is placed, and nobody shares a row or column.
        </p>
      ) : (
        <ul>
          {missing.length > 0 && (
            <li>
              <b>Not placed:</b> {namesOf(missing)}
            </li>
          )}
          {shared.map(({ line, number, gridId, people }) => {
            const where = gridId && whichGrid(puzzle, gridId);
            return (
              <li key={`${line} ${number} ${gridId}`}>
                <b>
                  Same {line} ({number}
                  {where && `, ${where}`}):
                </b>{' '}
                {namesOf(people)}
              </li>
            );
          })}
        </ul>
      )}
      {shared.length > 0 && <p>Sharing is fine if this case’s own rules allow it.</p>}
      {broken.length > 0 && (
        <>
          <p>
            <b>{broken.length === 1 ? 'This clue doesn’t fit:' : 'These clues don’t fit:'}</b>
          </p>
          <ul className="broken-clues">{clueList(broken)}</ul>
        </>
      )}
      <p>
        {fits} {fits === 1 ? 'clue fits' : 'clues fit'}
        {waiting.length > 0 && `, ${waiting.length} can’t be judged until more people are placed`}.
      </p>
      {unread.length > 0 && (
        <details>
          <summary>
            {unread.length === 1 ? '1 clue' : `${unread.length} clues`} not checked: look at{' '}
            {unread.length === 1 ? 'it' : 'these'} yourself
          </summary>
          <ul>{clueList(unread)}</ul>
        </details>
      )}
    </div>
  );
}

const changeNotes = (context: PlayContext, update: (now: Attempt['notes']) => Attempt['notes']) =>
  context.change((a) => annotate(a, { notes: update(a.notes) }));

/** A note that is written where it is read. */
const NoteField = (props: { label: string; value: string; onChange: (text: string) => void }) => (
  <textarea
    className="note-field"
    aria-label={props.label}
    placeholder={`${props.label}…`}
    rows={1}
    maxLength={10000}
    value={props.value}
    onChange={(event) => props.onChange(event.target.value)}
  />
);

function ClueCard({ person, context }: { person: Person; context: PlayContext }) {
  const { attempt, change } = context;
  const { id } = person;
  const place = attempt.board.placements[id];
  const where = place && whichGrid(context.puzzle, place.gridId);
  const { peopleAs, largerClues, holdToStrike } = useSettings();
  const strikeHold = useHold(holdToStrike ? () => context.toggleStruck(id) : undefined);
  const clueHold = useHold(largerClues ? () => context.enlarge(id) : undefined, true);
  const selected = context.ownerId === id;
  const picked =
    context.pointedPeople.includes(id) ||
    context.litTargets.some((t) => t.kind === 'person' && t.personId === id);
  const marks = attempt.clueMarks[id] ?? { used: false, highlighted: false };
  const struck = attempt.struckPeople.includes(id);
  const asCard = peopleAs === 'cards';
  const note = attempt.notes.people[id] ?? '';
  const setMarks = (fields: Partial<typeof marks>) =>
    change((a) => annotate(a, { clueMarks: { ...a.clueMarks, [id]: { ...marks, ...fields } } }));
  return (
    <div
      className="clue-card"
      style={{ '--person': person.color } as CSSProperties}
      data-selected={selected}
      data-picked={picked}
      data-struck={struck}
      data-placed={place !== undefined}
      data-highlighted={marks.highlighted}
    >
      <button
        className="clue-main"
        aria-pressed={selected}
        onClick={(event) => context.tapOwner(id, event.shiftKey)}
      >
        <span className="clue-person" {...strikeHold}>
          {asCard ? (
            <span className="clue-photo">
              <span className="photo-frame">
                <Portrait person={person} />
                <Initial person={person} />
              </span>
            </span>
          ) : (
            <Initial person={person} />
          )}
          <span className="nameplate">
            <span className="clue-name">{person.name}</span>
            <span className="clue-facts">
              {[
                person.isVictim && 'Victim',
                person.gender && (person.gender === 'man' ? '♂ Man' : '♀ Woman'),
                person.group,
                ...person.traits,
                place && 'Placed',
                where,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </span>
        {person.clue && (
          <span className="clue-body" {...clueHold}>
            <ClueText
              puzzle={context.puzzle}
              assets={context.assets}
              text={person.clue}
              className={`clue-text ${marks.used ? 'used' : ''}`}
              onPoint={context.pointAt}
            />
          </span>
        )}
      </button>
      {(selected || note.trim()) && (
        <NoteField
          label={`Notes about ${person.name || 'them'}`}
          value={note}
          onChange={(text) =>
            changeNotes(context, (now) => ({ ...now, people: { ...now.people, [id]: text } }))
          }
        />
      )}
      {selected && !context.picking && (
        <div className="clue-actions">
          <button
            className="clue-action"
            aria-pressed={marks.used}
            onClick={() => setMarks({ used: !marks.used })}
          >
            Used
          </button>
          <button
            className="clue-action"
            aria-pressed={marks.highlighted}
            aria-label="Highlight this clue"
            title="Highlight this clue"
            onClick={() => setMarks({ highlighted: !marks.highlighted })}
          >
            <Icon name={marks.highlighted ? 'starred' : 'star'} size={15} />
          </button>
          <button
            className="clue-action"
            aria-pressed={struck}
            onClick={() => context.toggleStruck(id)}
          >
            Strike
          </button>
          <button className="clue-action" onClick={() => context.openNote(id)}>
            Note
          </button>
        </div>
      )}
    </div>
  );
}
