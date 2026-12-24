export interface TypedInitial {
  /** What to join the next key to, if it comes soon enough. */
  text: string;
  id?: string;
  /** The X tool was asked for. */
  x?: boolean;
}

/**
 * Finds who a key press means. Two-character initials are typed one after the other. A plain X is the
 * X tool; with Shift it is a person.
 */
export function typedInitial(
  owners: { id: string; mark: string }[],
  before: string,
  key: string,
  shift: boolean,
): TypedInitial {
  const find = (text: string) =>
    owners.find(({ mark }) => mark.toUpperCase() === text.toUpperCase())?.id;
  if (before) {
    const id = find(before + key);
    if (id) return { text: '', id };
  }
  if (key.toLowerCase() === 'x' && !shift) return { text: '', x: true };
  return { text: key, id: find(key) };
}
