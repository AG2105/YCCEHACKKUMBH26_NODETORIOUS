import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildHandoverPayload,
  parseStringProteinInfo,
  parseStringLinks,
  parseReactomeMetadata,
} from '../../reference/networks/scripts/build-reference-networks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

const SAMPLE_INFO = [
  '#string_protein_id\tpreferred_name\tprotein_size\tannotation',
  '9606.ENSP00000369497\tBRCA2\t3418\tBreast cancer type 2 susceptibility protein',
  '9606.ENSP00000336701\tRAD51C\t376\tDNA repair protein RAD51 homolog 3',
  '9606.ENSP00000267868\tRAD51\t339\tDNA repair protein RAD51 homolog 1',
].join('\n');

const SAMPLE_LINKS = [
  'protein1 protein2 neighborhood fusion cooccurence coexpression experimental database textmining combined_score',
  '9606.ENSP00000369497 9606.ENSP00000267868 0 0 0 120 990 900 800 999',
  '9606.ENSP00000267868 9606.ENSP00000369497 0 0 0 120 990 900 800 999',
  '9606.ENSP00000336701 9606.ENSP00000267868 0 0 0 100 500 200 100 650',
].join('\n');

const SAMPLE_PATHWAYS = [
  'R-HSA-73894\tDNA Repair\tHomo sapiens',
  'R-HSA-5693571\tHomology Directed Repair\tHomo sapiens',
  'R-MMU-73894\tDNA Repair\tMus musculus',
].join('\n');

const SAMPLE_RELATIONS = [
  'R-HSA-73894\tR-HSA-5693571',
].join('\n');

const SAMPLE_GMT = [
  'Homology Directed Repair\tR-HSA-5693571\tBRCA2\tRAD51C\tRAD51',
  'DNA Repair\tR-HSA-73894\tBRCA2\tRAD51C\tRAD51',
].join('\n');

test('parseStringLinks filters by minCombinedScore and deduplicates undirected edges', () => {
  const idToGene = parseStringProteinInfo(SAMPLE_INFO);
  const { edges } = parseStringLinks(SAMPLE_LINKS, idToGene, 700);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].sourceGene, 'BRCA2');
  assert.equal(edges[0].targetGene, 'RAD51');
  assert.equal(edges[0].combinedScore, 999);
});

test('parseReactomeMetadata filters Homo sapiens and resolves top-level hierarchy', () => {
  const meta = parseReactomeMetadata(SAMPLE_PATHWAYS, SAMPLE_RELATIONS);
  assert.equal(meta.size, 2);
  assert.equal(meta.get('R-HSA-5693571').topLevelPathwayId, 'R-HSA-73894');
  assert.equal(meta.get('R-HSA-5693571').topLevelPathwayName, 'DNA Repair');
});

test('buildHandoverPayload satisfies PathwayNetworkHandover schema required fields', () => {
  const payload = buildHandoverPayload({
    stringInfoText: SAMPLE_INFO,
    stringLinksText: SAMPLE_LINKS,
    reactomePathwaysText: SAMPLE_PATHWAYS,
    reactomeRelationsText: SAMPLE_RELATIONS,
    reactomeGmtText: SAMPLE_GMT,
    minCombinedScore: 700,
  });

  const schema = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'contracts/biological/pathway-network-handover.schema.json'),
      'utf8'
    )
  );

  for (const key of schema.required) {
    assert.ok(Object.hasOwn(payload, key), `missing required key ${key}`);
  }
  assert.equal(payload.edges.length, 1);
  assert.deepEqual(payload.geneToPathways.BRCA2, ['R-HSA-5693571', 'R-HSA-73894']);
});
