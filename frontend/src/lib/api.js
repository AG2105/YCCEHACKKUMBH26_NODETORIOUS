const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const TOKEN_KEY = 'helix.session';

export const session = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: token => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(message, status, data, { code = null, requestId = null, details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export async function api(path, { body, method = 'GET', signal, schema, headers: extraHeaders } = {}) {
  let response;
  const token = session.get();
  try {
    response = await fetch(`${API}${path}`, {
      method,
      signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the research server. Check that the backend is running.', 0);
  }

  if (response.status === 204) {
    if (response.status === 401 && token) window.dispatchEvent(new Event('helix:expired'));
    return null;
  }

  const text = await response.text().catch(() => '');
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = {};
    }
  }

  const requestId = payload.requestId || response.headers.get('X-Request-ID') || null;
  if (response.status === 401 && token) window.dispatchEvent(new Event('helix:expired'));

  if (!response.ok) {
    // Partially useful evidence can accompany a 503; callers may display it.
    const messages = {
      401: 'Your email or password is incorrect, or your session has expired.',
      403: 'You do not have permission to access this resource.',
      404: 'The requested research resource was not found or is inaccessible.',
      409: 'This action conflicts with an existing record. Try signing in if your account already exists.',
      413: 'This file or payload is too large for the server.',
      429: 'Too many requests. Please wait a moment and try again.',
    };
    const message =
      payload.error?.message && payload.error.message !== 'Internal server error'
        ? payload.error.message
        : messages[response.status] || 'The server could not complete this request. Please try again.';
    throw new ApiError(message, response.status, payload.data, {
      code: payload.error?.code || null,
      requestId,
      details: payload.error?.details || null,
    });
  }

  const data = payload.data !== undefined ? payload.data : null;
  if (schema) {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw new ApiError('The server returned an unexpected response format.', 502, data, {
        code: 'CONTRACT_MISMATCH',
        requestId,
        details: parsed.error.issues,
      });
    }
    return parsed.data;
  }
  return data;
}

export function downloadJson(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
