const user = { id: 'u1', name: 'Dr. Lab', email: 'lab@example.org', provider: 'local' };
const analysisId = 'analysis:77777777-7777-7777-7777-777777777777';
const profileId = 'profile:77777777-7777-7777-7777-777777777777';
const sim1Id = 'analysis:88888888-8888-8888-8888-888888888888';

export async function mockFe06Api(page) {
  let sims = [];

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe06' }, requestId: 'req-auth' },
      });
      return;
    }

    if (path === '/capabilities') {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            schemaVersion: 'capabilities-1',
            researchOnly: true,
            modules: [
              { id: 'clonalEvolution', available: true },
              { id: 'simulation', available: true },
              { id: 'knowledgeGraph', available: true },
            ],
            unavailable: {},
          },
          requestId: 'req-cap',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { profileId, mutationCount: 2, genomeBuild: 'GRCh38', createdAt: '2026-12-18T10:00:00Z' },
          requestId: 'req-prof',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/status`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            analysisId,
            profileId,
            status: 'COMPLETED',
            successfulCoverage: 1,
            slots: [
              { moduleId: 'clonalEvolution', status: 'COMPLETED' },
              { moduleId: 'knowledgeGraph', status: 'COMPLETED' },
            ],
          },
          requestId: 'req-status',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/summary`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { schemaVersion: '1.0.0', analysisId, profileId, status: 'COMPLETED', modules: [], researchOnly: true },
          requestId: 'req-sum',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/results/clonalEvolution`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            artifactId: 'art-c',
            result: {
              status: 'COMPLETED',
              data: {
                clones: [{ cloneId: 'c1', cellularPrevalence: 0.9, mutationIds: ['m1'], parentCloneId: null, classification: 'TRUNK' }],
              },
            },
          },
          requestId: 'req-clonal',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/simulations` && req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items: sims, limit: 100 }, requestId: 'req-sims' },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/simulations` && req.method() === 'POST') {
      const sim = { analysisId: sim1Id, status: 'COMPLETED', createdAt: '2026-12-18T12:00:00Z', parentAnalysisId: analysisId };
      sims = [sim];
      await route.fulfill({
        status: 202,
        json: { success: true, data: { simulationId: sim1Id, parentAnalysisId: analysisId, run: sim }, requestId: 'req-sim-post' },
      });
      return;
    }

    if (path === `/analyses/${sim1Id}/status`) {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { analysisId: sim1Id, status: 'COMPLETED', slots: [] }, requestId: 'req-sim-st' },
      });
      return;
    }

    if (path === `/analyses/${sim1Id}/results/simulation`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            artifactId: 'art-sim',
            result: {
              status: 'COMPLETED',
              data: {
                simulationId: 'sim-engine-1',
                analysisId: sim1Id,
                researchOnly: true,
                timePoints: [0, 1, 2],
                timeUnit: 'days',
                populationTrajectories: [{ cloneId: 'c1', values: [1, 1.02, 1.04] }],
                populationUnit: 'relative_burden',
                totalTumourBurden: [1, 1.02, 1.04],
              },
            },
          },
          requestId: 'req-sim-res',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/knowledge-graph`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            schemaVersion: '1.0.0',
            nodes: [
              { id: 'gene:BRAF', type: 'Gene', label: 'BRAF' },
              { id: 'mut:1', type: 'Mutation', label: 'BRAF V600E' },
            ],
            edges: [
              { id: 'e1', source: 'mut:1', target: 'gene:BRAF', relationship: 'AFFECTS', supportingEvidenceIds: ['CIViC:101'], provenance: { sources: [] } },
            ],
          },
          requestId: 'req-kg',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/report`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            result: {
              status: 'PARTIALLY_COMPLETED',
              mutationOverview: { mutationCount: 2, genomeBuilds: ['GRCh38'] },
              dataQuality: { acceptedCount: 2, recordCount: 2, rejectedCount: 0 },
              provenance: { sources: [{ database: 'CIViC', url: 'https://civicdb.org/' }] },
            },
            case: { displayLabel: 'Lab Case', cancerType: 'melanoma' },
            readiness: { clinicalEvidence: { status: 'READY' } },
            runStatus: 'COMPLETED',
            moduleStates: [{ module: 'clonalEvolution', status: 'COMPLETED', skipReason: null, reusedFrom: null }],
            researchOnly: true,
            simulation: null,
          },
          requestId: 'req-rep',
        },
      });
      return;
    }

    await route.fulfill({ status: 404, json: { success: false, error: { message: 'Not found: ' + path } } });
  });
}


export async function openTwin(page){
 await mockFe06Api(page);
 await page.addInitScript(()=>sessionStorage.setItem("helix.session","test"));
 await page.goto("/app/analyses/"+analysisId+"/simulator");
 await page.getByLabel("Simulation data source").selectOption("demo");
}
