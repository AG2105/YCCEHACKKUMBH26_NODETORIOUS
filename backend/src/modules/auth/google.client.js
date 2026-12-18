const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

export async function verifyGoogleIdToken(
  idToken,
  { clientId = process.env.GOOGLE_CLIENT_ID, fetchImpl = globalThis.fetch } = {}
) {
  if (!idToken || typeof idToken !== 'string') {
    const err = new Error('Google idToken is required.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const url = `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });

  if (!res.ok) {
    const err = new Error('Invalid Google ID token.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  const payload = await res.json();
  if (clientId && payload.aud !== clientId) {
    const err = new Error('Google token audience mismatch.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  if (payload.email_verified !== 'true' && payload.email_verified !== true) {
    const err = new Error('Google email is not verified.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  return {
    googleId: payload.sub,
    email: String(payload.email).toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    avatarUrl: payload.picture ?? null,
  };
}
