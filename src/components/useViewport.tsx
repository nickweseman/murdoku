import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GridSize } from '../model/geometry.ts';
import type { Point } from '../model/strokes.ts';
import { Icon } from './Icon.tsx';

/** Where the board sits in its frame: pixels from the corner, and pixels per square. */
export interface View {
  x: number;
  y: number;
  scale: number;
}

export interface Pinch {
  view: View;
  middle: Point;
  distance: number;
}

const MAX_SCALE = 180;
const MIN_SCALE = 12;
const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** Pan and zoom, shared by the builder and play boards. */
export function useViewport({ rows, columns }: GridSize, margin: number) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 40 });
  /** False once the player has zoomed or panned, so resizing doesn't undo it. */
  const fitted = useRef(true);
  const pointers = useRef(new Map<number, Point>());

  const fit = useCallback(() => {
    fitted.current = true;
    const { width, height } = frame.current!.getBoundingClientRect();
    // On phones, leave room at the bottom for the status pill and zoom buttons so they don't cover the board.
    const bottom = width < 720 ? 52 : 0;
    const usableHeight = Math.max(80, height - bottom);
    const scale = Math.max(
      MIN_SCALE,
      Math.min(110, (width - 2 * margin) / columns, (usableHeight - 2 * margin) / rows),
    );
    setSize({ width, height });
    setView({ scale, x: (width - columns * scale) / 2, y: (usableHeight - rows * scale) / 2 });
  }, [rows, columns, margin]);

  const pendingReveal = useRef<Point>(undefined);
  const applyReveal = useCallback((x: number, y: number, width: number, height: number) => {
    setView((v) => {
      const at = { x: v.x + x * v.scale, y: v.y + y * v.scale };
      const inside = at.x > 40 && at.y > 40 && at.x < width - 40 && at.y < height - 40;
      if (inside || fitted.current) return v;
      return { ...v, x: width / 2 - x * v.scale, y: height / 2 - y * v.scale };
    });
  }, []);

  useLayoutEffect(() => {
    fit();
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (fitted.current) {
        pendingReveal.current = undefined;
        fit();
      } else {
        setSize({ width, height });
        if (width > 0 && height > 0 && pendingReveal.current) {
          const target = pendingReveal.current;
          pendingReveal.current = undefined;
          applyReveal(target.x, target.y, width, height);
        }
      }
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, [fit, applyReveal]);

  const zoomAt = useCallback((at: Point, factor: number) => {
    fitted.current = false;
    setView((v) => {
      const scale = clampScale(v.scale * factor);
      const ratio = scale / v.scale;
      return { scale, x: at.x - (at.x - v.x) * ratio, y: at.y - (at.y - v.y) * ratio };
    });
  }, []);

  // React's own wheel listener can't stop the page from zooming.
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const pixels = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      zoomAt(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        Math.exp(-Math.max(-120, Math.min(120, pixels)) * (event.ctrlKey ? 0.01 : 0.002)),
      );
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  /** Moves the board so that a place on it shows, if it doesn't already. */
  const reveal = useCallback(
    (x: number, y: number) => {
      if (size.width <= 0 || size.height <= 0) {
        pendingReveal.current = { x, y };
        return;
      }
      pendingReveal.current = undefined;
      applyReveal(x, y, size.width, size.height);
    },
    [size, applyReveal],
  );

  const toFrame = (clientX: number, clientY: number): Point => {
    const box = frame.current!.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const toBoard = (clientX: number, clientY: number): Point => {
    const { x, y } = toFrame(clientX, clientY);
    return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
  };

  const pinchPoints = () => {
    const [a, b] = [...pointers.current.values()] as [Point, Point];
    return {
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };
  const startPinch = (): Pinch => {
    fitted.current = false;
    return { view, ...pinchPoints() };
  };
  const movePinch = (start: Pinch) => {
    if (pointers.current.size !== 2) return;
    const { middle, distance } = pinchPoints();
    const scale = clampScale((start.view.scale * distance) / start.distance);
    const ratio = scale / start.view.scale;
    setView({
      scale,
      x: middle.x - (start.middle.x - start.view.x) * ratio,
      y: middle.y - (start.middle.y - start.view.y) * ratio,
    });
  };
  const panFrom = (start: View, dx: number, dy: number) => {
    fitted.current = false;
    setView({ ...start, x: start.x + dx, y: start.y + dy });
  };

  return {
    frame,
    size,
    view,
    fit,
    zoomAt,
    reveal,
    toFrame,
    toBoard,
    pointers,
    startPinch,
    movePinch,
    panFrom,
  };
}

export type Viewport = ReturnType<typeof useViewport>;

export function ZoomButtons({ viewport }: { viewport: Viewport }) {
  const { size, zoomAt, fit } = viewport;
  const middle = { x: size.width / 2, y: size.height / 2 };
  return (
    <div className="zoom-buttons no-print absolute right-2 bottom-2 flex gap-1 min-[56rem]:flex-col">
      {(
        [
          ['plus', 'Zoom in', () => zoomAt(middle, 1.3)],
          ['minus', 'Zoom out', () => zoomAt(middle, 1 / 1.3)],
          ['fit', 'Fit the whole board', fit],
        ] as const
      ).map(([icon, label, action]) => (
        <button
          key={icon}
          className="button round"
          aria-label={label}
          title={label}
          onClick={action}
        >
          <Icon name={icon} size={18} />
        </button>
      ))}
    </div>
  );
}
