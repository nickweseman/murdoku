import { useSyncExternalStore } from 'react';
import { FONT_IDS } from '../model/fonts.ts';
import { READING_MODELS } from '../model/reading.ts';
import { readPref, writePref } from './prefs.ts';

/** Display and behavior choices. They stay on this device, so a phone and a computer can differ. */
const DEFAULTS = {
  shade: true,
  shadeObjects: true,
  /** An X on the rest of the row and column of somebody who is placed. */
  crossLines: 'off',
  /** Whether Check names what is wrong, or only says that something is. */
  checkTells: 'clues',
  style: 'person',
  struckAs: 'struck',
  /** Used to be `placedAs`, with portraits as the usual choice. */
  placedLook: 'letter',
  /** Letters for who might be on a square, and for who is placed. A color is `own`, or one for everybody. */
  markFont: 'sans',
  markSize: 50,
  markWeight: 'normal',
  markColor: 'own',
  placedFont: 'sans',
  placedSize: 50,
  placedColor: 'own',
  labelFont: 'sans',
  peopleAs: 'cards',
  lineNumbers: false,
  symbols: false,
  holdToStrike: true,
  timer: false,
  guides: true,

  /** The meaning of clue words, on pointing or tapping. */
  clueWords: true,
  plainDirections: false,
  largerClues: false,
  lightTerms: true,
  lightObjects: true,
  lightRooms: true,
  lightPeople: true,
  lightLines: true,

  theme: 'device',
  /** All from 0 to 100, with 50 as drawn before there were settings. */
  labelSize: 50,
  objectSize: 50,
  wallSize: 50,
  xSize: 50,
  texture: 50,
  shadow: 50,

  sound: false,
  volume: 50,
  vibration: true,
  animations: true,
  opening: 'pop',
  envelopes: true,
  hideFinishedMarks: false,

  model: 'gemini-3.5-flash-lite',
};

export type Settings = Omit<
  typeof DEFAULTS,
  | 'crossLines'
  | 'checkTells'
  | 'style'
  | 'struckAs'
  | 'placedLook'
  | 'markWeight'
  | 'peopleAs'
  | 'theme'
  | 'opening'
  | 'model'
> & {
  crossLines: 'on' | 'off' | 'ask';
  checkTells: 'clues' | 'verdict';
  style: 'person' | 'squares';
  struckAs: 'struck' | 'hidden';
  placedLook: 'portrait' | 'letter';
  markWeight: 'light' | 'normal' | 'bold';
  peopleAs: 'cards' | 'list';
  theme: 'device' | 'light' | 'dark';
  opening: 'pop' | 'falling' | 'none';
  model: (typeof READING_MODELS)[number];
};

const CHOICES: Partial<Record<keyof Settings, readonly string[]>> = {
  crossLines: ['on', 'off', 'ask'],
  checkTells: ['clues', 'verdict'],
  style: ['person', 'squares'],
  struckAs: ['struck', 'hidden'],
  placedLook: ['portrait', 'letter'],
  markWeight: ['light', 'normal', 'bold'],
  markFont: FONT_IDS,
  placedFont: FONT_IDS,
  labelFont: FONT_IDS,
  peopleAs: ['cards', 'list'],
  theme: ['device', 'light', 'dark'],
  opening: ['pop', 'falling', 'none'],
  model: READING_MODELS,
};

/** Leaves out whatever an older or newer version wrote that makes no sense here. */
export function readSettings(saved: unknown): Settings {
  const found = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<
    string,
    unknown
  >;
  const next: Record<string, unknown> = { ...DEFAULTS };
  for (const [key, normal] of Object.entries(DEFAULTS)) {
    const value = found[key];
    if (typeof value !== typeof normal) continue;
    const choices = CHOICES[key as keyof Settings];
    if (choices && !choices.includes(value as string)) continue;
    if (key.endsWith('Color') && !/^(own|#[0-9a-f]{6})$/i.test(value as string)) continue;
    if (typeof value === 'number' && !(value >= 0 && value <= 100)) continue;
    next[key] = value;
  }
  return next as Settings;
}

// The timer had a choice of its own before there were settings.
let now = readSettings({
  timer: readPref('timer', false),
  ...readPref<Record<string, unknown>>('settings', {}),
});
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export const settings = (): Settings => now;

export function changeSettings(fields: Partial<Settings>): void {
  now = { ...now, ...fields };
  writePref('settings', now);
  tell();
}
export const resetSettings = () => changeSettings(readSettings({ model: now.model }));

// Another tab changed them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== 'murdoku settings') return;
    now = readSettings(readPref('settings', {}));
    tell();
  });
}

/** Calls back after every change. Returns how to stop that. */
export const onSettings = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useSettings = (): Settings => useSyncExternalStore(onSettings, settings, settings);

/** A strength from 0 to 100 as a factor: 1 in the middle, `low` and `high` at the ends. */
export const factor = (value: number, low: number, high: number) =>
  value < 50 ? low + ((1 - low) * value) / 50 : 1 + ((high - 1) * (value - 50)) / 50;
