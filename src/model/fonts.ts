/**
 * Letters to choose from on the board. The first two come with the app; the rest are what the device
 * has, so they can look a little different on a phone. Never rename an id: boards and settings keep it.
 */
export const FONTS = [
  { id: 'sans', name: 'Standard', css: "'DM Sans', sans-serif" },
  { id: 'display', name: 'Storybook', css: "'Fraunces', serif" },
  { id: 'serif', name: 'Classic', css: "Georgia, 'Times New Roman', serif" },
  {
    id: 'rounded',
    name: 'Rounded',
    css: "'Arial Rounded MT Bold', ui-rounded, 'Trebuchet MS', sans-serif",
  },
  {
    id: 'hand',
    name: 'Handwriting',
    css: "'Segoe Print', 'Bradley Hand', 'Noteworthy', cursive",
  },
  { id: 'comic', name: 'Comic', css: "'Comic Sans MS', 'Chalkboard SE', cursive" },
  { id: 'typewriter', name: 'Typewriter', css: "'Courier New', Courier, monospace" },
  {
    id: 'narrow',
    name: 'Narrow',
    css: "'Arial Narrow', 'Bahnschrift Condensed', 'AvenirNextCondensed-Medium', sans-serif",
  },
  { id: 'poster', name: 'Poster', css: "Impact, 'Haettenschweiler', sans-serif" },
] as const;

export const FONT_IDS = FONTS.map(({ id }) => id);
export const fontCss = (id: string | undefined) => (FONTS.find((f) => f.id === id) ?? FONTS[0]).css;
