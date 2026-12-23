export type Health =
  | { state: 'checking' }
  | { state: 'ready'; database: boolean; pictures: boolean }
  | { state: 'signed-out' }
  | { state: 'unavailable' };

/** Asks the server whether sign-in, the database and picture storage all work. */
export async function checkHealth(fetcher: typeof fetch = fetch): Promise<Health> {
  try {
    // An expired Access login answers with a redirect to another site. Following it would look
    // like a network failure, so stop at the redirect and report it as signed out.
    const res = await fetcher('/api/health', { redirect: 'manual', cache: 'no-store' });
    if (res.type === 'opaqueredirect' || res.status === 401) return { state: 'signed-out' };
    if (!res.ok) return { state: 'unavailable' };
    const body = (await res.json()) as { database?: unknown; pictures?: unknown };
    return {
      state: 'ready',
      database: body.database === true,
      pictures: body.pictures === true,
    };
  } catch {
    return { state: 'unavailable' };
  }
}
