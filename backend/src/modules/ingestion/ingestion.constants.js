export function ingestionLimits(env = process.env) {
  const read = (key, fallback) => { const value = Number(env[key] ?? fallback); if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${key}`); return value; };
  return { fileBytes: read('INGESTION_MAX_FILE_BYTES', 32 * 1024 * 1024), decompressedBytes: read('INGESTION_MAX_DECOMPRESSED_BYTES', 128 * 1024 * 1024), records: read('INGESTION_MAX_RECORDS', 100000), outputBytes: read('INGESTION_MAX_OUTPUT_BYTES', 64 * 1024 * 1024), diagnostics: 25 };
}
