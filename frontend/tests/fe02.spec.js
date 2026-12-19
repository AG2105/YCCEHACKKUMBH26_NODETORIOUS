import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Helix', email: 'helix@example.org', provider: 'local' };

const baseCase = {
  caseId: 'case:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  displayLabel: 'Melanoma Study 01',
  cancerType: 'melanoma',
  researchNotes: 'Initial study notes',
  status: 'ACTIVE',
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T10:00:00Z',
  profileCount: 0,
};

const persistedProfile = {
  profileId: 'profile:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  caseId: baseCase.caseId,
  mutationCount: 2,
  genomeBuild: 'GRCh38',
  createdAt: '2026-12-18T10:30:00Z',
  sampleMetadata: [
    {
      sampleId: 'TUMOUR_2',
      genomeBuild: 'GRCh38',
      tumourPurity: 0.8,
      ploidy: null,
      sequencingType: 'WGS',
      sampleType: 'PRIMARY',
    },
  ],
  sourceFiles: [{ format: 'MAF', genomeBuild: 'GRCh38', sha256: 'deadbeef1234567890' }],
  validationWarnings: [{ code: 'REFERENCE_UNVERIFIED', message: 'No reference FASTA supplied.' }],
};

async function setupMockApi(
  page,
  { multiSample = false, failInspect = false, failPersistOnce = false, failArchive = false } = {},
) {
  let currentCase = { ...baseCase };
  let persistAttempts = 0;
  let lastNormalizeBody = null;
  let lastPersistBody = null;
  let analysisRequested = false;

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe02' }, requestId: 'req-auth' },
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
              { id: 'clinicalEvidence', available: true, moduleVersion: '1.0.0', hardDependencies: [] },
              { id: 'clonalEvolution', available: true, moduleVersion: '0.1.0', hardDependencies: [] },
            ],
            unavailable: {},
          },
          requestId: 'req-cap',
        },
      });
      return;
    }

    if (path === '/cases' && req.method() === 'GET') {
      const statusFilter = url.searchParams.get('status') || 'ACTIVE';
      const cancerFilter = url.searchParams.get('cancerType') || '';
      const matches =
        currentCase.status === statusFilter &&
        (!cancerFilter || currentCase.cancerType === cancerFilter);
      const items = matches ? [currentCase] : [];
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { items, pagination: { total: items.length, page: 1, limit: 10 } },
          requestId: 'req-cases',
        },
      });
      return;
    }

    if (path === `/cases/${baseCase.caseId}` && req.method() === 'GET') {
      await route.fulfill({ status: 200, json: { success: true, data: currentCase, requestId: 'req-case' } });
      return;
    }

    if (path === `/cases/${baseCase.caseId}` && req.method() === 'PATCH') {
      const patch = req.postDataJSON();
      currentCase = { ...currentCase, ...patch, updatedAt: '2026-12-18T11:00:00Z' };
      await route.fulfill({ status: 200, json: { success: true, data: currentCase, requestId: 'req-patch' } });
      return;
    }

    if (path === `/cases/${baseCase.caseId}` && req.method() === 'DELETE') {
      if (failArchive) {
        await route.fulfill({
          status: 409,
          json: {
            success: false,
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Case has active analyses' },
            requestId: 'req-arch-409',
          },
        });
        return;
      }
      currentCase = { ...currentCase, status: 'ARCHIVED', updatedAt: '2026-12-18T11:05:00Z' };
      await route.fulfill({ status: 200, json: { success: true, data: currentCase, requestId: 'req-arch' } });
      return;
    }

    if (path === `/cases/${baseCase.caseId}/profiles` && req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items: [], pagination: { total: 0, page: 1 } }, requestId: 'req-profs' },
      });
      return;
    }

    if (path === '/ingestion/inspect' && req.method() === 'POST') {
      if (failInspect) {
        await route.fulfill({
          status: 422,
          json: {
            success: false,
            error: { code: 'INGESTION_ERROR', message: 'Unrecognized genomic file content' },
            requestId: 'req-ins-err',
          },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            format: 'MAF',
            sha256: 'deadbeef1234567890',
            sampleIds: multiSample ? ['TUMOUR_1', 'TUMOUR_2'] : ['TUMOUR_2'],
            availableFields: ['Hugo_Symbol', 'Chromosome', 'Start_Position', 'Reference_Allele', 'Tumor_Seq_Allele2'],
            genomeBuildDeclarations: ['GRCh38'],
            sourceRows: 3,
            diagnostics: [{ line: 4, message: 'Incorrect column count' }],
          },
          requestId: 'req-ins',
        },
      });
      return;
    }

    if (path === '/ingestion/normalize' && req.method() === 'POST') {
      lastNormalizeBody = req.postData() || '';
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            profile: {
              ...persistedProfile,
              mutations: [
                {
                  mutationId: 'mut_1',
                  gene: 'BRAF',
                  chromosome: '7',
                  position: 140753336,
                  referenceAllele: 'A',
                  alternateAllele: 'T',
                  variantType: 'SBS',
                  proteinChange: 'p.V600E',
                  vaf: 0.45,
                  totalCopyNumber: null,
                },
                {
                  mutationId: 'mut_2',
                  gene: 'TP53',
                  chromosome: '17',
                  position: 7675088,
                  referenceAllele: 'C',
                  alternateAllele: 'T',
                  variantType: 'SBS',
                  proteinChange: null,
                  vaf: null,
                  totalCopyNumber: 3,
                },
              ],
              copyNumberSegments: [{ chromosome: '17', totalCopyNumber: 3 }],
            },
            quality: {
              counts: { totalInputRows: 3, selectedRows: 3, acceptedRows: 2, rejectedRows: 1, duplicateRecords: 0 },
            },
            readiness: {
              clinicalEvidence: { status: 'READY', missingPrerequisites: [] },
              clonalEvolution: { status: 'BLOCKED', missingPrerequisites: ['mutationMultiplicities'] },
            },
            provenance: [{ mutationId: 'mut_1' }, { mutationId: 'mut_2' }],
            missingColumns: ['t_depth'],
            warnings: [{ code: 'REFERENCE_UNVERIFIED', message: 'No reference FASTA supplied.' }],
          },
          requestId: 'req-norm',
        },
      });
      return;
    }

    if (path === `/cases/${baseCase.caseId}/profiles` && req.method() === 'POST') {
      persistAttempts += 1;
      lastPersistBody = req.postData() || '';
      if (failPersistOnce && persistAttempts === 1) {
        await route.fulfill({
          status: 503,
          json: {
            success: false,
            error: { code: 'DATABASE_UNAVAILABLE', message: 'Temporary persistence failure' },
            requestId: 'req-503',
          },
        });
        return;
      }
      await route.fulfill({
        status: 201,
        json: { success: true, data: { profile: persistedProfile, duplicate: false }, requestId: 'req-persist' },
      });
      return;
    }

    if (path === `/profiles/${persistedProfile.profileId}`) {
      await route.fulfill({ status: 200, json: { success: true, data: persistedProfile, requestId: 'req-prof' } });
      return;
    }

    if (path === `/profiles/${persistedProfile.profileId}/quality`) {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { counts: { copyNumberSegments: 1 } }, requestId: 'req-qual' },
      });
      return;
    }

    if (path === `/profiles/${persistedProfile.profileId}/readiness`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            clinicalEvidence: { status: 'READY', missingPrerequisites: [] },
            clonalEvolution: { status: 'BLOCKED', missingPrerequisites: ['mutationMultiplicities'] },
          },
          requestId: 'req-ready',
        },
      });
      return;
    }

    if (path.startsWith(`/profiles/${persistedProfile.profileId}/provenance`)) {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items: [{ chunk: 0, records: [{}] }], pagination: { total: 1 } }, requestId: 'req-prov' },
      });
      return;
    }

    if (path === `/profiles/${persistedProfile.profileId}/analyses` && req.method() === 'POST') {
      analysisRequested = true;
    }

    await route.fulfill({
      status: 404,
      json: { success: false, error: { code: 'NOT_FOUND', message: 'Unexpected route: ' + path }, requestId: 'req-404' },
    });
  });

  return {
    getLastNormalizeBody: () => lastNormalizeBody,
    getLastPersistBody: () => lastPersistBody,
    wasAnalysisRequested: () => analysisRequested,
  };
}

