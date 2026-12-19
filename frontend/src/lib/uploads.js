import { upload } from '@vercel/blob/client';
import { api, session } from './api';

let configuration;
async function directUploads() {
  configuration ??= api('/uploads/config').catch(error => {
    configuration = undefined;
    throw error;
  });
  return (await configuration).direct;
}

// Cache by File object so inspection, normalization and import reuse one upload.
const uploaded = new WeakMap();
async function uploadFile(file, signal) {
  const owner = session.get();
  const cached = uploaded.get(file);
  if (cached?.owner === owner && cached.expires > Date.now()) return cached.value;
  const value = (async () => {
    const prepared = await api('/uploads/prepare', {
      method: 'POST', body: { name: file.name, size: file.size }, signal,
    });
    await upload(prepared.pathname, file, {
      access: 'private', handleUploadUrl: `${import.meta.env.VITE_API_BASE_URL || '/api/v1'}/uploads/token`,
      clientPayload: prepared.ticket, headers: { Authorization: `Bearer ${owner}` },
      multipart: true, abortSignal: signal,
    });
    return { ticket: prepared.ticket };
  })();
  uploaded.set(file, { owner, expires: Date.now() + 3000000, value });
  try { return await value; }
  catch (error) { uploaded.delete(file); throw error; }
}

export async function ingestionBody({ file, copyNumberFile, options, signal }) {
  if (await directUploads()) {
    return { file: await uploadFile(file, signal),
      ...(copyNumberFile ? { copyNumber: await uploadFile(copyNumberFile, signal) } : {}),
      options: options ?? {} };
  }
  const form = new FormData();
  form.append('file', file);
  if (copyNumberFile) form.append('copyNumber', copyNumberFile);
  if (options && Object.keys(options).length) form.append('options', JSON.stringify(options));
  return form;
}
