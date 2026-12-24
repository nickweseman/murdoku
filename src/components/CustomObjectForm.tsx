import { useState } from 'react';
import type { CustomObject } from '../model/customObjects.ts';
import { PicturePicker } from './PicturePicker.tsx';
import { Sheet } from './Sheet.tsx';

/** Makes or changes one of the player's own objects. */
export function CustomObjectForm(props: {
  object?: CustomObject;
  onSave: (object: CustomObject) => void;
  /** Takes it out of the palette. Boards that use it keep it. */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const { object } = props;
  const [name, setName] = useState(object?.name ?? '');
  const [emoji, setEmoji] = useState(object?.emoji ?? '');
  const [picture, setPicture] = useState(object?.picture);
  const [width, setWidth] = useState(object?.width ?? 1);
  const [height, setHeight] = useState(object?.height ?? 1);
  // Nobody can guess this for a new object, so it has to be answered once.
  const [occupied, setOccupied] = useState(object?.canBeOccupied);
  const ready = name.trim() !== '' && (emoji.trim() !== '' || picture) && occupied !== undefined;

  const size = (label: string, value: number, set: (n: number) => void) => (
    <label className="flex items-center gap-2">
      {label}
      <select className="field" value={value} onChange={(e) => set(Number(e.target.value))}>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );

  return (
    <Sheet title={object ? 'Change object' : 'Your own object'} onClose={props.onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          props.onSave({
            id: object?.id ?? crypto.randomUUID(),
            name: name.trim(),
            ...(emoji.trim() && !picture ? { emoji: emoji.trim() } : {}),
            ...(picture ? { picture } : {}),
            width,
            height,
            canBeOccupied: occupied,
            hidden: false,
            createdAt: object?.createdAt ?? new Date().toISOString(),
          });
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm text-(--text-muted)">Name</span>
          <input
            className="field"
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!picture && (
          <label className="flex items-center gap-2">
            <span>Emoji</span>
            <input
              className="field w-20 text-center"
              value={emoji}
              maxLength={16}
              autoComplete="off"
              onChange={(event) => setEmoji(event.target.value)}
            />
            <span className="text-(--text-muted)">or a picture:</span>
          </label>
        )}
        <PicturePicker value={picture} shape={width / height} onChange={setPicture} />
        <div className="flex gap-4">
          {size('Wide', width, setWidth)}
          {size('Tall', height, setHeight)}
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm text-(--text-muted)">Can a person be on it?</legend>
          {[true, false].map((value) => (
            <label key={`${value}`} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="occupied"
                className="h-5 w-5"
                checked={occupied === value}
                onChange={() => setOccupied(value)}
              />
              {value ? 'Yes, it can be occupied' : 'No, it blocks its squares'}
            </label>
          ))}
        </fieldset>
        <div className="flex justify-end gap-2">
          {props.onRemove && (
            <button type="button" className="button mr-auto px-3" onClick={props.onRemove}>
              Remove from palette
            </button>
          )}
          <button className="button primary px-4" disabled={!ready}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
