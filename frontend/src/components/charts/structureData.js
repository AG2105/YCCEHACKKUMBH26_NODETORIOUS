const MAX_BYTES = 16 * 1024 * 1024;

export async function fetchStructureText(url, signal) {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, credentials: 'omit' });
  if (!response.ok) throw new Error(`Structure source returned HTTP ${response.status}. Retry or use the source download link.`);
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Structure exceeds the 16 MiB viewer limit. Use the source download link.');
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw new Error('Structure exceeds the 16 MiB viewer limit. Use the source download link.');
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(data);
}
