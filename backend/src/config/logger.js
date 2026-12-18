import pino from 'pino';

// Allowlisted fields only: never log request bodies, query strings, headers,
// URLs, raw driver errors, genomic records or environment values.
export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  base: undefined,
});
