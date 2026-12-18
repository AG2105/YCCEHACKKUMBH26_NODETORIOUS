import { requestJson } from '../../clients/http.js';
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

  if(!clientId) { const error=new Error('Google sign-in unavailable');error.status=503;throw error; }
  const url = `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`;
  let payload;try{payload=await requestJson(url,{provider:'google',fetchImpl,timeoutMs:5000,maxBytes:65536,headers:{Accept:'application/json'}});}catch(error){const rejected=[400,401,403].includes(error.status);throw Object.assign(new Error(rejected?'Invalid Google token':'Google verification unavailable'),{status:rejected?401:503});}
  if(payload.aud!==clientId || !['accounts.google.com','https://accounts.google.com'].includes(payload.iss) || !Number.isFinite(Number(payload.exp)) || Number(payload.exp)<=Date.now()/1000 || typeof payload.sub!=='string' || !payload.sub || typeof payload.email!=='string') {
    const error=new Error('Invalid Google ID token');error.status=401;throw error;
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
