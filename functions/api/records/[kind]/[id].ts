import type { Env } from '../../../../server/env.ts';
import { answer, answerText, guarded, refuse } from '../../../../server/http.ts';
import { deleteRecord, pullRecord, pushRecord } from '../../../../server/records.ts';
import {
  decodeRecord,
  encodeRecord,
  isId,
  KINDS,
  MAX_BODY,
  MAX_LINE,
  readPush,
  type Kind,
  type PushResult,
} from '../../../../server/wire.ts';

type Context = Parameters<PagesFunction<Env, 'kind' | 'id'>>[0];

function target({ params }: Context): { kind: Kind; id: string } | undefined {
  const { kind, id } = params;
  return KINDS.includes(kind as Kind) && isId(id) ? { kind: kind as Kind, id } : undefined;
}

const respond = (result: PushResult) => answer(result, result.state === 'saved' ? 200 : 409);

export const onRequestGet = (context: Context) =>
  guarded(async () => {
    const at = target(context);
    if (!at) return refuse(404, 'Not found');
    const query = new URL(context.request.url).searchParams;
    const steps = Number(query.get('steps') ?? 0);
    if (!Number.isSafeInteger(steps) || steps < 0) return refuse(400, 'Not a step number');
    const generation = query.get('generation');
    const found = await pullRecord(context.env.DB!, at.kind, at.id, { steps, generation });
    return found ? answerText(encodeRecord(found.info, found.body)) : refuse(404, 'Not found');
  });

export const onRequestPut = (context: Context) =>
  guarded(async () => {
    const at = target(context);
    if (!at) return refuse(404, 'Not found');
    if (Number(context.request.headers.get('Content-Length') ?? 0) > MAX_BODY) {
      return refuse(413, 'Too large');
    }
    const text = await context.request.text();
    if (text.length > MAX_BODY) return refuse(413, 'Too large');
    const record = decodeRecord(text);
    const push = record && readPush(record.info, record.body.parts);
    if (!push) return refuse(400, 'Not a record');
    const { doc, head, parts } = record.body;
    if (doc.length + head.length > MAX_LINE || parts.some((p) => p.steps.length > MAX_LINE)) {
      return refuse(413, 'Too large');
    }
    const result = await pushRecord(context.env.DB!, at.kind, at.id, push, record.body);
    return result ? respond(result) : refuse(400, 'Not a record');
  });

export const onRequestDelete = (context: Context) =>
  guarded(async () => {
    const at = target(context);
    if (!at) return refuse(404, 'Not found');
    const query = new URL(context.request.url).searchParams;
    const pushId = query.get('push');
    const base = Number(query.get('base'));
    if (!isId(pushId) || !Number.isSafeInteger(base)) return refuse(400, 'Not a deletion');
    return respond(await deleteRecord(context.env.DB!, at.kind, at.id, { pushId, base }));
  });
