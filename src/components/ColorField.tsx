import { useEffect, useRef } from 'react';

/** Any color at all. It saves when the box is closed, because the browser reports every shade on the way. */
export function ColorField(props: {
  label: string;
  value: string;
  onSave: (color: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const save = useRef(props.onSave);
  useEffect(() => {
    save.current = props.onSave;
  });
  useEffect(() => {
    if (input.current) input.current.value = props.value;
  }, [props.value]);
  useEffect(() => {
    // React's own onChange is the browser's `input`, which comes with every movement.
    const element = input.current!;
    const listener = () => save.current(element.value);
    element.addEventListener('change', listener);
    return () => element.removeEventListener('change', listener);
  }, []);
  return (
    <label className="setting">
      <span>{props.label}</span>
      <input ref={input} type="color" className="color-field" defaultValue={props.value} />
    </label>
  );
}
