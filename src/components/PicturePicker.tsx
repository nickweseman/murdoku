import { useEffect, useRef, useState } from 'react';
import { cropPicture, loadPicture } from '../lib/pictures.ts';

const FRAME = 220;

/** Chooses a picture and cuts it to a frame: drag to move it, slide to zoom. */
export function PicturePicker(props: {
  value?: string;
  /** Width divided by height of the frame. */
  shape: number;
  onChange: (picture: string | undefined) => void;
}) {
  const { shape } = props;
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 });
  const [failed, setFailed] = useState(false);
  const last = useRef<{ x: number; y: number }>(undefined);
  const width = shape >= 1 ? FRAME : FRAME * shape;
  const height = shape >= 1 ? FRAME / shape : FRAME;
  const onChange = useRef(props.onChange);
  useEffect(() => {
    onChange.current = props.onChange;
  });

  // Pixels on screen for each pixel of the picture. At zoom 1 the picture just fills the frame.
  const scale = image
    ? Math.max(width / image.naturalWidth, height / image.naturalHeight) * zoom
    : 1;
  const crop = image && {
    width: width / scale,
    height: height / scale,
    x: (image.naturalWidth - width / scale) * center.x,
    y: (image.naturalHeight - height / scale) * center.y,
  };
  const { x, y } = crop ?? { x: 0, y: 0 };

  useEffect(() => {
    if (!image) return;
    const timer = setTimeout(
      () =>
        onChange.current(
          cropPicture(image, { x, y, width: width / scale, height: height / scale }),
        ),
      120,
    );
    return () => clearTimeout(timer);
  }, [image, x, y, width, height, scale]);

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex gap-2">
        <button type="button" className="button px-3" onClick={() => input.current!.click()}>
          {props.value ? 'Change picture' : 'Choose picture'}
        </button>
        {props.value && (
          <button
            type="button"
            className="button px-3"
            onClick={() => {
              setImage(undefined);
              props.onChange(undefined);
            }}
          >
            Remove
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          loadPicture(file).then(
            (loaded) => {
              setFailed(false);
              setZoom(1);
              setCenter({ x: 0.5, y: 0.5 });
              setImage(loaded);
            },
            () => setFailed(true),
          );
        }}
      />
      {failed && (
        <p className="text-(--problem)">That file isn’t a picture this browser can open.</p>
      )}
      {image ? (
        <>
          <div
            className="relative touch-none overflow-hidden rounded-lg border border-(--border)"
            style={{ width, height, cursor: 'move' }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              last.current = { x: event.clientX, y: event.clientY };
            }}
            onPointerMove={(event) => {
              const from = last.current;
              if (!from) return;
              last.current = { x: event.clientX, y: event.clientY };
              const spareX = image.naturalWidth * scale - width;
              const spareY = image.naturalHeight * scale - height;
              const move = (value: number, by: number, spare: number) =>
                spare < 1 ? value : Math.max(0, Math.min(1, value - by / spare));
              setCenter((now) => ({
                x: move(now.x, event.clientX - from.x, spareX),
                y: move(now.y, event.clientY - from.y, spareY),
              }));
            }}
            onPointerUp={() => (last.current = undefined)}
            onPointerCancel={() => (last.current = undefined)}
          >
            <img
              src={image.src}
              alt=""
              draggable={false}
              className="absolute max-w-none"
              style={{
                width: image.naturalWidth * scale,
                left: -x * scale,
                top: -y * scale,
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            Zoom
            <input
              type="range"
              min="1"
              max="6"
              step="0.05"
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </label>
        </>
      ) : (
        props.value && <img src={props.value} alt="" className="max-h-32 rounded-lg" />
      )}
    </div>
  );
}
