import { objectType } from '../model/objects.ts';
import type { Puzzle, ReviewItem } from '../model/puzzle.ts';
import { describeItem } from '../model/review.ts';
import { Icon } from './Icon.tsx';

/** Goes through what the app isn't sure about after reading a page. */
export function ReviewBar(props: {
  puzzle: Puzzle;
  items: ReviewItem[];
  current?: ReviewItem;
  onChoose: (item: ReviewItem | undefined) => void;
  onChecked: (item: ReviewItem) => void;
  onAccept: () => void;
  /** Opens the person or the case details. */
  onOpen: (item: ReviewItem) => void;
}) {
  const { items, current } = props;
  const step = (by: number) => {
    const at = current ? items.indexOf(current) : by > 0 ? -1 : items.length;
    props.onChoose(items[(at + by + items.length) % items.length]);
  };
  const left = items.length === 1 ? '1 thing to check' : `${items.length} things to check`;
  return (
    <section className="review-bar no-print" aria-label="Look over the board">
      <p className="min-w-0 flex-1" role="status">
        {current ? (
          <>
            <b>{describeItem(props.puzzle, current, (type) => objectType(type).name)}:</b>{' '}
            {current.why}{' '}
            <span className="text-(--text-muted)">
              {items.indexOf(current) + 1} of {items.length}
            </span>
          </>
        ) : items.length > 0 ? (
          <>
            <b>{left}.</b> They have an amber outline. Compare the board with the page, then accept
            it.
          </>
        ) : (
          <>
            <b>Nothing left to check.</b> Compare the board with the page once more, then accept it.
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {current && (current.kind === 'person' || current.kind === 'case') && (
          <button className="button px-3" onClick={() => props.onOpen(current)}>
            <Icon name="edit" size={18} /> Open
          </button>
        )}
        {current && (
          <button className="button px-3" onClick={() => props.onChecked(current)}>
            Looks right
          </button>
        )}
        {items.length > 0 && (
          <button
            className={`button px-3 ${current ? '' : 'primary'}`}
            title="Next uncertain item (N)"
            onClick={() => step(1)}
          >
            Next
            <span className="wide-only">uncertain item</span>
          </button>
        )}
        <button className={`button px-3 ${items.length ? '' : 'primary'}`} onClick={props.onAccept}>
          Accept board
        </button>
      </div>
    </section>
  );
}
