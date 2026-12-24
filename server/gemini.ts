import { refuse } from './http.ts';

const ADDRESS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
/** The device makes pages smaller to fit (`PAGES_LIMIT`). Google stops at 20 MB. */
const MAX_BYTES = 12_000_000;
/** Google can think for minutes, and a phone gives up on an answer that stays silent for one. */
const PULSE_MS = 10_000;

/**
 * Sends the question on without reading it, because of the 10 ms limit, and adds the key. Spaces go
 * back until Google answers, which JSON allows in front. So the status is always 200, and a refusal
 * by Google is in the answer itself, as `error.code`.
 */
export function askGemini(
  request: Request,
  key: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
  pulse = PULSE_MS,
): Response {
  if (!request.headers.get('Content-Type')?.startsWith('application/json') || !request.body) {
    return refuse(415, 'Not a question');
  }
  const length = Number(request.headers.get('Content-Length') ?? NaN);
  if (!(length > 0)) return refuse(411, 'Size missing');
  if (length > MAX_BYTES) return refuse(413, 'Too large');

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const gone = new AbortController();
  const asked = fetcher(ADDRESS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: request.body,
    signal: gone.signal,
    // Asked for by Node, which runs the tests. Cloudflare ignores it.
    ...({ duplex: 'half' } as object),
  });
  void passOn(asked, writable, gone, pulse);
  return new Response(readable, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function passOn(
  asked: Promise<Response>,
  writable: WritableStream<Uint8Array>,
  gone: AbortController,
  pulse: number,
): Promise<void> {
  const encoder = new TextEncoder();
  const writer = writable.getWriter();
  // When the player leaves, Google doesn't have to finish either. Letting go of the writer to pass
  // the answer on ends up here too, and from then on the pipe stops both sides by itself.
  let passing = false;
  writer.closed.catch(() => {
    if (!passing) gone.abort();
  });
  const timer = setInterval(() => void writer.write(encoder.encode(' ')).catch(() => {}), pulse);
  try {
    const answer = await asked;
    clearInterval(timer);
    const isJson = answer.headers.get('Content-Type')?.includes('json');
    if (!answer.body || !isJson) throw new Error(`status ${answer.status}`);
    passing = true;
    writer.releaseLock();
    await answer.body.pipeTo(writable);
  } catch (error) {
    clearInterval(timer);
    if (gone.signal.aborted) return;
    // Only the kind of problem. The message could repeat part of the question.
    console.error('Reading failed', error instanceof Error ? error.name : 'unknown error');
    try {
      const last = writable.locked ? writer : writable.getWriter();
      await last.write(encoder.encode('{"error":{"code":"service_unavailable"}}'));
      await last.close();
    } catch {
      // The answer had already begun, or nobody is listening. The device sees it is incomplete.
    }
  }
}
