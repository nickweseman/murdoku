import { useRef, useState, type PointerEvent } from 'react';
import { OBJECT_TYPES, objectType } from '../model/objects.ts';
import { TypePicture } from './ObjectArt.tsx';

interface Props {
  stampType?: string;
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

export function Palette(props: Props) {
  const [drag, setDrag] = useState<{ type: string; x: number; y: number; scale: number }>();
  const start = useRef<{ x: number; y: number; id: number }>(undefined);
  const dragging = useRef(false);
  const justDragged = useRef(false);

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

  const size = drag && objectType(drag.type);
  return (
    <>
      <div className="palette" role="group" aria-label="Objects">
        {OBJECT_TYPES.map(({ id, name }) => (
          <button
            key={id}
            className="palette-item"
            aria-pressed={props.stampType === id}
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
                props.onDrop(id, at.x, at.y);
              }
              end();
            }}
            // The browser takes over when the player scrolls the tray.
            onPointerCancel={end}
            onClick={() => {
              if (!justDragged.current) props.onStamp(id);
              justDragged.current = false;
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <TypePicture type={id} className="h-11 w-14" />
            <span>{name}</span>
          </button>
        ))}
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
    </>
  );
}
