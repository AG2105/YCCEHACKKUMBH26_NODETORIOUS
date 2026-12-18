import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

const PAIRS = [
  {
    name: 'NormalizedMutationProfile',
    schema: 'contracts/normalized-mutation-profile.schema.json',
    fixture: 'contracts/biological/fixtures/sample-mutation-profile.fixture.json',
  },
  {
    name: 'VariantAnnotationResult',
    schema: 'contracts/biological/variant-annotation.schema.json',
    fixture: 'contracts/biological/fixtures/variant-annotation.fixture.json',
  },
  {
    name: 'PathwayNetworkHandover',
    schema: 'contracts/biological/pathway-network-handover.schema.json',
    fixture: 'contracts/biological/fixtures/pathway-network-handover.fixture.json',
  },
  {
    name: 'ProteinIntelligenceResult',
    schema: 'contracts/biological/protein-intelligence.schema.json',
    fixture: 'contracts/biological/fixtures/protein-intelligence.fixture.json',
  },
  {
    name: 'BiologicalKnowledgeGraph',
    schema: 'contracts/biological/biological-knowledge-graph.schema.json',
    fixture: 'contracts/biological/fixtures/biological-knowledge-graph.fixture.json',
  },
  {
    name: 'GenomeBrowserTracks',
    schema: 'contracts/biological/genome-browser-tracks.schema.json',
    fixture: 'contracts/biological/fixtures/genome-browser-tracks.fixture.json',
  },
];

for (const pair of PAIRS) {
  test(`${pair.name}: schema and fixture are valid JSON with required top-level fields`, () => {
    const schema = readJson(pair.schema);
    const fixture = readJson(pair.fixture);

    assert.equal(typeof schema, 'object');
    assert.ok(Array.isArray(schema.required), `${pair.schema} missing required array`);

    for (const key of schema.required) {
      assert.ok(
        Object.hasOwn(fixture, key),
        `${pair.fixture} missing required key "${key}"`
      );
    }
  });
}

test('BiologicalKnowledgeGraph fixture stats match nodes and edges counts', () => {
  const graph = readJson('contracts/biological/fixtures/biological-knowledge-graph.fixture.json');
  assert.equal(graph.stats.nodeCount, graph.nodes.length);
  assert.equal(graph.stats.edgeCount, graph.edges.length);
});

test('VariantAnnotationResult fixture summary matches annotatedMutations count', () => {
  const result = readJson('contracts/biological/fixtures/variant-annotation.fixture.json');
  assert.equal(result.summary.totalMutations, result.annotatedMutations.length);
});
