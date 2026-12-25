import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { readPref, writePref } from '../lib/prefs.ts';
import { asObjectType, type CustomObject } from '../model/customObjects.ts';
import {
  OBJECT_TYPES,
  searchTypes,
  suggestTypes,
  THEMES,
  type ObjectType,
} from '../model/objectTypes.ts';
import { objectType } from '../model/objects.ts';
import { CustomObjectForm } from './CustomObjectForm.tsx';
import { Icon } from './Icon.tsx';
import { TypePicture } from './ObjectArt.tsx';

interface Props {
  stampType?: string;
  /** The room being worked on, for suggestions. */
  roomName: string;
  custom: CustomObject[];
  onSaveCustom: (object: CustomObject) => void;
  /** Screen pixels per square, so the dragged picture matches the board. */
  boardScale: () => number;
  onStamp: (type: string) => void;
  /** The middle of the dragged picture, on screen. */
  onDrag: (type: string, x: number, y: number) => void;
  onDrop: (type: string, x: number, y: number) => void;
  onDragEnd: () => void;
}

/** How far above a finger the picture floats, so the finger doesn't cover it. */
const FINGER_LIFT = 58;
const RECENT_LIMIT = 12;

export function Palette(props: Props) {
  const { stampType, custom } = props;
  const [shelf, setShelf] = useState<string>(() => readPref('palette shelf', 'Home'));
  const [search, setSearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => readPref('favorites', []));
  const [recent, setRecent] = useState<string[]>(() => readPref('recent', []));
  const [editing, setEditing] = useState<CustomObject | 'new'>();
  const [drag, setDrag] = useState<{ type: string; x: number; y: number; scale: number }>();
  const start = useRef<{ x: number; y: number; id: number }>(undefined);
  const dragging = useRef(false);
  const justDragged = useRef(false);

  const mine = useMemo(() => custom.filter((o) => !o.hidden).map(asObjectType), [custom]);
  const shown = useMemo((): ObjectType[] => {
    const every = [...OBJECT_TYPES, ...mine];
    const pick = (ids: string[]) => ids.flatMap((id) => every.find((t) => t.id === id) ?? []);
    if (search.trim()) return searchTypes(every, search);
    if (shelf === 'favorites') return pick(favorites);
    if (shelf === 'recent') return pick(recent);
    if (shelf === 'mine') return mine;
    if (shelf === 'all') return every;
    return OBJECT_TYPES.filter((t) => t.themes.some((theme) => theme === shelf));
  }, [mine, search, shelf, favorites, recent]);
  const suggested = useMemo(
    () => (search.trim() ? [] : suggestTypes(props.roomName)),
    [props.roomName, search],
  );

  const used = (type: string) => {
    const next = [type, ...recent.filter((id) => id !== type)].slice(0, RECENT_LIMIT);
    setRecent(next);
    writePref('recent', next);
  };
  const isFavorite = stampType !== undefined && favorites.includes(stampType);
  const toggleFavorite = () => {
    if (!stampType) return;
    const next = isFavorite
      ? favorites.filter((id) => id !== stampType)
      : [...favorites, stampType];
    setFavorites(next);
    writePref('favorites', next);
  };
  const editable = custom.find((o) => o.id === stampType && !o.hidden);

  const position = (event: PointerEvent) => ({
    x: event.clientX,
    y: event.clientY - (event.pointerType === 'mouse' ? 0 : FINGER_LIFT),
  });
  const end = () => {
    start.current = undefined;
    dragging.current = false;
    setDrag(undefined);
    props.onDragEnd();
  };

  const item = ({ id, name }: ObjectType, group: string) => (
    <button
      key={`${group} ${id}`}
      className="palette-item"
      aria-pressed={stampType === id}
      title={`${name}: drag onto the board, or tap and then tap squares`}
      onPointerDown={(event) => {
        if (event.button !== 0 || start.current) return;
        justDragged.current = false;
        start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const from = start.current;
        if (!from || from.id !== event.pointerId) return;
        if (!dragging.current) {
          if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < 8) return;
          dragging.current = true;
        }
        const at = position(event);
        setDrag({ type: id, ...at, scale: props.boardScale() });
        props.onDrag(id, at.x, at.y);
      }}
      onPointerUp={(event) => {
        if (start.current?.id !== event.pointerId) return;
        if (dragging.current) {
          const at = position(event);
          justDragged.current = true;
          used(id);
          props.onDrop(id, at.x, at.y);
        }
        end();
      }}
      // The browser takes over when the player scrolls the tray.
      onPointerCancel={(event) => {
        if (start.current?.id === event.pointerId) end();
      }}
      onClick={() => {
        if (!justDragged.current) {
          used(id);
          props.onStamp(id);
        }
        justDragged.current = false;
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <TypePicture type={id} className="h-12 w-16 max-w-full" />
      <span className="palette-label">{name}</span>
    </button>
  );

  const size = drag && objectType(drag.type);
  return (
    <>
      <div className="palette-bar">
        <select
          className="field"
          aria-label="Theme"
          value={shelf}
          onChange={(event) => {
            setShelf(event.target.value);
            setSearch('');
            writePref('palette shelf', event.target.value);
          }}
        >
          <option value="all">Everything</option>
          <option value="favorites">Favorites</option>
          <option value="recent">Recent</option>
          <option value="mine">My objects</option>
          <optgroup label="Themes">
            {THEMES.map((theme) => (
              <option key={theme}>{theme}</option>
            ))}
          </optgroup>
        </select>
        <input
          type="search"
          className="field"
          placeholder="Find"
          aria-label="Find an object"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button
          className="button"
          aria-pressed={isFavorite}
          aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          title={stampType ? 'Favorite' : 'Tap an object first, then add it to favorites'}
          disabled={!stampType}
          onClick={toggleFavorite}
        >
          <Icon name={isFavorite ? 'starred' : 'star'} />
        </button>
        <button
          className="button"
          aria-label={editable ? 'Change this object' : 'Make your own object'}
          title={editable ? 'Change this object' : 'Make your own object'}
          onClick={() => setEditing(editable ?? 'new')}
        >
          <Icon name={editable ? 'edit' : 'plus'} />
        </button>
      </div>
      <div className="palette" role="group" aria-label="Objects">
        {suggested.length > 0 && (
          <>
            <p className="palette-heading">For {props.roomName}</p>
            {suggested.map((t) => item(t, 'suggested'))}
            <p className="palette-heading">{shown.length > 0 && 'More'}</p>
          </>
        )}
        {shown.map((t) => item(t, 'shown'))}
        {shown.length === 0 && (
          <p className="palette-empty">
            {search.trim()
              ? 'Nothing found. Use + to make your own.'
              : shelf === 'favorites'
                ? 'Tap an object, then the star.'
                : shelf === 'mine'
                  ? 'Use + to make your own object.'
                  : 'Nothing here yet.'}
          </p>
        )}
      </div>
      {drag && size && (
        <div
          className="drag-picture"
          style={{
            width: size.width * drag.scale,
            height: size.height * drag.scale,
            left: drag.x,
            top: drag.y,
          }}
        >
          <TypePicture type={drag.type} className="h-full w-full" />
        </div>
      )}
      {editing && (
        <CustomObjectForm
          object={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSave={(object) => {
            props.onSaveCustom(object);
            setEditing(undefined);
            setSearch('');
            setShelf('mine');
          }}
          onRemove={
            editing === 'new'
              ? undefined
              : () => {
                  props.onSaveCustom({ ...editing, hidden: true });
                  // It was the one being stamped. Choosing it again puts it down.
                  if (stampType === editing.id) props.onStamp(editing.id);
                  setEditing(undefined);
                }
          }
        />
      )}
    </>
  );
}
