import { useEffect, useId, useRef, type ReactNode } from 'react';
import { isOutside } from '../lib/outside.ts';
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
  /** At the moment it closes. With a long page behind it, the browser can report `onClose` a second later. */
  onShut?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);
  const { onShut } = props;
  useEffect(() => {
    if (!onShut) return;
    const element = dialog.current!;
    const observer = new MutationObserver(() => !element.open && onShut());
    observer.observe(element, { attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [onShut]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={`sheet ${props.wide ? 'wide' : (props.size ?? '')}`}
      onClose={(event) => event.target === dialog.current && props.onClose()}
      onMouseDown={(event) => {
        const element = dialog.current!;
        if (event.target !== element) return;
        if (isOutside(event, element.getBoundingClientRect())) element.close();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-header">
          <h2 id={titleId} className="sheet-title">
            {props.title}
          </h2>
          <button
            type="button"
            className="button ghost"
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
