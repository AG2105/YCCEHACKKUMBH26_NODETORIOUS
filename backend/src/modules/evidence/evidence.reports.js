import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { PersistenceError, assertInput } from '../profiles/persistence.errors.js';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

// Detailed reports are sidecars, separate from the frozen ClinicalEvidence contract.
// Chunked compressed data avoids MongoDB's per-document size limit.
export function clinicalReportStore(connection) {
  const reports = connection.collection('clinical_evidence_reports');
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  return {
    async save(analysisId, report, signal) {
      signal?.throwIfAborted();
      const json = Buffer.from(JSON.stringify(report));
      assertInput(json.length <= 33554432, 'Detailed clinical report exceeds supported size', 413, 'UNSUPPORTED_INPUT');
      const encoded = (await gzipAsync(json)).toString('base64'), size = 524288;
      const count = Math.ceil(encoded.length / size);
      signal?.throwIfAborted();
      if (count > 0) {
        const ops = Array.from({ length: count }, (_, ordinal) => ({
          replaceOne: {
            filter: { _id: `${analysisId}:chunk:${ordinal}` },
            replacement: {
              _id: `${analysisId}:chunk:${ordinal}`, analysisId, ordinal,
              payload: encoded.slice(ordinal * size, (ordinal + 1) * size),
            },
            upsert: true,
          },
        }));
        await reports.bulkWrite(ops, { ordered: false });
      }
      signal?.throwIfAborted();
      await reports.replaceOne({ _id: analysisId }, {
        _id: analysisId, profileId: report.profileId, count, sha256: digest(json), createdAt: new Date(),
      }, { upsert: true });
    },
    async read(analysisId) {
      const header = await reports.findOne({ _id: analysisId });
      if (!header) throw new PersistenceError('Detailed clinical report is not available for this run. Start a new analysis.', 404, 'NOT_FOUND');
      const chunks = await reports.find({ analysisId, ordinal: { $gte: 0 } }).sort({ ordinal: 1 }).toArray();
      assertInput(chunks.length === header.count, 'Clinical report failed integrity verification', 500, 'INTERNAL_ERROR');
      const parts = [];
      for (let ordinal = 0; ordinal < header.count; ordinal++) {
        const chunk = chunks[ordinal];
        assertInput(chunk && chunk.ordinal === ordinal && typeof chunk.payload === 'string', 'Clinical report failed integrity verification', 500, 'INTERNAL_ERROR');
        parts.push(chunk.payload);
      }
      const bytes = await gunzipAsync(Buffer.from(parts.join(''), 'base64'), { maxOutputLength: 33554432 });
      assertInput(digest(bytes) === header.sha256, 'Clinical report failed integrity verification', 500, 'INTERNAL_ERROR');
      return JSON.parse(bytes.toString('utf8'));
    },
  };
}
