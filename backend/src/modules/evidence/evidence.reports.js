import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { PersistenceError, assertInput } from '../profiles/persistence.errors.js';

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
      const encoded = gzipSync(json).toString('base64'), size = 524288;
      const count = Math.ceil(encoded.length / size);
      for (let ordinal = 0; ordinal < count; ordinal++) {
        signal?.throwIfAborted();
        await reports.replaceOne({ _id: `${analysisId}:chunk:${ordinal}` }, {
          _id: `${analysisId}:chunk:${ordinal}`, analysisId, ordinal,
          payload: encoded.slice(ordinal * size, (ordinal + 1) * size),
        }, { upsert: true });
      }
      signal?.throwIfAborted();
      await reports.replaceOne({ _id: analysisId }, {
        _id: analysisId, profileId: report.profileId, count, sha256: digest(json), createdAt: new Date(),
      }, { upsert: true });
    },
    async read(analysisId) {
      const header = await reports.findOne({ _id: analysisId });
      if (!header) throw new PersistenceError('Detailed clinical report is not available for this run. Start a new analysis.', 404, 'NOT_FOUND');
      const parts = [];
      for (let ordinal = 0; ordinal < header.count; ordinal++) {
        const chunk = await reports.findOne({ _id: `${analysisId}:chunk:${ordinal}` });
        assertInput(chunk && typeof chunk.payload === 'string', 'Clinical report failed integrity verification', 500, 'INTERNAL_ERROR');
        parts.push(chunk.payload);
      }
      const bytes = gunzipSync(Buffer.from(parts.join(''), 'base64'), { maxOutputLength: 33554432 });
      assertInput(digest(bytes) === header.sha256, 'Clinical report failed integrity verification', 500, 'INTERNAL_ERROR');
      return JSON.parse(bytes.toString('utf8'));
    },
  };
}
