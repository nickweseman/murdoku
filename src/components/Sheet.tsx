import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/** Shortcuts for the board must do nothing while any box covers it. */
export const sheetOpen = () => document.querySelector('dialog.sheet[open]') !== null;

/** A box over the page. Escape, the close button and a click outside all close it. */
export function Sheet(props: {
  title: string;
  /** Fills the screen on a phone, and most of it on a computer. */
  wide?: boolean;
  size?: 'medium';
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={`sheet ${props.wide ? 'wide' : (props.size ?? '')}`}
      onClose={(event) => event.target === dialog.current && props.onClose()}
      onMouseDown={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="sheet-body">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-xl font-bold">
            {props.title}
          </h2>
          <button
            type="button"
            className="button border-0"
            aria-label="Close"
            onClick={() => dialog.current!.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        {props.children}
      </div>
    </dialog>
  );
}
