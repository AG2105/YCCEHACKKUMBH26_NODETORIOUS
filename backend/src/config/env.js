import { z } from 'zod';
import { ANALYSIS_DEFAULTS } from '../modules/analysis/config.js';

const httpUrl = z.string().url().refine(value => /^https?:\/\//.test(value));
const schema = z.object({
  INGESTION_MAX_FILE_BYTES: z.coerce.number().int().positive().default(33554432),
  INGESTION_MAX_DECOMPRESSED_BYTES: z.coerce.number().int().positive().default(134217728),
  INGESTION_MAX_RECORDS: z.coerce.number().int().positive().default(100000),
  INGESTION_MAX_OUTPUT_BYTES: z.coerce.number().int().positive().default(67108864),
  PERSISTENCE_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(500),
  PROFILE_RECONSTRUCT_MAX_RECORDS: z.coerce.number().int().positive().max(200000).default(100000),
  PROFILE_RECONSTRUCT_MAX_BYTES: z.coerce.number().int().positive().default(134217728),
  ...Object.fromEntries(Object.entries(ANALYSIS_DEFAULTS).map(([k,v])=>[k,z.coerce.number().int().positive().max(k.includes('CONCURRENCY')?4:k.includes('ATTEMPTS')?5:k.includes('REPLAY')?1000:k.includes('MAX_RECORDS')?100000:k.includes('MAX_BYTES')?134217728:k.includes('HEARTBEAT')?60000:600000).default(v)])),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().trim().min(1).regex(/^mongodb(?:\+srv)?:\/\//),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SIGNATURE_ML_ENABLED: z.enum(['true','false']).default('false'),
  SIGNATURE_ML_SERVICE_URL: httpUrl.default('http://localhost:8001'),
  CLONAL_ML_SERVICE_URL: httpUrl.default('http://localhost:8002'),
  ML_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
});

export function validateEnv(input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(issue => issue.path.join('.')))];
    throw new Error(`Invalid environment configuration: ${fields.join(', ')}. Check .env.`);
  }
  if(result.data.ANALYSIS_WORKER_LEASE_MS < result.data.ANALYSIS_WORKER_HEARTBEAT_MS*3)throw new Error('Invalid environment configuration: worker lease must allow at least three heartbeats.');
  return Object.freeze(result.data);
}
