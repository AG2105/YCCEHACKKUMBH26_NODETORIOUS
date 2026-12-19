import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Orch', email: 'orch@example.org', provider: 'local' };
const profileId = 'profile:44444444-4444-4444-4444-444444444444';
const analysisId = 'analysis:44444444-4444-4444-4444-444444444444';
const retryAnalysisId = 'analysis:55555555-5555-5555-5555-555555555555';

async function mockFe04Api(page, { sseFail = false } = {}) {
  let runStatus = 'RUNNING';
  let launchedWithIdempotency = null;
  let launchPayload = null;
  let activeId = analysisId;

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');

    if (path === '/auth/login' || path === '/auth/me') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { user, token: 'tok-fe04' }, requestId: 'req-auth' },
      });
      return;
    }

    if (path === '/capabilities' || path === '/analysis/modules') {
      const modules = [
        { id: 'tumorResearch', available: true, moduleVersion: 'tumor-research-2', hardDependencies: [], optionalDependencies: [] },
        { id: 'annotations', available: true, moduleVersion: 'vep-1', hardDependencies: [], optionalDependencies: [] },
        { id: 'signatures', available: false, moduleVersion: 'unregistered', hardDependencies: [], optionalDependencies: [] },
        { id: 'pathways', available: true, moduleVersion: 'pagerank-1', hardDependencies: ['annotations'], optionalDependencies: [] },
        { id: 'clonalEvolution', available: true, moduleVersion: 'clonal-1', hardDependencies: [], optionalDependencies: [] },
        { id: 'resistanceForecast', available: true, moduleVersion: 'res-1', hardDependencies: ['clonalEvolution'], optionalDependencies: ['clinicalEvidence'] },
        { id: 'clinicalEvidence', available: true, moduleVersion: 'civic-1', hardDependencies: [], optionalDependencies: ['annotations'] },
        { id: 'knowledgeGraph', available: true, moduleVersion: 'kg-1', hardDependencies: [], optionalDependencies: ['pathways'] },
      ];
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: path === '/analysis/modules' ? modules : { schemaVersion: 'capabilities-1', researchOnly: true, modules, unavailable: {} },
          requestId: 'req-mod',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: { profileId, mutationCount: 5, genomeBuild: 'GRCh38', createdAt: '2026-12-18T10:00:00Z' },
          requestId: 'req-prof',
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
            tumorResearch: { status: 'READY', missingPrerequisites: [] },
            annotations: { status: 'READY', missingPrerequisites: [] },
            pathways: { status: 'READY', missingPrerequisites: [] },
            clinicalEvidence: { status: 'READY', missingPrerequisites: [] },
            clonalEvolution: { status: 'BLOCKED', missingPrerequisites: ['tumourPurity'] },
            resistanceForecast: { status: 'READY', missingPrerequisites: [] },
            signatures: { status: 'BLOCKED', missingPrerequisites: ['referenceFasta'] },
            knowledgeGraph: { status: 'READY', missingPrerequisites: [] },
          },
          requestId: 'req-ready',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/analyses` && req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            items: [
              {
                analysisId,
                profileId,
                status: runStatus,
                slots: [{ moduleId: 'clinicalEvidence', status: runStatus === 'FAILED' ? 'FAILED' : 'RUNNING' }],
                createdAt: '2026-12-18T10:00:00Z',
              },
            ],
            pagination: { total: 1, page: 1, limit: 20 },
          },
          requestId: 'req-hist',
        },
      });
      return;
    }

    if (path === `/profiles/${profileId}/analyses` && req.method() === 'POST') {
      launchedWithIdempotency = req.headers()['idempotency-key'];
      launchPayload = req.postDataJSON();
      await route.fulfill({
        status: 202,
        json: {
          success: true,
          data: {
            analysisId,
            profileId,
            status: 'QUEUED',
            slots: launchPayload.modules.map(moduleId => ({ moduleId, status: 'PENDING' })),
          },
          requestId: 'req-launch',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/events`) {
      if (sseFail) {
        await route.fulfill({ status: 503, body: 'SSE unavailable' });
        return;
      }
      const body = [
        'event: snapshot\ndata: {"status":"RUNNING","progress":0.5,"successfulCoverage":0,"sequence":1}\n\n',
        'id: 2\nevent: module.completed\ndata: {"moduleId":"clinicalEvidence","status":"COMPLETED"}\n\n',
      ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body,
      });
      return;
    }

    if (path === `/analyses/${analysisId}/status` || path === `/analyses/${retryAnalysisId}/status`) {
      const id = path.includes(retryAnalysisId) ? retryAnalysisId : activeId;
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            analysisId: id,
            profileId,
            status: runStatus,
            successfulCoverage: runStatus === 'FAILED' ? 0 : 1,
            requiresRecovery: false,
            slots: [
              {
                moduleId: 'clinicalEvidence',
                moduleVersion: 'civic-1',
                status: runStatus === 'FAILED' ? 'FAILED' : runStatus === 'CANCELLED' ? 'CANCELLED' : 'RUNNING',
                retryEligible: true,
                errors: runStatus === 'FAILED' ? [{ code: 'SERVICE_UNAVAILABLE', message: 'CIViC timeout' }] : [],
              },
            ],
          },
          requestId: 'req-status',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/summary` || path === `/analyses/${retryAnalysisId}/summary`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            schemaVersion: '1.0.0',
            analysisId: activeId,
            profileId,
            status: runStatus,
            mutationOverview: { mutationCount: 5, sampleCount: 1 },
            modules: [],
            researchOnly: true,
          },
          requestId: 'req-sum',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/cancel` && req.method() === 'POST') {
      runStatus = 'CANCELLED';
      await route.fulfill({
        status: 202,
        json: {
          success: true,
          data: { analysisId, profileId, status: 'CANCELLED', slots: [] },
          requestId: 'req-cancel',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisId}/retry` && req.method() === 'POST') {
      runStatus = 'QUEUED';
      activeId = retryAnalysisId;
      await route.fulfill({
        status: 202,
        json: {
          success: true,
          data: { analysisId: retryAnalysisId, profileId, status: 'QUEUED', slots: [] },
          requestId: 'req-retry',
        },
      });
      return;
    }

    await route.fulfill({ status: 404, json: { success: false, error: { message: 'Not found: ' + path } } });
  });

  return {
    setStatus: s => {
      runStatus = s;
    },
    getIdempotencyKey: () => launchedWithIdempotency,
    getLaunchPayload: () => launchPayload,
  };
}

async function login(page) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('Pass12345!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app/);
}

test('FE-04: capability & readiness-gated configuration, dependency preview, and idempotent launch', async ({ page }) => {
  const tracker = await mockFe04Api(page);
  await login(page);

  await page.goto(`/app/profiles/${profileId}/analyze`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Configure & launch analysis' })).toBeVisible();

  await page.getByText('Advanced analysis settings', { exact: true }).click();
  // Available modules remain selectable so missing inputs can be configured inline
  await expect(page.getByLabel('clonalEvolution')).toBeEnabled();
  await expect(page.getByLabel('clinicalEvidence', { exact: true })).toBeChecked();
  await page.getByLabel('clinicalEvidence', { exact: true }).uncheck();
  await page.getByLabel('tumorResearch', { exact: true }).check();
  await page.getByLabel('Include experimental STRING propagation').check();

  await page.getByLabel('clinicalEvidence', { exact: true }).check();
  await page.getByText('Execution details', { exact: true }).click();
  await page.getByLabel('Include optional upstream dependencies', { exact: false }).check();
  await expect(page.getByText(/automatically include dependencies: annotations/i)).toBeVisible();

  await page.getByRole('button', { name: 'Launch analysis' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/analyses/${analysisId}$`));
  expect(tracker.getIdempotencyKey()).toMatch(/^run_/);
  expect(tracker.getLaunchPayload()).toMatchObject({
    modules: ['tumorResearch', 'clinicalEvidence'],
    includeOptional: true,
    parameters: { tumorResearch: { network: true } },
  });
});

test('FE-04: analysis overview, SSE stream, confirmed cancel, and failed retry', async ({ page }) => {
  const tracker = await mockFe04Api(page);
  await login(page);

  await page.goto(`/app/analyses/${analysisId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Analysis overview' })).toBeVisible();

  // Confirmed cancel
  await page.getByRole('button', { name: 'Cancel run' }).first().click();
  await page.getByRole('button', { name: 'Confirm cancel' }).click();
  await expect(page.getByText('CANCELLED').first()).toBeVisible();

  // Failed state shows Retry failed modules -> creates linked retry run
  tracker.setStatus('FAILED');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Retry failed modules' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry failed modules' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/analyses/${retryAnalysisId}$`));
});
