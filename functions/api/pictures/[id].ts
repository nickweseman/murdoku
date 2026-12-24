import type { Env } from '../../../server/env.ts';
import { answer, guarded, refuse } from '../../../server/http.ts';
import { isId } from '../../../server/wire.ts';

/** Pictures are kept as they are. One never changes under its id, so it's never overwritten. */
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const KINDS = ['page', 'object', 'portrait'];
const MAX_BYTES = 2_000_000;
const keyOf = (id: string) => `pictures/${id}`;

type Context = Parameters<PagesFunction<Env, 'id'>>[0];

export const onRequestGet = ({ params, env }: Context) =>
  guarded(async () => {
    if (!isId(params.id)) return refuse(404, 'Not found');
    const picture = await env.PHOTOS!.get(keyOf(params.id));
    if (!picture) return refuse(404, 'Not found');
    return new Response(picture.body, {
      headers: {
        'Content-Type': picture.httpMetadata?.contentType ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

export const onRequestPut = ({ request, params, env }: Context) =>
  guarded(async () => {
    const { id } = params;
    if (!isId(id)) return refuse(404, 'Not found');
    const contentType = request.headers.get('Content-Type') ?? '';
    if (!TYPES.includes(contentType)) return refuse(415, 'Not a picture');
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) {
      return refuse(413, 'Too large');
    }
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength === 0) return refuse(400, 'Not a picture');
    if (bytes.byteLength > MAX_BYTES) return refuse(413, 'Too large');
    if (!(await env.PHOTOS!.head(keyOf(id)))) {
      await env.PHOTOS!.put(keyOf(id), bytes, { httpMetadata: { contentType } });
    }
    const asked = new URL(request.url).searchParams.get('kind') ?? '';
    const kind = KINDS.includes(asked) ? asked : 'portrait';
    await env
      .DB!.prepare(
        `INSERT INTO pictures (id, kind, content_type, bytes, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING`,
      )
      .bind(id, kind, contentType, bytes.byteLength, new Date().toISOString())
      .run();
    return answer({ state: 'saved' });
  });
