import { useMemo, useRef } from 'react';
import { useSettings } from '../../lib/settings.ts';
import { clueSegments, plainDirections, type ClueSegment } from '../../model/clueWords.ts';
import type { Puzzle } from '../../model/puzzle.ts';

/** A word being pointed at, and where it is on the screen. */
export interface PointedWord {
  segment: ClueSegment;
  box: DOMRect;
}

/** A clue whose known words can be pointed at, or tapped on a touch screen. */
export function ClueText(props: {
  puzzle: Puzzle;
  text: string;
  className?: string;
  onPoint: (word: PointedWord | undefined) => void;
}) {
  const { puzzle, text, onPoint } = props;
  const { clueWords, plainDirections: plain } = useSettings();
  const shown = useMemo(
    () => (plain ? plainDirections(puzzle, text) : text),
    [puzzle, text, plain],
  );
  const segments = useMemo(
    () => (clueWords ? clueSegments(puzzle, shown) : []),
    [puzzle, shown, clueWords],
  );
  const touched = useRef(false);
  if (!clueWords) return <span className={props.className}>{shown}</span>;
  return (
    <span className={props.className}>
      {segments.map((segment, i) => {
        const { term, rooms, objects, people } = segment;
        const known = term ?? segment.line ?? rooms[0] ?? objects[0] ?? people[0];
        if (!known) return segment.text;
        const point = (element: Element) =>
          onPoint({ segment, box: element.getBoundingClientRect() });
        return (
          <span
            key={i}
            className="clue-word"
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') point(event.currentTarget);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') onPoint(undefined);
            }}
            onPointerDown={(event) => (touched.current = event.pointerType !== 'mouse')}
            onClick={(event) => {
              // A click with the mouse chooses the person, like the rest of the card.
              if (!touched.current) return;
              event.stopPropagation();
              point(event.currentTarget);
            }}
          >
            {segment.text}
          </span>
        );
      })}
    </span>
  );
}
