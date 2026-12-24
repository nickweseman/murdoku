import { z } from 'zod';
import { idSchema, timestampSchema } from './puzzle.ts';

/**
 * Undo history as a tree of steps, shared by the builder and by attempts.
 *
 * Steps are only ever added. Going back moves `current`; making a different change from there starts
 * a branch beside the path that was left, which stays complete and can be reopened.
 */
const changeSchema = z.strictObject({
  path: z.array(z.string().max(64)).min(1),
  /** Missing when the value didn't exist. */
  before: z.json().optional(),
  after: z.json().optional(),
});

const stepSchema = z.strictObject({
  id: idSchema,
  /** The step this one was made from, or null for the starting point. */
  parentId: idSchema.nullable(),
  at: timestampSchema,
  /** What happened, in plain words. Only attempts have a list that shows it. */
  text: z.string().max(200).optional(),
  changes: z.array(changeSchema),
});

export const historySchema = z
  .strictObject({
    /** Every parent comes before its children. */
    steps: z.array(stepSchema),
    /** The step on screen, or null for the starting point. */
    current: idSchema.nullable(),
    /** The end of the open branch. Redo walks from `current` toward it. */
    tip: idSchema.nullable(),
    /** The player's own names for points. Kept apart, so naming one changes no step. */
    labels: z.array(
      z.strictObject({
        id: idSchema,
        stepId: idSchema.nullable(),
        text: z.string().max(200),
        at: timestampSchema,
      }),
    ),
  })
  .superRefine((history, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const known = new Set<string | null>([null]);
    for (const step of history.steps) {
      if (known.has(step.id)) fail(`Two steps share the id ${step.id}`);
      if (!known.has(step.parentId)) fail(`Step ${step.id} comes before the step it was made from`);
      known.add(step.id);
    }
    if (!known.has(history.tip)) fail('The open branch is missing');
    else if (!pathTo(history, history.tip).includes(history.current)) {
      fail('The current step is not on the open branch');
    }
    for (const label of history.labels) {
      if (!known.has(label.stepId)) fail(`Label ${label.id} points to a missing step`);
    }
  });

export type Change = z.infer<typeof changeSchema>;
export type Step = z.infer<typeof stepSchema>;
export type History = z.infer<typeof historySchema>;

export function createHistory(): History {
  return { steps: [], current: null, tip: null, labels: [] };
}

/** Points from the start (null) to a step, in order. */
export function pathTo(history: Pick<History, 'steps'>, id: string | null): (string | null)[] {
  const steps = new Map(history.steps.map((step) => [step.id, step]));
  const path: (string | null)[] = [];
  const seen = new Set<string>();
  // The check for repeats only matters for a damaged record.
  for (let at = id; at !== null && !seen.has(at); at = steps.get(at)?.parentId ?? null) {
    seen.add(at);
    path.push(at);
  }
  return [null, ...path.reverse()];
}

/** Adds a step after the current one. Steps that could have been redone stay as another branch. */
export function record(history: History, changes: Change[], now: Date, text?: string): History {
  const id = crypto.randomUUID();
  const step = {
    id,
    parentId: history.current,
    at: now.toISOString(),
    ...(text && { text }),
    changes,
  };
  return { ...history, steps: [...history.steps, step], current: id, tip: id };
}

/** Moves to any point, on this branch or another, and returns the state as it was there. */
export function goTo<T extends object>(
  history: History,
  state: T,
  target: string | null,
): { history: History; state: T } {
  const steps = new Map(history.steps.map((step) => [step.id, step]));
  const from = pathTo(history, history.current);
  const to = pathTo(history, target);
  let shared = 0;
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++;

  let next = state;
  for (const id of from.slice(shared).reverse())
    next = revertChanges(next, steps.get(id!)!.changes);
  for (const id of to.slice(shared)) next = applyChanges(next, steps.get(id!)!.changes);
  // Going back along the open branch keeps it open, so redo still works.
  const tip = pathTo(history, history.tip).includes(target) ? history.tip : target;
  return { history: { ...history, current: target, tip }, state: next };
}

/** Where undo goes. Undefined at the starting point. */
export function undoTarget(history: History): string | null | undefined {
  return history.steps.find((step) => step.id === history.current)?.parentId;
}

/** Where redo goes. Undefined at the end of the open branch. */
export function redoTarget(history: History): string | undefined {
  const path = pathTo(history, history.tip);
  return path[path.indexOf(history.current) + 1] ?? undefined;
}

// --- Changes --------------------------------------------------------------------------------------

type Json = Change['after'];
type Dictionary = Record<string, unknown>;

const isObject = (value: unknown): value is Dictionary =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasId = (value: unknown): value is { id: unknown } => isObject(value) && 'id' in value;

/** The smallest set of values that turns one state into another. */
export function diff(before: unknown, after: unknown, path: string[] = []): Change[] {
  if (before === after) return [];
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) => diff(before[key], after[key], [...path, key]));
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const shared = Math.min(before.length, after.length);
    const head = before.slice(0, shared);
    const linedUp = head.every(
      (item, i) => hasId(item) && hasId(after[i]) && item.id === after[i].id,
    );
    // Lists of rooms or objects usually change in place or grow at the end.
    if (linedUp && [...before, ...after].every(hasId)) {
      const changes = head.flatMap((item, i) => diff(item, after[i], [...path, String(i)]));
      for (let i = shared; i < after.length; i++) {
        changes.push({ path: [...path, String(i)], after: after[i] as Json });
      }
      // Last first, so each removal takes the end of the list.
      for (let i = before.length - 1; i >= shared; i--) {
        changes.push({ path: [...path, String(i)], before: before[i] as Json });
      }
      return changes;
    }
    if (before.length === after.length && before.every((item, i) => item === after[i])) return [];
  }
  const change: Change = { path };
  if (before !== undefined) change.before = before as Json;
  if (after !== undefined) change.after = after as Json;
  return [change];
}

export function applyChanges<T extends object>(state: T, changes: Change[]): T {
  return changes.reduce((next, { path, after }) => setAt(next, path, after) as T, state);
}

export function revertChanges<T extends object>(state: T, changes: Change[]): T {
  return changes.reduceRight((next, { path, before }) => setAt(next, path, before) as T, state);
}

/** Copies only the parts along the path. `undefined` removes the value. */
function setAt(target: unknown, path: string[], value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  if (Array.isArray(target)) {
    const copy = [...(target as unknown[])];
    const index = Number(key);
    const next = setAt(copy[index], rest, value);
    if (next === undefined) copy.splice(index, 1);
    else copy[index] = next;
    return copy;
  }
  const copy: Dictionary = { ...(target as Dictionary | undefined) };
  const next = setAt(copy[key], rest, value);
  if (next === undefined) delete copy[key];
  else copy[key] = next;
  return copy;
}
