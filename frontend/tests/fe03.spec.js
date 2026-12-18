import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Explorer', email: 'explorer@example.org', provider: 'local' };
const profileId = 'profile:33333333-3333-3333-3333-333333333333';
const caseId = 'case:33333333-3333-3333-3333-333333333333';

const mutationsPage1 = [
  {
    mutationId: 'mut_braf',
    gene: 'BRAF',
    chromosome: '7',
    position: 140753336,
    referenceAllele: 'A',
    alternateAllele: 'T',
    variantClassification: 'Missense_Mutation',
    variantType: 'SBS',
    proteinChange: 'p.V600E',
    referenceReadCount: 50,
    alternateReadCount: 40,
    totalReadDepth: 90,
    vaf: 0.4444,
    totalCopyNumber: null,
    minorCopyNumber: null,
    genomeBuild: 'GRCh38',
    filters: ['PASS'],
    sourceRecordId: 'file:1:line:2:alt:1',
  },
  {
    mutationId: 'mut_tp53',
    gene: 'TP53',
    chromosome: '17',
    position: 7675088,
    referenceAllele: 'C',
    alternateAllele: 'T',
    variantClassification: 'Missense_Mutation',
    variantType: 'SBS',
    proteinChange: null,
    referenceReadCount: null,
    alternateReadCount: null,
    totalReadDepth: null,
    vaf: null,
    totalCopyNumber: 3,
    minorCopyNumber: 1,
    genomeBuild: 'GRCh38',
    filters: [],
    sourceRecordId: 'file:1:line:3:alt:1',
  },
];

async function mockFe03Api(page) {
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe03' }, requestId: 'req-auth' },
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
              { id: 'clinicalEvidence', available: true, moduleVersion: '1.0.0' },
              { id: 'signatures', available: false, moduleVersion: 'unregistered' },
              { id: 'clonalEvolution', available: true, moduleVersion: '0.1.0' },
            ],
            unavailable: {},
          },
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
          data: { caseId, displayLabel: 'Explorer Case', status: 'ACTIVE', createdAt: '2026-12-18T10:00:00Z' },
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
          data: {
            profileId,
            caseId,
            mutationCount: 2,
            genomeBuild: 'GRCh38',
            createdAt: '2026-12-18T10:00:00Z',
            sampleMetadata: [{ sampleId: 'S1', genomeBuild: 'GRCh38', tumourPurity: null, ploidy: null }],
            sourceFiles: [{ format: 'MAF', genomeBuild: 'GRCh38', sha256: 'abc123def456' }],
            validationWarnings: [{ code: 'REFERENCE_UNVERIFIED', message: 'No reference FASTA supplied.' }],
          },
          requestId: 'req-prof',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/mutations`) {
      const gene = url.searchParams.get('gene');
      const items = gene ? mutationsPage1.filter(m => m.gene === gene) : mutationsPage1;
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { items, pagination: { total: items.length, page: 1, limit: 25 } },
          requestId: 'req-muts',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/quality`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            counts: { totalInputRows: 3, acceptedRows: 2, rejectedRows: 1, duplicateRecords: 0, copyNumberSegments: 1 },
            vafAvailableCount: 1,
            diagnostics: [{ line: 4, message: 'Malformed row' }],
          },
          requestId: 'req-qual',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/readiness`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            clinicalEvidence: { status: 'READY', missingPrerequisites: [] },
            clonalEvolution: { status: 'BLOCKED', missingPrerequisites: ['tumourPurity'] },
            signatures: { status: 'BLOCKED', missingPrerequisites: ['referenceFasta'] },
          },
          requestId: 'req-ready',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/copy-number-segments`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            items: [
              { sampleId: 'S1', chromosome: '17', startPosition: 1, endPosition: 1000, totalCopyNumber: 3, majorCopyNumber: 2, minorCopyNumber: 1 },
            ],
            pagination: { total: 1, page: 1, limit: 25 },
          },
          requestId: 'req-seg',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/provenance`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { items: [{ chunk: 0, records: [{ mutationId: 'mut_braf' }] }], pagination: { total: 1, page: 1 } },
          requestId: 'req-prov',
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

test('FE-03 Mutation Explorer: server filtering, missing values as dash, and detail panel', async ({ page }) => {
  await mockFe03Api(page);
  await login(page);

  await page.goto(`/app/profiles/${profileId}/mutations`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Mutation Explorer' })).toBeVisible();
  await expect(page.getByText('BRAF')).toBeVisible();
  await expect(page.getByText('TP53')).toBeVisible();

  // Click TP53 row to inspect detail drawer (missing VAF renders as Not available (null), not 0)
  await page.getByText('TP53').click();
  await expect(page.getByLabel('Selected mutation details')).toContainText('Not available (null)');

  // Filter by gene BRAF
  await page.getByLabel('Filter by gene').fill('BRAF');
  await expect(page.locator('tbody').getByText('TP53')).toHaveCount(0);
  await expect(page.locator('tbody').getByText('BRAF')).toBeVisible();

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('tbody').getByText('TP53')).toBeVisible();
});

test('FE-03 Data Quality Dashboard: metrics, readiness matrix, segments, and provenance', async ({ page }) => {
  await mockFe03Api(page);
  await login(page);

  await page.goto(`/app/profiles/${profileId}/quality`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Data Quality & Readiness' })).toBeVisible();
  await expect(page.getByText('2 / 3')).toBeVisible();
  await expect(page.getByText('Profile ready')).toBeVisible();
  await expect(page.getByText('Globally disabled')).toBeVisible();
  await expect(page.getByText('tumourPurity')).toBeVisible();
  await expect(page.getByText('1,000')).toBeVisible();
  await expect(page.getByText('abc123def456')).toBeVisible();
});
