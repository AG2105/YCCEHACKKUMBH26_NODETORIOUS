import { createHash } from 'node:crypto';

// Conforms to the team's KnowledgeGraph contract. Match details remain in results[].
export function buildEvidenceGraph(results, generatedAt) {
  const nodes = new Map();
  const edges = new Map();
  const sources = new Map();
  const addNode = (id, type, label) => nodes.set(id, { id, type, label });
  const link = (source, target, relationship) => {
    const key = JSON.stringify([source, target, relationship]);
    edges.set(key, { id: `edge:${createHash('sha256').update(key).digest('hex')}`, source, target, relationship });
  };
  for (const result of results) {
    const mutationId = `mutation:${encodeURIComponent(result.mutationId)}`;
    addNode(mutationId, 'Mutation', result.mutationId);
    if (!result.variant) continue;
    const geneId = `gene:symbol:${encodeURIComponent(result.gene)}`;
    addNode(geneId, 'Gene', result.gene);
    link(mutationId, geneId, 'AFFECTS');
    for (const [kind, records] of [['evidence', result.evidence], ['assertion', result.assertions]]) {
      for (const record of records) {
        const recordId = `civic:${kind}:${record.id}`;
        addNode(recordId, 'Evidence', `${kind} ${record.id}: ${record.molecularProfile.name}`);
        link(mutationId, recordId, 'ASSOCIATED_WITH');
        sources.set(recordId, {
          database: 'CIViC', recordId: String(record.id), url: record.url,
          datasetVersion: null, retrievedAt: result.retrieval.retrievedAt,
        });
        if (record.publication) {
          const publicationId = `civic:source:${record.publication.id}`;
          addNode(publicationId, 'Publication', record.publication.title || publicationId);
          link(recordId, publicationId, 'CITES');
        }
        for (const therapy of record.therapies) {
          const therapyId = `civic:therapy:${therapy.id}`;
          addNode(therapyId, 'Drug', therapy.name);
          // Association means the record discusses this therapy, not predicted benefit.
          link(recordId, therapyId, 'ASSOCIATED_WITH');
        }
      }
    }
  }
  return {
    schemaVersion: '1.0.0', nodes: [...nodes.values()], edges: [...edges.values()],
    metadata: {
      graphId: `clinical-evidence:${createHash('sha256').update(JSON.stringify(results.map((r) => r.mutationId))).digest('hex')}`,
      version: '1.0.0', description: 'Clinical evidence associations; inspect record match details before interpretation.',
      provenance: {
        schemaVersion: '1.0.0', sources: [...sources.values()], softwareVersion: '1.0.0',
        notes: [`Generated at ${generatedAt}.`, 'Context-only and complex-profile associations do not establish applicability.'],
      },
    },
  };
}
