import { settings } from './settings.ts';

/** Short sounds and taps. All of it is made here, so there are no sound files. */

let audio: AudioContext | undefined;

function tone(from: number, to: number, start: number, length: number, loudness: number) {
  const context = audio!;
  const at = context.currentTime + start;
  const pitch = context.createOscillator();
  const level = context.createGain();
  pitch.type = 'triangle';
  pitch.frequency.setValueAtTime(from, at);
  pitch.frequency.exponentialRampToValueAtTime(to, at + length);
  level.gain.setValueAtTime(loudness, at);
  // Well below where it starts, or a quiet sound wouldn't fade.
  level.gain.exponentialRampToValueAtTime(Math.min(0.001, loudness * 0.05), at + length);
  pitch.connect(level).connect(context.destination);
  pitch.start(at);
  pitch.stop(at + length);
}

/** A sound that comes later than this doesn't belong to anything any more. */
const LATEST_MS = 500;

function play(sound: (loudness: number) => void) {
  const { sound: on, volume } = settings();
  if (!on || volume === 0) return;
  try {
    audio ??= new AudioContext();
    const context = audio;
    const loudness = (volume / 100) ** 2;
    if (context.state === 'running') return sound(loudness);
    // Browsers keep it silent until the page was tapped, and an iPhone stops it during a call. Its
    // clock stands still until it runs, so the sound is made after that.
    const asked = Date.now();
    context
      .resume()
      .then(() => {
        if (context.state === 'running' && Date.now() - asked < LATEST_MS) sound(loudness);
      })
      .catch(() => {});
  } catch {
    // No sound on this device.
  }
}

function buzz(pattern: number | number[]) {
  if (settings().vibration) navigator.vibrate?.(pattern);
}

/** Something settled into place. */
export function snap() {
  buzz(10);
  play((loudness) => {
    tone(620, 240, 0, 0.07, loudness);
    tone(1500, 900, 0, 0.02, loudness * 0.4);
  });
}

export function celebrate() {
  buzz([70, 90, 70]);
  play((loudness) => {
    [523, 659, 784, 1047].forEach((pitch, i) => tone(pitch, pitch, i * 0.11, 0.3, loudness * 0.6));
  });
}
