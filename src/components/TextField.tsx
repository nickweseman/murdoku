import { useEffect, useRef, useState } from 'react';

/**
 * A text box that saves when the player leaves it, so typing a name is one undo step. Closing the
 * dialog while typing saves too.
 */
export function TextField(props: {
  label: string;
  value: string;
  max: number;
  lines?: number;
  list?: string;
  placeholder?: string;
  hideLabel?: boolean;
  /** For a box that opens with a button. */
  autoFocus?: boolean;
  /** Says what is wrong while typing. Text with a problem isn't saved. */
  problem?: (value: string) => string | undefined;
  onSave: (value: string) => void;
}) {
  const { label, value, problem } = props;
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // Undo or another device can change the value underneath.
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  const wrong = problem?.(text.trim());
  const save = () => {
    const next = text.trim();
    if (next === value) setText(value);
    else if (wrong === undefined) props.onSave(next);
    else setText(value);
  };
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => () => latest.current(), []);

  const shared = {
    className: 'field w-full',
    value: text,
    maxLength: props.max,
    placeholder: props.placeholder,
    'aria-label': props.hideLabel ? label : undefined,
    'aria-invalid': wrong !== undefined,
    autoFocus: props.autoFocus,
    onBlur: save,
  };
  return (
    <label className="flex min-w-0 flex-col gap-1">
      {!props.hideLabel && <span className="text-sm text-(--text-muted)">{label}</span>}
      {props.lines ? (
        <textarea
          {...shared}
          className="field w-full py-2"
          rows={props.lines}
          onChange={(event) => setText(event.target.value)}
        />
      ) : (
        <input
          {...shared}
          autoComplete="off"
          list={props.list}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
      )}
      {wrong && <span className="text-sm text-(--problem)">{wrong}</span>}
    </label>
  );
}
