import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { Spot } from '../model/straighten.ts';
import { useViewport, ZoomButtons, type Pinch, type View } from './useViewport.tsx';

/** The longest side of a page, in the units that pan and zoom work with. */
const LONGEST = 10;
const LENS = 140;

/** A page photo that can be moved and zoomed, with corners to drag when there are any. */
export function PageView(props: {
  page: string;
  corners?: Spot[];
  onCorners?: (corners: Spot[]) => void;
  /** Drawn over the photo. Places are parts of the photo's size, times what is passed in. */
  children?: (size: { width: number; height: number }, scale: number) => ReactNode;
}) {
  const { page } = props;
  const [shape, setShape] = useState<{ page: string; width: number; height: number }>();
  useEffect(() => {
    let stale = false;
    const image = new Image();
    image.onload = () => {
      const unit = LONGEST / Math.max(image.naturalWidth, image.naturalHeight);
      if (!stale) {
        setShape({ page, width: image.naturalWidth * unit, height: image.naturalHeight * unit });
      }
    };
    image.src = page;
    return () => {
      stale = true;
    };
  }, [page]);
  return shape ? <Sized {...props} key={shape.page} page={shape.page} shape={shape} /> : null;
}

type Gesture =
  | { kind: 'corner'; index: number; dx: number; dy: number }
  | { kind: 'pan'; view: View; from: Spot }
  | { kind: 'pinch'; start: Pinch }
  | { kind: 'done' };

function Sized(
  props: Parameters<typeof PageView>[0] & { shape: { width: number; height: number } },
) {
  const { corners, onCorners, shape } = props;
  const { width, height } = shape;
  const viewport = useViewport({ rows: height, columns: width }, 16);
  const { frame, size, view, toFrame, toBoard, pointers } = viewport;
  const gesture = useRef<Gesture>(undefined);
  const [held, setHeld] = useState<number>();
  const pictureId = useId();

  const move = (index: number, x: number, y: number) =>
    onCorners?.(
      corners!.map((corner, i) =>
        i === index
          ? { x: Math.min(1, Math.max(0, x / width)), y: Math.min(1, Math.max(0, y / height)) }
          : corner,
      ),
    );

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const from = toFrame(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, from);
    if (pointers.current.size === 2) {
      setHeld(undefined);
      gesture.current = { kind: 'pinch', start: viewport.startPinch() };
      return;
    }
    if (pointers.current.size > 2) return;
    const at = toBoard(event.clientX, event.clientY);
    const [nearest] = (corners ?? [])
      .map((corner, index) => ({
        index,
        dx: corner.x * width - at.x,
        dy: corner.y * height - at.y,
      }))
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
    if (nearest && Math.hypot(nearest.dx, nearest.dy) * view.scale < 48) {
      // The corner keeps its distance from the finger, so the finger never covers it.
      gesture.current = { kind: 'corner', ...nearest };
      setHeld(nearest.index);
    } else gesture.current = { kind: 'pan', view, from };
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const here = toFrame(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, here);
    const current = gesture.current;
    if (current?.kind === 'pinch') viewport.movePinch(current.start);
    if (current?.kind === 'pan') {
      viewport.panFrom(current.view, here.x - current.from.x, here.y - current.from.y);
    }
    if (current?.kind === 'corner') {
      const at = toBoard(event.clientX, event.clientY);
      move(current.index, at.x + current.dx, at.y + current.dy);
    }
  };

  const onPointerEnd = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    setHeld(undefined);
    gesture.current = pointers.current.size > 0 ? { kind: 'done' } : undefined;
  };

  const lens = held === undefined ? undefined : corners?.[held];
  const zoom = Math.max(view.scale * 2.5, 110);
  return (
    <div ref={frame} className="relative h-full w-full overflow-hidden">
      <svg
        className="page-view absolute inset-0 h-full w-full"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <g id={pictureId}>
            <image href={props.page} width={width} height={height} preserveAspectRatio="none" />
            {props.children?.({ width, height }, view.scale)}
          </g>
          {corners?.map((corner, i) => (
            <circle
              key={i}
              className="corner"
              role="button"
              tabIndex={0}
              aria-label={`${['Top left', 'Top right', 'Bottom right', 'Bottom left'][i]} corner. Move it with the arrow keys.`}
              cx={corner.x * width}
              cy={corner.y * height}
              r={11 / view.scale}
              strokeWidth={3 / view.scale}
              onKeyDown={(event) => {
                const step = (event.shiftKey ? 10 : 1) / view.scale;
                const by = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                }[event.key];
                if (!by) return;
                event.preventDefault();
                move(i, corner.x * width + by[0]!, corner.y * height + by[1]!);
              }}
            />
          ))}
        </g>
      </svg>
      {lens && (
        <svg
          className={`magnifier ${view.x + lens.x * width * view.scale < size.width / 2 ? 'right-2' : 'left-2'}`}
          width={LENS}
          height={LENS}
          aria-hidden="true"
        >
          <g
            transform={`translate(${LENS / 2 - lens.x * width * zoom} ${LENS / 2 - lens.y * height * zoom}) scale(${zoom})`}
          >
            <use href={`#${pictureId}`} />
          </g>
          <path
            d={`M${LENS / 2 - 10} ${LENS / 2}h20M${LENS / 2} ${LENS / 2 - 10}v20`}
            stroke="#d2553f"
            strokeWidth="1.5"
          />
        </svg>
      )}
      <ZoomButtons viewport={viewport} />
    </div>
  );
}
