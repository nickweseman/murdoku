import { useState } from 'react';
import type { Attempt } from '../../model/attempt.ts';
import { pathTo } from '../../model/history.ts';
import {
  addTry,
  annotate,
  cleanCopy,
  otherBranches,
  removeTry,
  renameLabel,
  renameTry,
  switchTry,
  tryBothWays,
} from '../../model/session.ts';
import { Icon } from '../Icon.tsx';
import { TextField } from '../TextField.tsx';
import type { PlayContext } from './context.ts';

/** `undefined` is no preview; `null` is the starting point. */
export type Point = string | null | undefined;

const PAGE = 100;

export function HistoryTab(props: {
  context: PlayContext;
  preview: Point;
  onPreview: (point: Point) => void;
  onLabel: (stepId: string | null) => void;
  compare?: string;
  onCompare: (tryId: string | undefined) => void;
  earlier: Attempt[];
  onReopen: (id: string) => void;
  onStartOver: () => void;
  onFinish: () => void;
  timer: boolean;
  onTimer: (on: boolean) => void;
}) {
  const { context, preview, onPreview } = props;
  const { puzzle, attempt, change } = context;
  const { history, tries, openTry } = attempt;
  const [labelsOnly, setLabelsOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const steps = new Map(history.steps.map((step) => [step.id, step]));
  const path = pathTo(history, history.tip);
  const now = path.indexOf(history.current);
  const labelsAt = (id: string | null) => history.labels.filter((label) => label.stepId === id);
  const time = (at: string) =>
    new Date(at).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  const point = (id: string | null, state: 'past' | 'now' | 'undone' | 'other') => {
    const step = id === null ? undefined : steps.get(id);
    const labels = labelsAt(id);
    if (labelsOnly && labels.length === 0) return null;
    return (
      <li key={id ?? 'start'} className="step" data-state={state} data-preview={preview === id}>
        {labels.map((label) => (
          <div key={label.id} className="flex items-end gap-1">
            <div className="min-w-0 flex-1">
              <TextField
                label="Label"
                hideLabel
                value={label.text}
                max={200}
                onSave={(text) => change((a) => renameLabel(a, label.id, text))}
              />
            </div>
            <button
              className="button"
              aria-label={`Remove the label ${label.text}`}
              onClick={() => change((a) => renameLabel(a, label.id, ''))}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-1">
          <button
            className="min-h-10 min-w-0 flex-1 text-left"
            onClick={() => onPreview(preview === id ? undefined : id)}
          >
            {step ? step.text || 'A change' : 'The start'}
            {state === 'now' && <b> · You are here</b>}
            {step && (
              <span className="block text-xs text-(--text-muted)">
                {time(step.at)}
                {state === 'undone' && ' · undone'}
              </span>
            )}
          </button>
          {labels.length === 0 && (
            <button
              className="button border-0"
              aria-label="Label this step"
              title="Label this step"
              onClick={() => props.onLabel(id)}
            >
              <Icon name="tag" size={18} />
            </button>
          )}
        </div>
      </li>
    );
  };

  const branches = otherBranches(history).filter(
    (branch) => !labelsOnly || branch.steps.some((id) => labelsAt(id).length > 0),
  );
  const newestFirst = path.map((id, i) => ({ id, i })).reverse();
  const visible = labelsOnly ? newestFirst : newestFirst.slice(0, limit);
  const summary = (item: Attempt) => {
    const placed = Object.keys(item.board.placements).length;
    return `${time(item.updatedAt)} · ${placed} placed${item.status === 'finished' ? ' · finished' : ''}`;
  };

  return (
    <>
      <section className="list">
        <h3>Tries</h3>
        {tries.length === 0 && (
          <p className="text-sm text-(--text-muted)">
            Not sure? Try it both ways opens two copies from here. Each keeps its own marks, lists
            and rules. Notes are shared.
          </p>
        )}
        {tries.map((item) => (
          <div key={item.id} className="flex items-center gap-1.5">
            <button
              className="chip"
              aria-pressed={item.id === openTry}
              aria-label={`Open ${item.name}`}
              onClick={() => {
                onPreview(undefined);
                if (props.compare === item.id) props.onCompare(openTry);
                change((a) => switchTry(a, item.id));
              }}
            >
              {item.id === openTry ? 'Open' : 'Switch'}
            </button>
            <div className="min-w-0 flex-1">
              <TextField
                label="Name of the try"
                hideLabel
                value={item.name}
                max={80}
                onSave={(name) => change((a) => renameTry(a, item.id, name))}
              />
            </div>
            {item.id !== openTry && (
              <button
                className="button wide-only px-2"
                aria-pressed={props.compare === item.id}
                onClick={() => props.onCompare(props.compare === item.id ? undefined : item.id)}
              >
                {props.compare === item.id ? 'Hide' : 'Side by side'}
              </button>
            )}
            <button
              className="button border-0"
              aria-label={`Take ${item.name} off the list`}
              title="Take off the list. Its steps stay in the history."
              onClick={() => {
                if (props.compare === item.id) props.onCompare(undefined);
                change((a) => removeTry(a, item.id));
              }}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
        <div className="chips">
          <button
            className="button px-3"
            onClick={() => {
              onPreview(undefined);
              change((a) => tryBothWays(a, 'Tried both ways from here'));
            }}
          >
            Try it both ways
          </button>
          {tries.length > 0 && (
            <button className="button px-3" onClick={() => change((a) => addTry(a))}>
              One more try
            </button>
          )}
          <button
            className="button px-3"
            title="A new try with only the placed people and their margin labels"
            onClick={() => {
              onPreview(undefined);
              change((a) => cleanCopy(a, puzzle));
            }}
          >
            Clean copy
          </button>
        </div>
      </section>

      <section className="list">
        <div className="flex items-center justify-between gap-2">
          <h3>Steps</h3>
          <button
            className="chip"
            aria-pressed={labelsOnly}
            onClick={() => setLabelsOnly(!labelsOnly)}
          >
            Labels only
          </button>
        </div>
        <ul className="flex flex-col">
          {visible.map(({ id, i }) => point(id, i === now ? 'now' : i < now ? 'past' : 'undone'))}
        </ul>
        {!labelsOnly && newestFirst.length > limit && (
          <button className="button px-3" onClick={() => setLimit(limit + PAGE)}>
            Show earlier steps
          </button>
        )}
        {labelsOnly && history.labels.length === 0 && (
          <p className="text-(--text-muted)">No labels yet.</p>
        )}
        {branches.map((branch) => (
          <details key={branch.tip} className="branch">
            <summary className="min-h-11 content-center">
              Another path, {branch.steps.length} step{branch.steps.length === 1 ? '' : 's'}:{' '}
              {steps.get(branch.tip)?.text}
            </summary>
            <ul>{[...branch.steps].reverse().map((id) => point(id, 'other'))}</ul>
          </details>
        ))}
      </section>

      <section className="list">
        <h3>This attempt</h3>
        <div className="chips">
          {attempt.status === 'finished' ? (
            <button
              className="button px-3"
              onClick={() => change((a) => annotate(a, { status: 'in-progress' }))}
            >
              Not finished after all
            </button>
          ) : (
            <button className="button primary px-3" onClick={props.onFinish}>
              Mark finished
            </button>
          )}
          <button className="button px-3" onClick={props.onStartOver}>
            Start over
          </button>
          <button
            className="button px-3"
            aria-pressed={props.timer}
            onClick={() => props.onTimer(!props.timer)}
          >
            {props.timer ? 'Hide the timer' : 'Show a timer'}
          </button>
        </div>
        {props.earlier.length > 0 && (
          <>
            <p className="text-sm text-(--text-muted)">Earlier attempts</p>
            {props.earlier.map((item) => (
              <button
                key={item.id}
                className="button justify-start px-3"
                onClick={() => props.onReopen(item.id)}
              >
                Open: {summary(item)}
              </button>
            ))}
          </>
        )}
      </section>
    </>
  );
}
