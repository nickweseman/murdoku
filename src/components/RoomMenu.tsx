import { FONTS } from '../model/fonts.ts';
import type { Grid, Room } from '../model/puzzle.ts';
import { areasOfRoom, changeRoom, paintFloor, ROOM_TINTS, separateAreas } from '../model/rooms.ts';
import { FloorPicker } from './FloorPicker.tsx';
import { Sheet } from './Sheet.tsx';
import { TextField } from './TextField.tsx';

const LABEL_SIZES: [number, string][] = [
  [0.6, 'Tiny'],
  [0.8, 'Small'],
  [1, 'Usual'],
  [1.25, 'Large'],
  [1.6, 'Larger'],
  [2, 'Huge'],
];

/** Everything about one room besides its name: color, floor, type and joined areas. */
export function RoomMenu(props: {
  grid: Grid;
  roomId: string;
  onEdit: (change: (grid: Grid) => Grid) => void;
  onJoin: () => void;
  onSelect: () => void;
  onClose: () => void;
}) {
  const { grid, roomId, onEdit } = props;
  const room = grid.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const types = [...new Set(grid.rooms.flatMap((r) => r.type ?? []))];
  const floors = new Set(room.squares.map((square) => grid.floors[square] ?? ''));
  const areas = areasOfRoom(grid, roomId).length;
  const setLook = (look: Room['labelLook']) =>
    onEdit((g) => changeRoom(g, roomId, { labelLook: { ...room.labelLook, ...look } }));

  return (
    <Sheet title={room.name || 'Room'} onClose={props.onClose}>
      <TextField
        label="Name"
        value={room.name}
        max={80}
        onSave={(name) => onEdit((g) => changeRoom(g, roomId, { name }))}
      />
      <TextField
        label="Kind of room, such as Habitat"
        value={room.type ?? ''}
        max={80}
        list="room-types"
        onSave={(type) => onEdit((g) => changeRoom(g, roomId, { type }))}
      />
      <datalist id="room-types">
        {types.map((type) => (
          <option key={type} value={type} />
        ))}
      </datalist>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm text-(--text-muted)">Letters of the name</span>
          <select
            className="field"
            value={room.labelLook?.font ?? ''}
            onChange={(event) => setLook({ font: event.target.value || undefined })}
          >
            <option value="">As in Settings</option>
            {FONTS.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-(--text-muted)">Size of the name</span>
          <select
            className="field"
            value={room.labelLook?.size ?? 1}
            onChange={(event) => {
              const size = Number(event.target.value);
              setLook({ size: size === 1 ? undefined : size });
            }}
          >
            {LABEL_SIZES.map(([size, name]) => (
              <option key={size} value={size}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Color</legend>
        <div className="grid grid-cols-6 gap-2">
          {ROOM_TINTS.map((tint, i) => (
            <button
              key={tint}
              className="swatch"
              style={{ background: tint }}
              aria-label={`Color ${i + 1}`}
              aria-pressed={room.tint === tint}
              onClick={() => onEdit((g) => changeRoom(g, roomId, { tint }))}
            />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm text-(--text-muted)">Floor</legend>
        <FloorPicker
          className="grid grid-cols-4 gap-2"
          value={floors.size === 1 ? [...floors][0] : undefined}
          onChange={(floor) => onEdit((g) => paintFloor(g, room.squares, floor || undefined))}
        />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className="button px-3" onClick={props.onSelect}>
          Select with contents
        </button>
        <button className="button px-3" onClick={props.onJoin}>
          Join another area
        </button>
        {areas > 1 && (
          <button
            className="button px-3"
            onClick={() => onEdit((g) => separateAreas(g, roomId, () => crypto.randomUUID()))}
          >
            Separate its {areas} areas
          </button>
        )}
      </div>
    </Sheet>
  );
}
