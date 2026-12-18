import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringClient } from '../src/integrations/string/stringClient.js';
import { ReactomeClient } from '../src/integrations/reactome/reactomeClient.js';
import { NetworkStore } from '../src/modules/pathways/networkStore.js';
import { PathwaysService } from '../src/modules/pathways/pathways.service.js';
import { createPathwaysRouter } from '../src/modules/pathways/pathways.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function loadHandoverFixture() {
  return JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'contracts/biological/fixtures/pathway-network-handover.fixture.json'),
      'utf8'
    )
  );
}

describe('NetworkStore (offline reference snapshot)', () => {
  it('extracts subnetwork with 1-hop neighbor expansion and score filtering', () => {
    const store = new NetworkStore({ snapshot: loadHandoverFixture() });
    const sub = store.extractSubnetwork(['BRCA2'], { minScore: 950, expandNeighbors: true });

    expect(sub.nodes.map((n) => n.geneSymbol)).toEqual(['BRCA2', 'RAD51']);
    expect(sub.edges).toHaveLength(1);
    expect(sub.edges[0].combinedScore).toBe(999);
    expect(sub.geneToPathways.BRCA2).toContain('R-HSA-5693571');
  });

  it('extracts induced subnetwork without neighbor expansion when expandNeighbors is false', () => {
    const store = new NetworkStore({ snapshot: loadHandoverFixture() });
    const sub = store.extractSubnetwork(['BRCA2', 'ESR1'], { minScore: 700, expandNeighbors: false });

    expect(sub.nodes.map((n) => n.geneSymbol)).toEqual(['BRCA2', 'ESR1']);
    expect(sub.edges).toHaveLength(0);
    expect(sub.pathways.map((p) => p.pathwayId)).toContain('R-HSA-8939211');
  });

  it('returns gene pathways and sorted neighbors', () => {
    const store = new NetworkStore({ snapshot: loadHandoverFixture() });
    const neighbors = store.getGeneNeighbors('BRCA2', 700);
    expect(neighbors[0].geneSymbol).toBe('RAD51');
    expect(neighbors[0].combinedScore).toBe(999);

    const pathways = store.getGenePathways('ESR1');
    expect(pathways).toHaveLength(1);
    expect(pathways[0].name).toBe('ESR-mediated signaling');
  });
});

describe('PathwaysService live fallback', () => {
  it('falls back to live STRING and Reactome clients when offline snapshot is absent', async () => {
    const emptyStore = new NetworkStore({ snapshotPath: '/nonexistent/snapshot.json' });
    const stringFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        {
          preferredName_A: 'BRCA2',
          preferredName_B: 'RAD51',
          stringId_A: '9606.ENSP00000369497',
          stringId_B: '9606.ENSP00000267868',
          score: 0.999,
          escore: 0.99,
          dscore: 0.9,
        },
      ],
    });
    const reactomeFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        { stId: 'R-HSA-5693571', displayName: 'Homology Directed Repair' },
      ],
    });

    const service = new PathwaysService({
      networkStore: emptyStore,
      stringClient: new StringClient({ fetchImpl: stringFetch }),
      reactomeClient: new ReactomeClient({ fetchImpl: reactomeFetch,uniprotClient:{fetchByGeneSymbol:async()=>({uniprotAccession:'P51587'})} }),
    });

    const sub = await service.getSubnetworkForGenes(['BRCA2'], { minScore: 700 });
    expect(sub.datasetVersion).toBe('live-string-reactome-fallback');
    expect(sub.edges).toHaveLength(1);
    expect(sub.edges[0].combinedScore).toBe(999);
    expect(sub.geneToPathways.BRCA2).toEqual(['R-HSA-5693571']);
  });
});

describe('Pathways Express router', () => {
  function buildTestApp() {
    const store = new NetworkStore({ snapshot: loadHandoverFixture() });
    const service = new PathwaysService({ networkStore: store, reactomeClient: { fetchPathwayById: vi.fn(async () => null) } });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-pathways';
      next();
    });
    app.use('/api/v1/pathways', createPathwaysRouter({ pathwaysService: service }));
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ success: false, error: { message: err.message } });
    });
    return app;
  }

  it('POST /subnetwork returns PathwayNetworkHandover payload', async () => {
    const res = await request(buildTestApp())
      .post('/api/v1/pathways/subnetwork')
      .send({ genes: ['BRCA2'], minScore: 700, expandNeighbors: true });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.edges.length).toBeGreaterThanOrEqual(2);
  });

  it('GET /genes/:geneSymbol returns pathways and neighbors', async () => {
    const res = await request(buildTestApp()).get('/api/v1/pathways/genes/BRCA2');
    expect(res.status).toBe(200);
    expect(res.body.data.geneSymbol).toBe('BRCA2');
    expect(res.body.data.pathways.length).toBeGreaterThan(0);
    expect(res.body.data.neighbors.length).toBeGreaterThan(0);
  });

  it('GET /manifest returns loaded snapshot metadata', async () => {
    const res = await request(buildTestApp()).get('/api/v1/pathways/manifest');
    expect(res.status).toBe(200);
    expect(res.body.data.loaded).toBe(true);
    expect(res.body.data.counts.nodes).toBe(4);
  });

  it('GET /:pathwayId returns pathway details or 404', async () => {
    const app = buildTestApp();
    const okRes = await request(app).get('/api/v1/pathways/R-HSA-73894');
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.name).toBe('DNA Repair');

    const missingRes = await request(app).get('/api/v1/pathways/R-HSA-0000000');
    expect(missingRes.status).toBe(404);
  });

  it('POST /subnetwork rejects empty genes array with 400', async () => {
    const res = await request(buildTestApp())
      .post('/api/v1/pathways/subnetwork')
      .send({ genes: [] });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
