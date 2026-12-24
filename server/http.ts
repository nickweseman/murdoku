const NO_STORE = { 'Cache-Control': 'no-store' };

export const answer = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: NO_STORE });

export const answerText = (text: string): Response =>
  new Response(text, {
    headers: { ...NO_STORE, 'Content-Type': 'application/x-ndjson; charset=utf-8' },
  });

export const refuse = (status: number, error: string): Response => answer({ error }, status);

/** Runs a route and turns a database problem into an answer the device can act on. */
export async function guarded(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    if (/malformed JSON|constraint/i.test(message)) return refuse(400, 'Not a record');
    if (/too ?big/i.test(message)) return refuse(413, 'Too large');
    console.error('Request failed', message);
    // Covers the free plan's daily limit too. The device keeps its changes and tries again later.
    return refuse(503, 'Storage is unavailable');
  }
}
