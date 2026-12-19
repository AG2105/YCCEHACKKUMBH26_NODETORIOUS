import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Sci', email: 'sci@example.org', provider: 'local' };
const analysisId = 'analysis:66666666-6666-6666-6666-666666666666';
const profileId = 'profile:66666666-6666-6666-6666-666666666666';

async function mockFe05Api(page) {
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe05' }, requestId: 'req-auth' },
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
              { id: 'signatures', available: false, moduleVersion: 'unregistered' },
              { id: 'pathways', available: true, moduleVersion: 'pagerank-1' },
              { id: 'clonalEvolution', available: true, moduleVersion: 'clonal-1' },
              { id: 'resistanceForecast', available: true, moduleVersion: 'res-1' },
            ],
            unavailable: {},
            signatureGate: 'SIGNATURE_ML_ENABLED requires verified matching FASTA/index',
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
            status: 'PARTIALLY_COMPLETED',
            successfulCoverage: 0.75,
            slots: [
              { moduleId: 'pathways', status: 'COMPLETED' },
              { moduleId: 'clonalEvolution', status: 'COMPLETED' },
              { moduleId: 'resistanceForecast', status: 'COMPLETED' },
              { moduleId: 'signatures', status: 'SKIPPED', skipReason: 'MODULE_UNAVAILABLE' },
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
          data: { schemaVersion: '1.0.0', analysisId, profileId, status: 'PARTIALLY_COMPLETED', modules: [], researchOnly: true },
          requestId: 'req-sum',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/results/pathways`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            artifactId: 'art-path',
            reusedFrom: null,
            result: {
              status: 'COMPLETED',
              data: {
                schemaVersion: '1.0.0',
                analysisId,
                disruptionScore: 0.12,
                metricDefinition: 'PageRank mass',
                pathways: [
                  { pathwayId: 'R-HSA-1', name: 'MAPK signaling', disruptionScore: 0.084, affectedGenes: ['BRAF'] },
                ],
                mutationContributions: [{ mutationId: 'mut_1', gene: 'BRAF', contribution: 0.084 }],
                uncertainty: null,
                graphVersion: 'bounded-live-string-reactome',
                sourceReferences: [{ database: 'Reactome', url: 'https://reactome.org/' }],
                warnings: [{ code: 'REDUCED_NETWORK', message: 'Bounded 25-gene network' }],
              },
              provenance: { sources: [{ database: 'Reactome', url: 'https://reactome.org/' }], notes: [] },
            },
          },
          requestId: 'req-path',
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
            artifactId: 'art-clonal',
            reusedFrom: null,
            result: {
              status: 'COMPLETED',
              data: {
                schemaVersion: '1.0.0',
                analysisId,
                clones: [
                  { cloneId: 'c1', cellularPrevalence: 0.9, exclusivePopulationFraction: null, mutationIds: ['m1'], parentCloneId: null, classification: 'TRUNK', confidence: null },
                  { cloneId: 'c2', cellularPrevalence: 0.35, exclusivePopulationFraction: null, mutationIds: ['m2'], parentCloneId: null, classification: 'BRANCH', confidence: null },
                ],
                reconstructionConfidence: null,
                alternativeTrees: [],
                assumptions: ['Single bulk sample'],
                warnings: [],
              },
              provenance: { sources: [], notes: [] },
            },
          },
          requestId: 'req-clonal',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/results/resistanceForecast`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            artifactId: 'art-res',
            reusedFrom: null,
            result: {
              status: 'COMPLETED',
              data: {
                schemaVersion: '1.0.0',
                analysisId,
                relationships: [
                  { cloneId: 'c1', drugId: 'drug:vemurafenib', status: 'UNKNOWN', score: null, metricDefinition: 'Paired assay ratio', uncertainty: null, supportingEvidenceIds: [] },
                ],
                modelVersion: 'paired-assay-ratio-v1',
                assumptions: ['No matched quantitative assay'],
                warnings: [],
              },
              provenance: { sources: [], notes: [] },
            },
          },
          requestId: 'req-res',
        },
      });
      return;
    }

    await route.fulfill({ status: 404, json: { success: false, error: { message: 'Not found: ' + path } } });
  });
}

