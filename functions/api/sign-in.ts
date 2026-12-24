import type { Env } from '../../server/env.ts';

/**
 * Where "Sign in again" leads. The app itself opens from the device, so only an address that always
 * goes to the server makes Access ask for a new sign-in. Afterwards it returns to the app.
 */
export const onRequestGet: PagesFunction<Env> = ({ request }) =>
  new Response(null, {
    status: 302,
    headers: { Location: new URL('/', request.url).href, 'Cache-Control': 'no-store' },
  });
