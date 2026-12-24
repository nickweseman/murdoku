import { FLOORS } from '../model/floors.ts';
import type { Grid } from '../model/puzzle.ts';
import { areasOfRoom, changeRoom, paintFloor, ROOM_TINTS, separateAreas } from '../model/rooms.ts';
import { FloorSwatch } from './BoardArt.tsx';
import { Sheet } from './Sheet.tsx';
import { TextField } from './TextField.tsx';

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
        <div className="grid grid-cols-4 gap-2">
          {[{ id: '', name: 'Plain' }, ...FLOORS].map(({ id, name }) => (
            <button
              key={id}
              className="floor-button"
              aria-pressed={floors.size === 1 && floors.has(id)}
              onClick={() => onEdit((g) => paintFloor(g, room.squares, id || undefined))}
            >
              <FloorSwatch id={id} />
              {name}
            </button>
          ))}
        </div>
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
