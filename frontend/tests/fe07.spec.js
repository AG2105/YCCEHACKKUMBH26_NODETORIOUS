import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Viewer', email: 'viewer@example.org', provider: 'local' };
const caseId = 'case:99999999-9999-9999-9999-999999999999';
const profileId = 'profile:99999999-9999-9999-9999-999999999999';

async function mockFe07Api(page, { noStructures = false } = {}) {
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe07' }, requestId: 'req-auth' },
      });
      return;
    }

    if (path === '/capabilities') {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { schemaVersion: 'capabilities-1', researchOnly: true, modules: [], unavailable: {} },
          requestId: 'req-cap',
        },
      });
      return;
    }

    if (path === `/cases/${caseId}`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { caseId, displayLabel: 'Viewer Case', status: 'ACTIVE', createdAt: '2026-12-18T10:00:00Z' },
          requestId: 'req-case',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { profileId, caseId, mutationCount: 1, genomeBuild: 'GRCh38', createdAt: '2026-12-18T10:00:00Z' },
          requestId: 'req-prof',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/mutations`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            items: [
              {
                mutationId: 'mut_braf',
                gene: 'BRAF',
                chromosome: '7',
                position: 140753336,
                referenceAllele: 'A',
                alternateAllele: 'T',
                variantType: 'SBS',
                proteinChange: 'p.V600E',
                vaf: 0.45,
                genomeBuild: 'GRCh38',
              },
            ],
            pagination: { total: 1, page: 1, limit: 25 },
          },
          requestId: 'req-muts',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/genome-browser`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            tracks: [
              {
                contractVersion: '1.0.0',
                sampleId: 'S1',
                genomeBuild: 'GRCh38',
                genomeAssembly: 'hg38',
                defaultLocus: 'chr7:140753000-140754000',
                tracks: [
                  {
                    name: 'Somatic Variants',
                    type: 'variant',
                    format: 'json',
                    features: [
                      {
                        chr: 'chr7',
                        start: 140753335,
                        end: 140753336,
                        name: 'BRAF V600E',
                        mutationId: 'mut_braf',
                        gene: 'BRAF',
                        vaf: 0.45,
                        severityScore: null,
                      },
                    ],
                  },
                ],
              },
            ],
            warnings: ['Coordinates derive from the stored profile; no severity inference.'],
          },
          requestId: 'req-gb',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/proteins`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            contractVersion: '1.0.0',
            geneCount: 1,
            proteins: [
              {
                availability: { uniprot: 'available', rcsb: noStructures ? 'no_mapping' : 'available', alphafold: 'unavailable:HTTP_403' },
                structureInterpretation: 'Reference or predicted wild-type structures; no mutation-specific conformation calculation',
                contractVersion: '1.0.0',
                geneSymbol: 'BRAF',
                uniprotAccession: 'P15056',
                proteinName: 'Serine/threonine-protein kinase B-raf',
                sequenceLength: 766,
                sequence: null,
                domains: [],
                mappedMutations: [
                  {
                    mutationId: 'mut_braf',
                    proteinChange: 'p.V600E',
                    residuePosition: 600,
                    mappingConfidence: 'high',
                    inDomains: ['Protein kinase'],
                  },
                ],
                structures: noStructures
                  ? []
                  : [
                      {
                        source: 'rcsb_pdb',
                        structureId: '4MNE',
                        format: 'mmcif',
                        structureUrl: 'https://files.rcsb.org/download/4MNE.cif',
                        method: 'X-RAY DIFFRACTION',
                        resolutionAngstrom: 2.8,
                        meanPlddt: null,
                        coverageStart: 445,
                        coverageEnd: 723,
                      },
                    ],
              },
            ],
          },
          requestId: 'req-prot',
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

test('FE-07: Mutation Explorer navigates to Genome Browser locus and renders tracks cleanly', async ({ page }) => {
  await mockFe07Api(page);
  await login(page);

  await page.goto(`/app/profiles/${profileId}/mutations`, { waitUntil: 'domcontentloaded' });
  await page.locator('tbody').getByText('BRAF').click();
  await page.getByRole('link', { name: 'View in Genome Browser' }).click();

  await expect(page).toHaveURL(/\/genome\?locus=chr7:140753286-140753386/);
  await expect(page.getByRole('heading', { name: 'Genome Browser' })).toBeVisible();
  await expect(page.getByText('hg38')).toBeVisible();
  await expect(page.getByText('BRAF V600E')).toBeVisible();
  await expect(page.getByText('— (null)')).toBeVisible();
});

test('FE-07: Protein Explorer displays provider availability, experimental metadata, and missing structure state', async ({
  page,
}) => {
  await mockFe07Api(page);
  await login(page);

  await page.goto(`/app/profiles/${profileId}/proteins`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Protein Explorer' })).toBeVisible();
  await expect(page.getByText('alphafold: unavailable:HTTP_403')).toBeVisible();
  await expect(page.getByText('Experimentally determined (RCSB PDB)')).toBeVisible();
  await expect(page.getByText('Verified in coverage')).toBeVisible();

  // Missing structures state
  await page.unroute('**/api/v1/**');
  await mockFe07Api(page, { noStructures: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('No 3D structure available for BRAF')).toBeVisible();
});

test('FE-02 regression: internal navigation unsaved-change guard warns before discarding staged file', async ({ page }) => {
  await mockFe07Api(page);
  await login(page);

  await page.goto(`/app/cases/${caseId}/upload`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'sample.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nBRAF\t7\t140753336\tA\n'),
  });

  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('link', { name: 'Back to case' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${caseId}/upload$`));
});
