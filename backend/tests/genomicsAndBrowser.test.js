import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBiologicalKnowledgeGraph } from '../src/modules/genomics/knowledgeGraph.service.js';
import { createGenomicsRouter } from '../src/modules/genomics/genomics.routes.js';
import { buildGenomeBrowserTracks } from '../src/modules/genome-browser/genomeBrowser.service.js';
import { createGenomeBrowserRouter } from '../src/modules/genome-browser/genomeBrowser.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function loadFixture(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

describe('Biological Knowledge Graph', () => {
  it('assembles Mutation -> Gene -> Protein -> Pathway / Structure edges with accurate stats', () => {
    const annotationResult = loadFixture('contracts/biological/fixtures/variant-annotation.fixture.json');
    const pathwayNetwork = loadFixture('contracts/biological/fixtures/pathway-network-handover.fixture.json');
    const proteinIntel = loadFixture('contracts/biological/fixtures/protein-intelligence.fixture.json');

    const graph = buildBiologicalKnowledgeGraph({
      sampleId: annotationResult.sampleId,
      annotatedMutations: annotationResult.annotatedMutations,
      pathwayNetwork,
      proteins: [proteinIntel],
    });

    expect(graph.stats.nodeCount).toBe(graph.nodes.length);
    expect(graph.stats.edgeCount).toBe(graph.edges.length);
    expect(graph.stats.nodeTypes.Mutation).toBe(3);
    expect(graph.stats.nodeTypes.Structure).toBe(2);

    const relationships = new Set(graph.edges.map((e) => e.data.relationship));
    expect(relationships.has('AFFECTS_GENE')).toBe(true);
    expect(relationships.has('ENCODES_PROTEIN')).toBe(true);
    expect(relationships.has('INTERACTS_WITH')).toBe(true);
    expect(relationships.has('PARTICIPATES_IN')).toBe(true);
    expect(relationships.has('HAS_STRUCTURE')).toBe(true);
  });

  it('POST /api/v1/genomics/knowledge-graph returns Cytoscape.js graph', async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-genomics';
      next();
    });
    app.use('/api/v1/genomics', createGenomicsRouter());

    const res = await request(app)
      .post('/api/v1/genomics/knowledge-graph')
      .send({ sampleId: 'SYNTH_TUMOR_001', annotatedMutations: [] });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.stats.nodeCount).toBe(0);
  });
});

describe('Genome Browser Tracks', () => {
  it('converts annotated mutations to IGV-compatible hg38 tracks and defaultLocus', () => {
    const annotationResult = loadFixture('contracts/biological/fixtures/variant-annotation.fixture.json');
    const tracks = buildGenomeBrowserTracks({
      sampleId: annotationResult.sampleId,
      genomeBuild: 'GRCh38',
      annotatedMutations: annotationResult.annotatedMutations,
    });

    expect(tracks.genomeAssembly).toBe('hg38');
    expect(tracks.tracks).toHaveLength(1);
    expect(tracks.tracks[0].features).toHaveLength(3);
    expect(tracks.tracks[0].features[0].chr).toBe('chr13');
    expect(tracks.tracks[0].features[0].start).toBe(32339649);
    expect(tracks.tracks[0].features[0].severityScore).toBeNull();
    expect(tracks.defaultLocus).toContain('chr13:');
  });

  it('POST /api/v1/genome-browser/tracks returns IGV track config', async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-igv';
      next();
    });
    app.use('/api/v1/genome-browser', createGenomeBrowserRouter());

    const res = await request(app)
      .post('/api/v1/genome-browser/tracks')
      .send({ sampleId: 'SYNTH_TUMOR_001', genomeBuild: 'GRCh37', annotatedMutations: [] });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.genomeAssembly).toBe('hg19');
  });
});
