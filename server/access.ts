/**
 * Checks the token Cloudflare Access adds to each request, so a server route stays closed even if
 * an address is ever left out of the Access application.
 */
export interface AccessConfig {
  /** Host name of the Zero Trust team, without https://. */
  teamDomain: string;
  /** Application audience tags; more than one when several Access applications cover the site. */
  audiences: string[];
}

interface SigningKey extends JsonWebKey {
  kid: string;
}

type KeyLoader = (teamDomain: string, refresh: boolean) => Promise<SigningKey[]>;

const KEY_CACHE_MS = 60 * 60 * 1000;
const MIN_REFRESH_MS = 60 * 1000;
let cached: { teamDomain: string; keys: SigningKey[]; at: number } | undefined;

async function loadKeys(teamDomain: string, refresh: boolean): Promise<SigningKey[]> {
  const maxAge = refresh ? MIN_REFRESH_MS : KEY_CACHE_MS;
  if (cached?.teamDomain === teamDomain && Date.now() - cached.at < maxAge) return cached.keys;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access signing keys answered ${res.status}`);
  const { keys } = (await res.json()) as { keys: SigningKey[] };
  cached = { teamDomain, keys, at: Date.now() };
  return keys;
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJson(value: string): Record<string, unknown> {
  const found: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
  if (typeof found !== 'object' || found === null) throw new Error('Not an object');
  return found as Record<string, unknown>;
}

/** True only for an unexpired token signed by this team for one of these applications. */
export async function isValidAccessToken(
  token: string | null,
  config: AccessConfig,
  getKeys: KeyLoader = loadKeys,
  now = Date.now(),
): Promise<boolean> {
  const parts = token?.split('.') ?? [];
  if (parts.length !== 3) return false;
  const [head, body, signature] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    header = decodeJson(head);
    claims = decodeJson(body);
    signatureBytes = decodeBase64Url(signature);
  } catch {
    return false;
  }

  const seconds = now / 1000;
  const audiences = [claims.aud].flat();
  if (header.alg !== 'RS256') return false;
  if (claims.iss !== `https://${config.teamDomain}`) return false;
  if (!audiences.some((aud) => typeof aud === 'string' && config.audiences.includes(aud))) {
    return false;
  }
  if (typeof claims.exp !== 'number' || claims.exp <= seconds) return false;
  if (typeof claims.nbf === 'number' && claims.nbf > seconds + 60) return false;

  const findKey = (keys: SigningKey[]) => keys.find((key) => key.kid === header.kid);
  // Access rotates its keys, so look once more before turning down an unknown one.
  const jwk =
    findKey(await getKeys(config.teamDomain, false)) ??
    findKey(await getKeys(config.teamDomain, true));
  if (!jwk) return false;

  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
  const signed = new TextEncoder().encode(`${head}.${body}`);
  return crypto.subtle.verify(algorithm.name, key, signatureBytes, signed);
}

export interface AccessEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_DEV_BYPASS?: string;
}

/** Decides whether a request may reach a server route. Missing settings keep the route closed. */
export async function authorize(
  request: { url: string; headers: { get(name: string): string | null } },
  env: AccessEnv,
  getKeys: KeyLoader = loadKeys,
): Promise<'allowed' | 'denied' | 'not-configured'> {
  // Local development has no Access in front. The host check keeps this off any deployed address.
  const host = new URL(request.url).hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (isLocal && env.ACCESS_DEV_BYPASS === 'localhost-only') return 'allowed';

  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim();
  const audiences = (env.ACCESS_AUD ?? '')
    .split(',')
    .map((aud) => aud.trim())
    .filter(Boolean);
  if (!teamDomain || audiences.length === 0) return 'not-configured';

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  return (await isValidAccessToken(token, { teamDomain, audiences }, getKeys))
    ? 'allowed'
    : 'denied';
}