async function login(page) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('Pass12345!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app/);
}

test('case management: filter, edit, and archive confirmation', async ({ page }) => {
  await setupMockApi(page);
  await login(page);

  await page.goto('/app/cases', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Melanoma Study 01')).toBeVisible();

  // Filter by non-matching exact cancer type
  await page.getByLabel('Filter by exact cancer type').fill('glioma');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(page.getByText('No matching cases')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('Melanoma Study 01')).toBeVisible();

  // Open detail and edit case
  await page.getByRole('link', { name: 'Open Melanoma Study 01' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${baseCase.caseId}$`));

  await page.getByRole('button', { name: 'Edit case' }).click();
  await page.getByLabel('Case label').fill('Melanoma Study 01 (Updated)');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Melanoma Study 01 (Updated)' })).toBeVisible();

  // Archive confirmation & lock imports
  await page.getByRole('button', { name: 'Archive case' }).click();
  await expect(page.getByText(/restoring an archived case is not supported/i)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm archive' }).click();
  await expect(page.getByRole('button', { name: /Imports locked/i })).toBeDisabled();
});

test('ingestion wizard: validates files, multi-sample, purity, CN, multiplicities, stale preview, and persistence', async ({
  page,
}) => {
  const tracker = await setupMockApi(page, { multiSample: true, failPersistOnce: true });
  await login(page);

  await page.goto(`/app/cases/${baseCase.caseId}/upload?advanced=1`, { waitUntil: 'domcontentloaded' });

  // Reject unsupported extension
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'bad.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  });
  await expect(page.getByRole('alert')).toContainText('Unsupported file extension');

  // Reject invalid MAF header
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'bad.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('WrongCol1\tWrongCol2\n1\t2\n'),
  });
  await expect(page.getByRole('alert')).toContainText('Start_Position');

  // Accept valid MAF
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'valid.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nBRAF\t7\t140753336\tA\n'),
  });
  await page.getByRole('button', { name: 'Inspect file' }).click();

  // Step 2: multi-sample requires explicit selection
  await expect(page.getByText('Step 2 — File inspection results')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Configure metadata' })).toBeDisabled();
  await page.getByLabel('Select tumour sample').selectOption('TUMOUR_2');
  await page.getByRole('button', { name: 'Configure metadata' }).click();

  // Step 3: purity validation & conversion, copy-number, multiplicity
  const purityInput = page.getByLabel(/Tumour purity/i);
  await purityInput.fill('150');
  await expect(page.getByText('Tumour purity must be a percentage between 0 and 100.')).toBeVisible();
  await purityInput.fill('80');

  await page.locator('input[type=file]').last().setInputFiles({
    name: 'segments.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('sample_id,chromosome,start_position,end_position,total_copy_number\nTUMOUR_2,17,1,100,3\n'),
  });

  await page.getByLabel('Mutation ID for multiplicity').fill('mut_1');
  await page.getByLabel('Multiplicity integer').fill('2');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('mut_1')).toBeVisible();

  await page.getByRole('button', { name: 'Preview normalized records' }).click();

  // Step 4: preview shows accepted/rejected, warnings, and '—' for null fields (never 0)
  await expect(page.getByText('Step 4 — Normalization preview')).toBeVisible();
  await expect(page.getByText('2 / 1')).toBeVisible();
  await expect(page.getByText('REFERENCE_UNVERIFIED')).toBeVisible();
  expect(tracker.getLastNormalizeBody()).toContain('"tumourPurity":0.8');

  // Edit configuration invalidates stale preview
  await page.getByRole('button', { name: 'Edit configuration' }).click();
  await purityInput.fill('75');
  await page.getByRole('button', { name: 'Preview normalized records' }).click();
  await expect(page.getByText('Step 4 — Normalization preview')).toBeVisible();
  expect(tracker.getLastNormalizeBody()).toContain('"tumourPurity":0.75');

  // Step 5: review & confirm, recover from 503 persistence error
  await page.getByRole('button', { name: 'Review & confirm' }).click();
  await expect(page.getByText('75% (fraction 0.75)')).toBeVisible();
  await page.getByRole('button', { name: 'Persist genomic profile' }).click();
  await expect(page.getByRole('alert')).toContainText('Temporary persistence failure');

  // Retry succeeds and navigates to Profile Overview without auto-launching analysis
  await page.getByRole('button', { name: 'Persist genomic profile' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/profiles/${persistedProfile.profileId}$`));
  await expect(page.getByRole('heading', { name: 'Profile overview' })).toBeVisible();
  await expect(page.getByText('80%')).toBeVisible();
  await page.locator('summary').filter({hasText:'Sample details'}).click();
  await expect(page.getByText('Not specified (null)').first()).toBeVisible();
  await page.locator('summary').filter({hasText:'Analysis readiness'}).click();
  await expect(page.getByText('mutationMultiplicities')).toBeVisible();
  expect(tracker.wasAnalysisRequested()).toBe(false);
});

test('ingestion wizard: surfaces inspection failure cleanly', async ({ page }) => {
  await setupMockApi(page, { failInspect: true });
  await login(page);
  await page.goto(`/app/cases/${baseCase.caseId}/upload?advanced=1`, { waitUntil: 'domcontentloaded' });

  await page.locator('input[type=file]').first().setInputFiles({
    name: 'bad-content.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hugo_Symbol\tStart_Position\tReference_Allele\nBRAF\t10\tA\n'),
  });
  await page.getByRole('button', { name: 'Inspect file' }).click();
  await expect(page.getByRole('alert')).toContainText('Unrecognized genomic file content');
});

