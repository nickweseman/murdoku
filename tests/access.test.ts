import { beforeAll, describe, expect, it } from 'vitest';
import { authorize, isValidAccessToken } from '../server/access.ts';

const config = { teamDomain: 'team.example.com', audiences: ['site-aud', 'preview-aud'] };
const env = { ACCESS_TEAM_DOMAIN: config.teamDomain, ACCESS_AUD: 'site-aud, preview-aud' };
const algorithm = {
  name: 'RSASSA-PKCS1-v1_5',
  hash: 'SHA-256',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
};

let signer: CryptoKeyPair;
let stranger: CryptoKeyPair;
let publicKey: JsonWebKey & { kid: string };
const getKeys = async () => [publicKey];

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

async function makeToken(claims: object = {}, header: object = {}, key = signer.privateKey) {
  const seconds = Math.floor(Date.now() / 1000);
  const body = {
    iss: `https://${config.teamDomain}`,
    aud: ['site-aud'],
    exp: seconds + 600,
    nbf: seconds - 10,
    ...claims,
  };
  const signed = `${encode({ alg: 'RS256', kid: 'key-1', ...header })}.${encode(body)}`;
  const signature = await crypto.subtle.sign(algorithm.name, key, Buffer.from(signed));
  return `${signed}.${Buffer.from(signature).toString('base64url')}`;
}

beforeAll(async () => {
  signer = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  stranger = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  publicKey = { ...(await crypto.subtle.exportKey('jwk', signer.publicKey)), kid: 'key-1' };
});

describe('Access token', () => {
  it('accepts a good token for either application', async () => {
    expect(await isValidAccessToken(await makeToken(), config, getKeys)).toBe(true);
    const preview = await makeToken({ aud: 'preview-aud' });
    expect(await isValidAccessToken(preview, config, getKeys)).toBe(true);
  });

  it.each([
    ['an expired token', { exp: 1000 }, {}],
    ['a token with no expiry', { exp: undefined }, {}],
    ['a token that is not valid yet', { nbf: 9999999999 }, {}],
    ['another application', { aud: ['other'] }, {}],
    ['another team', { iss: 'https://other.example.com' }, {}],
    ['an unsigned algorithm', {}, { alg: 'none' }],
    ['an unknown signing key', {}, { kid: 'key-2' }],
  ])('rejects %s', async (_name, claims, header) => {
    expect(await isValidAccessToken(await makeToken(claims, header), config, getKeys)).toBe(false);
  });

  it('rejects a token signed by someone else', async () => {
    const token = await makeToken({}, {}, stranger.privateKey);
    expect(await isValidAccessToken(token, config, getKeys)).toBe(false);
  });

  it('rejects changed claims, missing tokens and nonsense', async () => {
    const [head, , signature] = (await makeToken()).split('.');
    const forged = encode({
      iss: `https://${config.teamDomain}`,
      aud: 'site-aud',
      exp: 9999999999,
    });
    const nothing = Buffer.from('null').toString('base64url');
    for (const token of [
      `${head}.${forged}.${signature}`,
      `${nothing}.${forged}.${signature}`,
      `${head}.${nothing}.${signature}`,
      null,
      '',
      'abc',
      '%.%.%',
    ]) {
      expect(await isValidAccessToken(token, config, getKeys)).toBe(false);
    }
  });
});

describe('authorize', () => {
  const request = (url: string, token?: string) => ({
    url,
    headers: new Headers(token ? { 'Cf-Access-Jwt-Assertion': token } : {}),
  });

  it('allows a signed-in request and refuses one without a token', async () => {
    const url = 'https://site.example.com/api/health';
    expect(await authorize(request(url, await makeToken()), env, getKeys)).toBe('allowed');
    expect(await authorize(request(url), env, getKeys)).toBe('denied');
  });

  it('stays closed when settings are missing', async () => {
    const signedIn = request('https://site.example.com/api/health', await makeToken());
    expect(await authorize(signedIn, {}, getKeys)).toBe('not-configured');
    expect(await authorize(signedIn, { ...env, ACCESS_AUD: ' , ' }, getKeys)).toBe(
      'not-configured',
    );
  });

  it('skips sign-in only on this computer', async () => {
    const dev = { ...env, ACCESS_DEV_BYPASS: 'localhost-only' };
    expect(await authorize(request('http://localhost:8788/api/health'), dev)).toBe('allowed');
    for (const host of ['site.example.com', 'localhost.example.com']) {
      expect(await authorize(request(`https://${host}/api/health`), dev, getKeys)).toBe('denied');
    }
  });
});
