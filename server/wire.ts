/**
 * How records travel between a device and the server. A record is sent as lines: a small JSON line
 * about it, then its parts, each already JSON. JSON text has no line breaks of its own, so the server
 * can split a long record without reading it, which the free plan's 10 ms wouldn't always allow.
 *
 * Used on both sides, so nothing here may depend on the browser or on Cloudflare.
 */
export const KINDS = ['puzzle', 'attempt', 'object'] as const;
export type Kind = (typeof KINDS)[number];

/** D1 holds 2 MB a row. This leaves room for the other columns. */
export const MAX_LINE = 1_900_000;
export const MAX_BODY = 20_000_000;

export interface StepPart {
  /** Position of the first step in the history. */
  start: number;
  count: number;
  /** A JSON list of steps. */
  steps: string;
}

export interface RecordBody {
  doc: string;
  /** The undo history without its steps. `{}` for an object. */
  head: string;
  parts: StepPart[];
}

export interface PushInfo {
  /** Made once per upload and sent again on a retry, so that nothing is saved twice. */
  pushId: string;
  /** The server revision this change was made on, or 0 for a new record. */
  base: number;
  /** Steps in the whole history, counting the ones the server already has. */
  stepCount: number;
  /** The steps sent are the whole history and replace what the server has. */
  reset: boolean;
  /** Bring back a record that another device deleted. */
  revive: boolean;
}

export interface PullInfo {
  revision: number;
  change: number;
  stepCount: number;
  /** Differs from the last one seen when the steps were replaced. Then every step is sent. */
  generation: string | null;
}

/** What the server did with a change. Anything but `saved` changed nothing. */
export type PushResult =
  | { state: 'saved'; revision: number; change: number }
  /** Another device saved it first. */
  | { state: 'changed'; revision: number; /** The upload that saved it. */ pushId: string | null }
  | { state: 'deleted' }
  /** The server doesn't have it and nobody deleted it. */
  | { state: 'missing' }
  /** An attempt whose board isn't on the server. */
  | { state: 'no-board' }
  /** The steps sent don't follow the ones the server has. Send them all. */
  | { state: 'steps-differ' };

export interface Changes {
  epoch: string;
  /** Ask for changes after this number next time. */
  change: number;
  records: { kind: Kind; id: string; revision: number }[];
  deleted: { kind: Kind; id: string }[];
}

export function encodeRecord<T extends object>(info: T, { doc, head, parts }: RecordBody): string {
  const line = { ...info, parts: parts.map(({ start, count }) => ({ start, count })) };
  return [JSON.stringify(line), doc, head, ...parts.map((part) => part.steps)].join('\n');
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/** Undefined when the lines don't fit together. The parts themselves are not read. */
export function decodeRecord(
  text: string,
): { info: Record<string, unknown>; body: RecordBody } | undefined {
  const [first, doc, head, ...steps] = text.split('\n');
  if (!first || first.length > 100_000 || !doc || !head) return undefined;
  let info: Record<string, unknown>;
  try {
    info = JSON.parse(first) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const places = info?.parts;
  if (!Array.isArray(places) || places.length !== steps.length) return undefined;
  const parts: StepPart[] = [];
  for (const [i, place] of (places as Partial<StepPart>[]).entries()) {
    if (!isCount(place?.start) || !isCount(place.count) || place.count === 0) return undefined;
    parts.push({ start: place.start, count: place.count, steps: steps[i]! });
  }
  return { info, body: { doc, head, parts } };
}

export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** Checks what a device says about its change. Undefined if it makes no sense. */
export function readPush(info: Record<string, unknown>, parts: StepPart[]): PushInfo | undefined {
  const { pushId, base, stepCount, reset, revive } = info;
  if (!isId(pushId) || !isCount(base) || !isCount(stepCount)) return undefined;
  // The parts have to follow each other and end at the last step.
  let next = reset || base === 0 ? 0 : (parts[0]?.start ?? stepCount);
  for (const { start, count } of parts) {
    if (start !== next) return undefined;
    next += count;
  }
  if (next !== stepCount) return undefined;
  return { pushId, base, stepCount, reset: reset === true, revive: revive === true };
}

/** What a deletion's address says. Undefined when it makes no sense. */
export function readDeletion(
  query: Pick<URLSearchParams, 'get'>,
): { pushId: string; base: number; since?: number } | undefined {
  const pushId = query.get('push');
  const base = query.get('base') ?? '';
  // An empty or missing one would count as 0.
  if (!isId(pushId) || !/^\d{1,15}$/.test(base)) return undefined;
  // Older versions of the app don't send it.
  const since = query.get('since');
  if (since === null) return { pushId, base: Number(base) };
  return /^\d{1,15}$/.test(since)
    ? { pushId, base: Number(base), since: Number(since) }
    : undefined;
}
