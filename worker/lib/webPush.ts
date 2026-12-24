import type { Env } from '../env';
import { nowIso } from './util';

/**
 * Web Push: pop-ups on a person's own device, even when the site is closed. The message is encrypted for that
 * browser (RFC 8291), so the browser maker's push service only passes it on, and signed with our own key
 * (VAPID, RFC 8292). Built on WebCrypto, with no outside account or library.
 */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };

const utf8 = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;

export function toB64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
export function fromB64url(s: string): Bytes {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The push services browsers really use. The address comes from the browser, so nothing else is ever called. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];
export function isPushEndpoint(value: string): boolean {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      PUSH_HOSTS.some((h) => h.test(u.hostname))
    );
  } catch {
    return false;
  }
}

const EC = (name: 'ECDH' | 'ECDSA') => ({ name, namedCurve: 'P-256' });

async function hkdf(salt: Bytes, key: Bytes, info: Uint8Array, length: number): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: join(info) }, k, length * 8),
  );
}

/** Encrypt a message for one browser. `fixed` is only for checking against the published example. */
export async function encryptPush(
  to: Pick<PushTarget, 'p256dh' | 'auth'>,
  message: string,
  fixed?: { salt: Bytes; keys: CryptoKeyPair },
): Promise<Bytes> {
  const theirs = fromB64url(to.p256dh);
  const keys =
    fixed?.keys ??
    ((await crypto.subtle.generateKey(EC('ECDH'), true, ['deriveBits'])) as unknown as CryptoKeyPair);
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey('raw', theirs, EC('ECDH'), false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey } as any, keys.privateKey, 256),
  );
  const secret = await hkdf(
    fromB64url(to.auth),
    shared,
    join(utf8.encode('WebPush: info\0'), theirs, ours),
    32,
  );
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(salt, secret, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, secret, utf8.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aes,
      join(utf8.encode(message), new Uint8Array([2])),
    ),
  );
  // Header: salt, record size (4096), key length (65), our public key.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

type SigningKey = { publicKey: string; sign: CryptoKey };

/** Our signing key, made once and kept in the database. */
export async function pushKey(env: Env): Promise<SigningKey> {
  const read = () =>
    env.DB.prepare('SELECT public_key, private_jwk FROM push_key WHERE id = 1').first<{
      public_key: string;
      private_jwk: string;
    }>();
  let row = await read();
  if (!row) {
    const pair = (await crypto.subtle.generateKey(EC('ECDSA'), true, [
      'sign',
      'verify',
    ])) as unknown as CryptoKeyPair;
    const pub = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    // Two first requests at once: the first one saved wins and both use it.
    await env.DB.prepare(
      'INSERT OR IGNORE INTO push_key (id, public_key, private_jwk, created_at) VALUES (1, ?, ?, ?)',
    )
      .bind(toB64url(pub), JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)), nowIso())
      .run();
    row = (await read())!;
  }
  return {
    publicKey: row.public_key,
    sign: await crypto.subtle.importKey('jwk', JSON.parse(row.private_jwk), EC('ECDSA'), false, ['sign']),
  };
}

export async function vapidHeader(
  key: SigningKey,
  endpoint: string,
  subject: string,
  now: Date,
): Promise<string> {
  const part = (o: unknown) => toB64url(utf8.encode(JSON.stringify(o)));
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: subject,
  };
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.sign, utf8.encode(text));
  return `vapid t=${text}.${toB64url(new Uint8Array(sig))}, k=${key.publicKey}`;
}

export type PopUp = { title: string; body: string; url: string; tag: string };

/** 'gone' means the browser dropped the subscription and it should be deleted. */
export async function sendPush(
  env: Env,
  key: SigningKey,
  to: PushTarget,
  message: PopUp,
  now = new Date(),
  fetcher: typeof fetch = (i, init) => fetch(i, init),
): Promise<'sent' | 'gone' | 'failed'> {
  if (!isPushEndpoint(to.endpoint)) return 'gone';
  try {
    const res = await fetcher(to.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidHeader(key, to.endpoint, env.APP_URL || 'https://example.com', now),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'normal',
      },
      body: await encryptPush(to, JSON.stringify(message)),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