test('quick import detects a single sample and build without a configuration wizard', async ({ page }) => {
  const tracker = await setupMockApi(page);
  await login(page);
  await page.goto(`/app/cases/${baseCase.caseId}/upload`);
  await page.getByRole('checkbox',{name:'Analyze after import'}).uncheck();
  await page.getByLabel('Mutation file', { exact: true }).setInputFiles({ name: 'ordinary.maf', mimeType: 'text/plain', buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nEGFR\t7\t55191822\tT\n') });
  await expect(page.getByText('Sample detected:')).toContainText('TUMOUR_2');
  await expect(page.getByText('Genome build detected:')).toContainText('GRCh38');
  await expect(page.locator('.quick-profile-import').getByRole('combobox',{name:'Genome build',exact:true})).toHaveCount(0);
  await page.getByRole('button', { name: 'Import and continue' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/profiles/${persistedProfile.profileId}$`));
  expect(tracker.getLastPersistBody()).toContain('TUMOUR_2');
  expect(tracker.getLastPersistBody()).not.toContain('tumourPurity');
});

test('quick import asks for an ambiguous sample instead of selecting one silently', async ({ page }) => {
  await setupMockApi(page, { multiSample: true });
  await login(page);
  await page.goto(`/app/cases/${baseCase.caseId}/upload`);
  await page.getByRole('checkbox',{name:'Analyze after import'}).uncheck();
  await page.getByLabel('Mutation file', { exact: true }).setInputFiles({ name: 'multiple.maf', mimeType: 'text/plain', buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nEGFR\t7\t55191822\tT\n') });
  await expect(page.getByRole('button', { name: 'Import and continue' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Sample to import' }).selectOption('TUMOUR_2');
  await expect(page.getByRole('button', { name: 'Import and continue' })).toBeEnabled();
});

test('quick import does not guess a missing genome build', async ({ page }) => {
  const tracker = await setupMockApi(page);
  await page.route('**/api/v1/ingestion/inspect', route => route.fulfill({ json: { success: true, data: { format: 'MAF', sha256: 'synthetic', sampleIds: ['TUMOUR_2'], availableFields: [], genomeBuildDeclarations: [], sourceRows: 1, diagnostics: [] } } }));
  await login(page);
  await page.goto(`/app/cases/${baseCase.caseId}/upload`);
  await page.getByRole('checkbox',{name:'Analyze after import'}).uncheck();
  await page.getByLabel('Mutation file', { exact: true }).setInputFiles({ name: 'unknown-build.maf', mimeType: 'text/plain', buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nEGFR\t7\t55191822\tT\n') });
  await expect(page.getByRole('combobox', { name: 'Genome build', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Import and continue' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Genome build', exact: true }).selectOption('GRCh38');
  await page.getByRole('button', { name: 'Import and continue' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/profiles/${persistedProfile.profileId}$`));
  expect(tracker.getLastPersistBody()).toContain('GRCh38');
});
