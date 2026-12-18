import { describe, it, expect } from 'vitest';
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

describe('reference network builder', () => {
  it('filters by minCombinedScore and deduplicates undirected edges', () => {
    const idToGene = parseStringProteinInfo(SAMPLE_INFO);
    const { edges } = parseStringLinks(SAMPLE_LINKS, idToGene, 700);
    expect(edges).toHaveLength(1);
    expect(edges[0].sourceGene).toBe('BRCA2');
    expect(edges[0].targetGene).toBe('RAD51');
    expect(edges[0].combinedScore).toBe(999);
  });

  it('filters Homo sapiens pathways and resolves top-level hierarchy', () => {
    const meta = parseReactomeMetadata(SAMPLE_PATHWAYS, SAMPLE_RELATIONS);
    expect(meta.size).toBe(2);
    expect(meta.get('R-HSA-5693571').topLevelPathwayId).toBe('R-HSA-73894');
    expect(meta.get('R-HSA-5693571').topLevelPathwayName).toBe('DNA Repair');
  });

  it('satisfies PathwayNetworkHandover schema required fields', () => {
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
      expect(Object.hasOwn(payload, key), `missing required key ${key}`).toBe(true);
    }
    expect(payload.edges).toHaveLength(1);
    expect(payload.geneToPathways.BRCA2).toEqual(['R-HSA-5693571', 'R-HSA-73894']);
  });
});
