import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { EvidenceRepository } from '../src/modules/evidence/evidence.repository.js';
import { createEvidenceService } from '../src/modules/evidence/evidence.service.js';

// Independent of Express/MongoDB. No patient identifiers enter exported snapshots.
const [inputPath, snapshotOutput] = process.argv.slice(2);
if (!inputPath) {
  console.error('Usage: npm run evidence:lookup -- <request.json> [new-snapshot.json]');
  process.exitCode = 1;
} else {
  try {
    const repository = await EvidenceRepository.fromEnvironment();
    const result = await createEvidenceService(repository).lookup(JSON.parse(await readFile(inputPath, 'utf8')));
    if (snapshotOutput) {
      if (result.status !== 'complete' || result.results.some((item) =>
        item.retrieval && item.retrieval.mode !== 'live' && item.retrieval.mode !== 'memory_cache')) {
        throw new Error('Snapshot export requires a complete live lookup; existing snapshots cannot be silently re-dated.');
      }
      const snapshot = repository.exportSnapshot();
      if (!snapshot.bundles.length) throw new Error('No reference bundles were retrieved for snapshot export.');
      await writeFile(snapshotOutput, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx' });
    }
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'complete') process.exitCode = 1;
  } catch (error) {
    console.error(error.name === 'ZodError' ? 'Input or snapshot does not satisfy the evidence contract.' : error.message);
    process.exitCode = 1;
  }
}
