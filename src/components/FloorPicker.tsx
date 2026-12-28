import { FLOORS, floorId, readFloor, SIZES, TONES, TURNS } from '../model/floors.ts';
import { FloorSwatch } from './BoardArt.tsx';

/** Chooses a floor, and how it differs from the usual one, so two gardens can be told apart. */
export function FloorPicker(props: {
  /** Missing when the squares don't all have the same floor. Empty for the plain one. */
  value: string | undefined;
  className: string;
  onChange: (floor: string) => void;
}) {
  const { value, onChange } = props;
  const look = value ? readFloor(value) : undefined;
  const choices = <Key extends 'tone' | 'size' | 'turn'>(
    key: Key,
    label: string,
    options: readonly { id: string; name: string }[],
  ) =>
    look && (
      <div className="chips" role="group" aria-label={label}>
        <span className="text-sm text-(--text-muted)">{label}</span>
        {options.map(({ id, name }) => (
          <button
            key={id}
            className="chip"
            aria-pressed={look[key] === id}
            onClick={() => onChange(floorId({ ...look, [key]: id }))}
          >
            {name}
          </button>
        ))}
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className={props.className} role="group" aria-label="Floor">
        {[{ id: '', name: 'Plain' }, ...FLOORS].map(({ id, name }) => {
          const chosen = value !== undefined && (look?.base ?? '') === id;
          return (
            <button
              key={id}
              className="floor-button"
              aria-pressed={chosen}
              onClick={() => onChange(chosen ? value : id)}
            >
              <FloorSwatch id={chosen ? value : id} />
              {name}
            </button>
          );
        })}
      </div>
      {choices('tone', 'Shade', TONES)}
      {choices('size', 'Pattern', SIZES)}
      {choices('turn', 'Turned', TURNS)}
    </div>
  );
}
