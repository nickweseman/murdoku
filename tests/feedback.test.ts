import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const choices = { sound: true, volume: 50, vibration: false };
vi.mock('../src/lib/settings.ts', () => ({ settings: () => choices }));

/** Only what the sounds use. */
class FakeAudio {
  static state = 'running';
  static made: { from: number; to: number }[] = [];
  static wake: () => void;
  currentTime = 0;
  destination = {};
  get state() {
    return FakeAudio.state;
  }
  resume = () =>
    new Promise<void>((resolve) => {
      FakeAudio.wake = () => {
        FakeAudio.state = 'running';
        resolve();
      };
    });
  createOscillator = () => ({
    type: '',
    frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect: <T>(next: T) => next,
    start() {},
    stop() {},
  });
  createGain() {
    let from = 0;
    return {
      gain: {
        setValueAtTime: (value: number) => void (from = value),
        exponentialRampToValueAtTime: (to: number) => void FakeAudio.made.push({ from, to }),
      },
      connect: <T>(next: T) => next,
    };
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudio);
  FakeAudio.made = [];
  FakeAudio.state = 'running';
  choices.volume = 50;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('sounds', () => {
  it.each([1, 5, 50, 100])('fade at volume %i', async (volume) => {
    choices.volume = volume;
    const { snap, celebrate } = await import('../src/lib/feedback.ts');
    snap();
    celebrate();
    expect(FakeAudio.made).toHaveLength(6);
    for (const { from, to } of FakeAudio.made) expect(to).toBeLessThan(from / 2);
  });

  it.each(['suspended', 'interrupted'])(
    'wait until the sound is on again after %s',
    async (state) => {
      FakeAudio.state = state;
      const { snap } = await import('../src/lib/feedback.ts');
      snap();
      expect(FakeAudio.made).toEqual([]);
      FakeAudio.wake();
      await vi.advanceTimersByTimeAsync(0);
      expect(FakeAudio.made).toHaveLength(2);
    },
  );

  it('are left out when it takes too long', async () => {
    FakeAudio.state = 'suspended';
    const { snap } = await import('../src/lib/feedback.ts');
    snap();
    await vi.advanceTimersByTimeAsync(5000);
    FakeAudio.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeAudio.made).toEqual([]);
  });
});
