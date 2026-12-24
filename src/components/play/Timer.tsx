import { useEffect, useRef, useState } from 'react';

const SAVE_EVERY = 15;

/** Counts only while the board is on screen, and pauses when tapped. */
export function Timer(props: {
  seconds: number;
  stopped: boolean;
  onTime: (seconds: number) => void;
}) {
  const [seconds, setSeconds] = useState(props.seconds);
  const [paused, setPaused] = useState(false);
  const saved = useRef(props.seconds);
  const latest = useRef({ seconds, onTime: props.onTime });
  useEffect(() => {
    latest.current = { seconds, onTime: props.onTime };
    if (seconds - saved.current >= SAVE_EVERY) {
      saved.current = seconds;
      props.onTime(seconds);
    }
  });
  // Another device may have played on.
  if (props.seconds > seconds) setSeconds(props.seconds);
  const running = !paused && !props.stopped;
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') setSeconds((s) => s + 1);
    }, 1000);
    return () => {
      clearInterval(interval);
      const now = latest.current;
      if (now.seconds === saved.current) return;
      saved.current = now.seconds;
      now.onTime(now.seconds);
    };
  }, [running]);
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const text = `${hours ? `${hours}:` : ''}${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return (
    <button
      className="timer no-print"
      disabled={props.stopped}
      aria-label={`${paused ? 'Resume' : 'Pause'} the timer`}
      onClick={() => setPaused(!paused)}
    >
      {paused ? '▶' : '❚❚'} {text}
    </button>
  );
}