async function login(page) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('Pass12345!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app/);
}

test('FE-05: renders gated signatures, pathways, clonal evolution, and unknown-aware resistance', async ({ page }) => {
  await mockFe05Api(page);
  await login(page);

  // Signatures gated
  await page.goto(`/app/analyses/${analysisId}/signatures`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Gated / Disabled')).toBeVisible();
  await expect(page.getByText(/SIGNATURE_ML_ENABLED/)).toBeVisible();

  // Pathways
  await page.goto(`/app/analyses/${analysisId}/pathways`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Pathway Propagation Scores' })).toBeVisible();
  await expect(page.getByText('MAPK signaling')).toBeVisible();
  await expect(page.getByText('REDUCED_NETWORK')).toBeVisible();

  // Evolution with unresolved branch c2 and null exclusive fraction
  await page.goto(`/app/analyses/${analysisId}/evolution`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Tumour Clonal Architecture' })).toBeVisible();
  await expect(page.getByText(/Unresolved ancestry:/)).toBeVisible();
  await expect(page.getByText('— (null)').first()).toBeVisible();

  // Resistance with explicit UNKNOWN (null)
  await page.goto(`/app/analyses/${analysisId}/resistance`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Resistance Radar' })).toBeVisible();
  await expect(page.getByText('drug:vemurafenib', { exact: true })).toBeVisible();
  await expect(page.getByText('— (null)')).toBeVisible();
});


test('canonical signature maps render real charts and reuse saved artifacts with a disabled service', async ({ page }) => {
  await mockFe05Api(page);
  const data = JSON.parse(readFileSync(new URL('../../contracts/fixtures/SignatureResult.valid.json', import.meta.url), 'utf8'));
  data.analysisId = analysisId;
  data.sbs96Spectrum['A[C>A]A'] = 10;
  data.reconstructedSpectrum['A[C>A]A'] = 10;
  data.signatureWeights = [{ signatureId: 'SBS1', weight: 10, unit: 'mutation_count' }];
  data.detectedSignatureIds = ['SBS1'];
  await page.route(`**/analyses/${analysisId}/status`, route => route.fulfill({ json: { success: true, data: { analysisId, profileId, status: 'COMPLETED', slots: [{ moduleId: 'signatures', status: 'COMPLETED' }] } } }));
  let requests = 0;
  await page.route(`**/analyses/${analysisId}/results/signatures`, route => {
    requests++;
    return route.fulfill({ json: { success: true, data: { result: { status: 'COMPLETED', data } } } });
  });
  await login(page);
  await page.goto(`/app/analyses/${analysisId}/signatures`);
  await expect(page.getByRole('heading', { name: 'SBS96 Mutational Signatures' })).toBeVisible();
  await expect(page.locator('.helixa-plot').first().locator('.main-svg').first()).toBeVisible();
  const chart = await page.locator('.helixa-plot').first().evaluate(element => ({ channels: element.data[0].x.length, count: element.data[0].y[0], title: element.layout.xaxis.title.text }));
  expect(chart).toEqual({ channels: 96, count: 10, title: 'Trinucleotide channel' });
  await expect(page.getByText('synthetic-l2', { exact: true })).toBeVisible();
  const initialRequests = requests;
  await page.getByRole('navigation', { name: 'Visualiser sections' }).getByRole('link', { name: 'Knowledge graph', exact: true }).click();
  await page.getByRole('navigation', { name: 'Visualiser sections' }).getByRole('link', { name: 'Mutational signatures', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'SBS96 Mutational Signatures' })).toBeVisible();
  expect(requests).toBe(initialRequests);
  await page.screenshot({ path: '/private/tmp/helixa-signatures-verified.png', fullPage: true, animations: 'disabled' });
});
