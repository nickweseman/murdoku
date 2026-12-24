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
  level.gain.exponentialRampToValueAtTime(0.001, at + length);
  pitch.connect(level).connect(context.destination);
  pitch.start(at);
  pitch.stop(at + length);
}

function play(sound: (loudness: number) => void) {
  const { sound: on, volume } = settings();
  if (!on || volume === 0) return;
  try {
    audio ??= new AudioContext();
    // Browsers keep it silent until the page was tapped.
    if (audio.state === 'suspended') void audio.resume();
    sound((volume / 100) ** 2);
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
