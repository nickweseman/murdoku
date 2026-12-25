import { useMemo, useRef } from 'react';
import { useSettings } from '../../lib/settings.ts';
import type { Assets } from '../../model/assets.ts';
import { clueSegments, plainSegments, type ClueSegment } from '../../model/clueWords.ts';
import type { Puzzle } from '../../model/puzzle.ts';

/** A word being pointed at, and where it is on the screen. */
export interface PointedWord {
  segment: ClueSegment;
  box: DOMRect;
}

/** A clue whose known words can be pointed at, or tapped on a touch screen. */
export function ClueText(props: {
  puzzle: Puzzle;
  assets: Assets;
  text: string;
  className?: string;
  /** Only words with an explanation, where the board can't be seen. */
  termsOnly?: boolean;
  onPoint: (word: PointedWord | undefined) => void;
}) {
  const { puzzle, assets, text, onPoint } = props;
  const { clueWords, plainDirections: plain } = useSettings();
  const segments = useMemo(() => {
    void assets;
    return (plain ? plainSegments : clueSegments)(puzzle, text);
  }, [puzzle, assets, text, plain]);
  const touched = useRef(false);
  if (!clueWords) {
    return <span className={props.className}>{segments.map((s) => s.text).join('')}</span>;
  }
  return (
    <span className={props.className}>
      {segments.map((segment, i) => {
        const { term, rooms, objects, people, grids } = segment;
        const place = segment.line ?? rooms[0] ?? objects[0] ?? people[0] ?? grids[0];
        if (!term && (props.termsOnly || !place)) return segment.text;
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
