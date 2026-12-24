import { useEffect, useRef, useState } from 'react';
import { findPage } from '../lib/pages.ts';
import { cropPicture, loadPicture, releasePicture } from '../lib/pictures.ts';
import { usePages } from './PagePanel.tsx';

const FRAME = 220;
/** A portrait is a small part of a page, so a page can be enlarged further. */
const MOST_ZOOM = { file: 6, page: 24 };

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
  const [source, setSource] = useState<keyof typeof MOST_ZOOM>('file');
  const pages = usePages();
  /** While it is dragged or zoomed. */
  const [isMoving, setMoving] = useState(false);
  const last = useRef<{ x: number; y: number }>(undefined);
  const width = shape >= 1 ? FRAME : FRAME * shape;
  const height = shape >= 1 ? FRAME / shape : FRAME;
  const onChange = useRef(props.onChange);
  useEffect(() => {
    onChange.current = props.onChange;
  });

  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => void (isOpen.current = false);
  }, []);
  // The frame shows it by its address, so that is given back only when another one comes.
  useEffect(() => image && (() => releasePicture(image)), [image]);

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
    const cut = () =>
      onChange.current(cropPicture(image, { x, y, width: width / scale, height: height / scale }));
    // At once when it was let go, because Save can be tapped right after.
    if (!isMoving) return cut();
    const timer = setTimeout(cut, 120);
    return () => clearTimeout(timer);
  }, [image, x, y, width, height, scale, isMoving]);

  const show = (picture: Promise<HTMLImageElement>, from: typeof source) =>
    picture.then(
      (loaded) => {
        if (!isOpen.current) return releasePicture(loaded);
        setFailed(false);
        setSource(from);
        setZoom(1);
        setCenter({ x: 0.5, y: 0.5 });
        setImage(loaded);
      },
      () => setFailed(true),
    );

  /** Keeps what is in the middle of the frame there. */
  const zoomTo = (next: number) => {
    setZoom(next);
    if (!image || !crop) return;
    const keep = (from: number, length: number, whole: number) => {
      const shorter = (length * zoom) / next;
      const spare = whole - shorter;
      if (spare < 1) return 0.5;
      return Math.max(0, Math.min(1, (from + length / 2 - shorter / 2) / spare));
    };
    setCenter({
      x: keep(crop.x, crop.width, image.naturalWidth),
      y: keep(crop.y, crop.height, image.naturalHeight),
    });
  };

  const letGo = () => {
    last.current = undefined;
    setMoving(false);
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button px-3" onClick={() => input.current!.click()}>
          {props.value ? 'Change picture' : 'Choose picture'}
        </button>
        {pages.map((id, i) => (
          <button
            key={id}
            type="button"
            className="button px-3"
            onClick={() =>
              void show(
                findPage(id).then((page) => loadPicture(page ?? '')),
                'page',
              )
            }
          >
            From page {pages.length > 1 ? i + 1 : 'photo'}
          </button>
        ))}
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
          void show(loadPicture(file), 'file');
        }}
      />
      {failed && <p className="text-(--problem)">That picture couldn’t be opened.</p>}
      {image ? (
        <>
          <div
            className="relative touch-none overflow-hidden rounded-lg border border-(--border)"
            style={{ width, height, cursor: 'move' }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              last.current = { x: event.clientX, y: event.clientY };
              setMoving(true);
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
            onPointerUp={letGo}
            onPointerCancel={letGo}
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
              min="0"
              max="1"
              step="0.005"
              // Equal steps on the slider enlarge equally.
              value={Math.log(zoom) / Math.log(MOST_ZOOM[source])}
              onChange={(event) => zoomTo(MOST_ZOOM[source] ** Number(event.target.value))}
              onPointerDown={() => setMoving(true)}
              onPointerUp={letGo}
              onPointerCancel={letGo}
            />
          </label>
        </>
      ) : (
        props.value && <img src={props.value} alt="" className="max-h-32 rounded-lg" />
      )}
    </div>
  );
}
