import { readPref, writePref } from './prefs.ts';

/** Which cases were opened on this device before: out of their envelope, and in play mode. */
type List = 'envelopes' | 'opened';

export const wasOpened = (list: List, id: string) => readPref<string[]>(list, []).includes(id);

export function markOpened(list: List, id: string): void {
  if (!wasOpened(list, id)) writePref(list, [...readPref<string[]>(list, []), id].slice(-500));
}
