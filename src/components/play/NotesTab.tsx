import { useEffect, useRef } from 'react';
import type { Attempt } from '../../model/attempt.ts';
import { mentions, ruleSentence } from '../../model/rules.ts';
import { annotate } from '../../model/session.ts';
import { byInitial, roomsOf, type PlayContext } from './context.ts';

/** One note for the case, then one for each person and room. They save as the player types. */
export function NotesTab({ context, focus }: { context: PlayContext; focus?: string }) {
  const { puzzle, attempt, change } = context;
  const { notes } = attempt;
  const set = (update: (now: Attempt['notes']) => Attempt['notes']) =>
    change((a) => annotate(a, { notes: update(a.notes) }));
  const rulesFor = (kind: 'person' | 'room', id: string) =>
    attempt.board.rules
      .filter((rule) => mentions(rule, kind, id))
      .map((rule) => ruleSentence(puzzle, rule));
  const rooms = [...roomsOf(puzzle)].sort((a, b) =>
    (a.name || '~').localeCompare(b.name || '~', undefined, { numeric: true }),
  );
  return (
    <>
      <Note
        name="The whole case"
        value={notes.general}
        onChange={(general) => set((now) => ({ ...now, general }))}
      />
      {byInitial(puzzle).map(({ id, name, initial }) => (
        <Note
          key={id}
          name={name || 'No name'}
          short={initial}
          value={notes.people[id] ?? ''}
          rules={rulesFor('person', id)}
          focus={focus === id}
          onChange={(text) => set((now) => ({ ...now, people: { ...now.people, [id]: text } }))}
        />
      ))}
      {rooms.map(({ id, name }) => (
        <Note
          key={id}
          name={name || 'Unnamed room'}
          value={notes.rooms[id] ?? ''}
          rules={rulesFor('room', id)}
          focus={focus === id}
          onChange={(text) => set((now) => ({ ...now, rooms: { ...now.rooms, [id]: text } }))}
        />
      ))}
    </>
  );
}

function Note(props: {
  name: string;
  short?: string;
  value: string;
  rules?: string[];
  focus?: boolean;
  onChange: (text: string) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!props.focus) return;
    box.current!.scrollIntoView({ block: 'center' });
    box.current!.focus({ preventScroll: true });
  }, [props.focus]);
  return (
    <label className="note">
      <span className="font-bold">
        {props.short && `${props.short}: `}
        {props.name}
      </span>
      {props.rules?.map((rule, i) => (
        <span key={i} className="text-sm text-(--text-muted)">
          {rule}
        </span>
      ))}
      <textarea
        ref={box}
        className="field py-2"
        rows={Math.min(8, Math.max(1, props.value.split('\n').length))}
        maxLength={10000}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}
