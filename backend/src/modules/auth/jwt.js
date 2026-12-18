import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signJwt(payload, secret, { expiresInSeconds = 604800, issuer = 'med03', audience = 'med03-api' } = {}) {
  if (!secret || !Number.isSafeInteger(expiresInSeconds) || expiresInSeconds<1 || typeof payload.sub!=='string' || !payload.sub) {
    throw new Error('JWT_SECRET is required to sign tokens.');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({ ...payload, iss:issuer, aud:audience, iat: now, exp: now + expiresInSeconds })
  );
  const signingInput = `${header}.${body}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyJwt(token, secret, {issuer='med03',audience='med03-api'}={}) {
  if (!secret || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, body, sig] = parts;
  const signingInput = `${header}.${body}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const meta=JSON.parse(base64UrlDecode(header));
    if(meta.alg!=='HS256'||meta.typ!=='JWT')return null;
    const decoded = JSON.parse(base64UrlDecode(body));
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(decoded.exp) || decoded.exp <= now || !Number.isSafeInteger(decoded.iat) || decoded.iat>now+30 || typeof decoded.sub!=='string' || !decoded.sub || decoded.iss!==issuer || decoded.aud!==audience) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
