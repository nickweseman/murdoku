import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 550;
const SLOP = 10;

/** Handlers for holding still on something. The tap that would follow does nothing. */
export function useHold(action: (() => void) | undefined, touchOnly = false) {
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const from = useRef({ x: 0, y: 0 });
  const stop = () => {
    clearTimeout(timeout.current);
    timeout.current = undefined;
  };
  useEffect(() => stop, []);
  if (!action) return {};
  return {
    onPointerDown: (event: PointerEvent) => {
      stop();
      held.current = false;
      if (event.button !== 0 || (touchOnly && event.pointerType === 'mouse')) return;
      from.current = { x: event.clientX, y: event.clientY };
      timeout.current = setTimeout(() => {
        timeout.current = undefined;
        held.current = true;
        action();
      }, HOLD_MS);
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      if (Math.hypot(clientX - from.current.x, clientY - from.current.y) > SLOP) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (event: MouseEvent) => {
      // Android sends this in the middle of a hold.
      if (held.current || timeout.current) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent) => {
      if (!held.current) return;
      held.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}
