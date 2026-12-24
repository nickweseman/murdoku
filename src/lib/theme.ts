import { onSettings, settings } from './settings.ts';

/** Passes the choices that only styles need to the page. */
function apply() {
  const { theme, animations } = settings();
  const { dataset } = document.documentElement;
  dataset.theme = theme;
  dataset.animations = animations ? 'on' : 'off';
  // The phone colors its status bar with these.
  document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]').forEach((meta) => {
    const own = meta.media.includes('dark') ? 'dark' : 'light';
    meta.content = (theme === 'device' ? own : theme) === 'dark' ? '#1c1b22' : '#f4efe4';
  });
}

export function followTheme() {
  apply();
  onSettings(apply);
}

/** Whether things may move: the app's own switch and the device's. */
export const canAnimate = () =>
  settings().animations && !matchMedia('(prefers-reduced-motion: reduce)').matches;
