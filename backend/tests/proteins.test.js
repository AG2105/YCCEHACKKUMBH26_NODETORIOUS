import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { UniProtClient } from '../src/integrations/uniprot/uniprotClient.js';
import { PdbClient } from '../src/integrations/pdb/pdbClient.js';
import { AlphaFoldClient } from '../src/integrations/alphafold/alphafoldClient.js';
import { parseProteinChange, mapMutationToProtein } from '../src/modules/proteins/residueMapper.js';
import { ProteinsService } from '../src/modules/proteins/proteins.service.js';
import { createProteinsRouter } from '../src/modules/proteins/proteins.routes.js';

const MOCK_UNIPROT_RESPONSE = {
  results: [
    {
      primaryAccession: 'P03372',
      proteinDescription: {
        recommendedName: { fullName: { value: 'Estrogen receptor' } },
      },
      sequence: {
        length: 10,
        value: 'MTMTLHTKGY',
      },
      features: [
        {
          type: 'Domain',
          description: 'Hormone_recep',
          location: { start: { value: 5 }, end: { value: 10 } },
        },
      ],
      uniProtKBCrossReferences: [
        { database: 'PDB', id: '1ERE' },
      ],
    },
  ],
};

const MOCK_PDB_RESPONSE = {
  exptl: [{ method: 'X-RAY DIFFRACTION' }],
  rcsb_entry_info: { resolution_combined: [3.1] },
};

const MOCK_ALPHAFOLD_RESPONSE = [
  {
    entryId: 'AF-P03372-F1',
    cifUrl: 'https://alphafold.ebi.ac.uk/files/AF-P03372-F1-model_v4.cif',
    latestVersion: 4,
    globalMetricValue: 81.4,
    uniprotStart: 1,
    uniprotEnd: 10,
  },
];

describe('residueMapper', () => {
  it('parses p. notation and maps residue onto domains with high confidence', () => {
    expect(parseProteinChange('p.Y10C')).toEqual({ refAa: 'Y', position: 10, altAa: 'C' });
    expect(parseProteinChange(null)).toBeNull();

    const mapped = mapMutationToProtein(
      { mutationId: 'mut_1', proteinChange: 'p.Y10C' },
      {
        sequenceLength: 10,
        sequence: 'MTMTLHTKGY',
        domains: [{ name: 'Hormone_recep', start: 5, end: 10 }],
      }
    );
    expect(mapped.residuePosition).toBe(10);
    expect(mapped.mappingConfidence).toBe('high');
    expect(mapped.inDomains).toEqual(['Hormone_recep']);
  });

  it('marks unmapped when proteinChange and proteinPosition are missing', () => {
    const mapped = mapMutationToProtein({ mutationId: 'mut_2', proteinChange: null }, null);
    expect(mapped.mappingConfidence).toBe('unmapped');
    expect(mapped.residuePosition).toBeNull();
  });
});

describe('ProteinsService', () => {
  it('combines UniProt, RCSB PDB, and AlphaFold DB into ProteinIntelligenceResult', async () => {
    const uniprotClient = new UniProtClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_UNIPROT_RESPONSE,
      }),
    });
    const pdbClient = new PdbClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_PDB_RESPONSE,
      }),
    });
    const alphafoldClient = new AlphaFoldClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_ALPHAFOLD_RESPONSE,
      }),
    });

    const service = new ProteinsService({ uniprotClient, pdbClient, alphafoldClient });
    const result = await service.getProteinIntelligence('ESR1', [
      { mutationId: 'mut_1', gene: 'ESR1', proteinChange: 'p.Y10C' },
    ]);

    expect(result.uniprotAccession).toBe('P03372');
    expect(result.structures).toHaveLength(2);
    expect(result.structures[0].source).toBe('rcsb_pdb');
    expect(result.structures[1].source).toBe('alphafold');
    expect(result.mappedMutations[0].mappingConfidence).toBe('high');
  });

  it('degrades gracefully when PDB or AlphaFold fails', async () => {
    const uniprotClient = new UniProtClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_UNIPROT_RESPONSE,
      }),
    });
    const pdbClient = new PdbClient({
      fetchImpl: vi.fn().mockRejectedValue(new Error('PDB down')),
    });
    const alphafoldClient = new AlphaFoldClient({
      fetchImpl: vi.fn().mockRejectedValue(new Error('AlphaFold down')),
    });

    const service = new ProteinsService({ uniprotClient, pdbClient, alphafoldClient });
    const result = await service.getProteinIntelligence('ESR1');

    expect(result.uniprotAccession).toBe('P03372');
    expect(result.structures).toEqual([]);
  });
});

describe('Proteins Express router', () => {
  function buildApp() {
    const uniprotClient = new UniProtClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_UNIPROT_RESPONSE,
      }),
    });
    const pdbClient = new PdbClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_PDB_RESPONSE,
      }),
    });
    const alphafoldClient = new AlphaFoldClient({
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => MOCK_ALPHAFOLD_RESPONSE,
      }),
    });
    const service = new ProteinsService({ uniprotClient, pdbClient, alphafoldClient });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-proteins';
      next();
    });
    app.use('/api/v1/proteins', createProteinsRouter({ proteinsService: service }));
    return app;
  }

  it('GET /:geneSymbol returns protein intelligence with optional proteinChange', async () => {
    const res = await request(buildApp()).get('/api/v1/proteins/ESR1?proteinChange=p.Y10C');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.uniprotAccession).toBe('P03372');
    expect(res.body.data.mappedMutations[0].inDomains).toEqual(['Hormone_recep']);
  });

  it('POST /map-mutations maps mutations grouped by gene', async () => {
    const res = await request(buildApp())
      .post('/api/v1/proteins/map-mutations')
      .send({
        mutations: [{ mutationId: 'mut_1', gene: 'ESR1', proteinChange: 'p.Y10C' }],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.geneCount).toBe(1);
    expect(res.body.data.proteins[0].structures).toHaveLength(2);
  });
});
