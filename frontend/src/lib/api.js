const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const TOKEN_KEY = 'helix.session';
export const session = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: token => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}
export async function api(path, { body, method = 'GET', signal } = {}) {
  let response;
  const token = session.get();
  try {
    response = await fetch(`${API}${path}`, {
      method, signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the research server. Check that the backend is running.', 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401 && token) window.dispatchEvent(new Event('helix:expired'));
  if (!response.ok) {
    // Partially useful evidence can accompany a 503; callers may display it.
    const messages = { 401: 'Your email or password is incorrect, or your session has expired.', 409: 'This action conflicts with an existing record. Try signing in if your account already exists.', 413: 'This file is too large for the server.', 429: 'Too many requests. Please wait a moment and try again.' };
    throw new ApiError(payload.error?.message && payload.error.message !== 'Internal server error' ? payload.error.message : messages[response.status] || 'The server could not complete this request. Please try again.', response.status, payload.data);
  }
  return payload.data;
}
export function downloadJson(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}
