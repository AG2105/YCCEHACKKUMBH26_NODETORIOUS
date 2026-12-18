import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const userA = { id: 'user-a', name: 'Dr. Alice', email: 'alice@example.org', provider: 'local' };
const userB = { id: 'user-b', name: 'Dr. Bob', email: 'bob@example.org', provider: 'local' };

const caseA = {
  caseId: 'case:11111111-1111-1111-1111-111111111111',
  displayLabel: 'Melanoma Cohort A',
  cancerType: 'melanoma',
  status: 'ACTIVE',
  createdAt: '2026-12-18T10:00:00Z',
};

const caseB = {
  caseId: 'case:22222222-2222-2222-2222-222222222222',
  displayLabel: 'Glioma Cohort B',
  cancerType: 'glioblastoma',
  status: 'ACTIVE',
  createdAt: '2026-12-18T11:00:00Z',
};

const profileA = {
  profileId: 'profile:11111111-1111-1111-1111-111111111111',
  caseId: caseA.caseId,
  mutationCount: 4,
  genomeBuild: 'GRCh38',
  createdAt: '2026-12-18T10:05:00Z',
};

const analysisA = {
  analysisId: 'analysis:11111111-1111-1111-1111-111111111111',
  profileId: profileA.profileId,
  caseId: caseA.caseId,
  status: 'COMPLETED',
  successfulCoverage: 1,
  createdAt: '2026-12-18T10:10:00Z',
  slots: [
    { moduleId: 'clinicalEvidence', status: 'COMPLETED', skipReason: null, errors: [], warnings: [] },
    { moduleId: 'pathways', status: 'NOT_REQUESTED', skipReason: 'NOT_REQUESTED', errors: [], warnings: [] },
  ],
};

const capabilitiesPayload = {
  schemaVersion: 'capabilities-1',
  researchOnly: true,
  modules: [
    { id: 'annotations', available: true, moduleVersion: '1.0.0', hardDependencies: [] },
    { id: 'signatures', available: false, moduleVersion: 'unregistered', hardDependencies: [] },
    { id: 'pathways', available: true, moduleVersion: '1.0.0', hardDependencies: ['annotations'] },
    { id: 'clonalEvolution', available: true, moduleVersion: '0.1.0', hardDependencies: [] },
    { id: 'resistanceForecast', available: true, moduleVersion: '0.1.0', hardDependencies: ['clonalEvolution'] },
    { id: 'simulation', available: true, moduleVersion: '0.1.0', hardDependencies: ['clonalEvolution', 'resistanceForecast'] },
    { id: 'clinicalEvidence', available: true, moduleVersion: '1.0.0', hardDependencies: [] },
    { id: 'knowledgeGraph', available: true, moduleVersion: '1.0.0', hardDependencies: [] },
    { id: 'prediction', available: false, moduleVersion: 'unregistered', hardDependencies: ['signatures', 'pathways'] },
    { id: 'explainability', available: false, moduleVersion: 'unregistered', hardDependencies: ['prediction'] },
    { id: 'cohortComparison', available: false, moduleVersion: 'unregistered', hardDependencies: ['signatures'] },
  ],
  unavailable: {
    prediction: 'No integrated compatible signature/pathway prediction adapter',
    explainability: 'No integrated explanation adapter for the canonical prediction task',
    cohortComparison: 'No indexed compatible cohort',
    literature: 'No integrated discovery service',
    clinicalTrials: 'No integrated trial discovery service',
    counterfactuals: 'Derived-profile lifecycle not implemented',
  },
  signatureGate: 'SIGNATURE_ML_ENABLED requires verified matching FASTA/index and COSMIC matrix',
};

const evidenceRecord = {
  id: 202,
  mutationId: 'mut_braf',
  url: 'https://civicdb.org/evidence/202',
  evidenceType: 'PREDICTIVE',
  evidenceLevel: 'A',
  evidenceDirection: 'SUPPORTS',
  significance: 'SENSITIVITYRESPONSE',
  description: 'BRAF V600E synthetic evidence record for FE-01 tests.',
  disease: { name: 'Melanoma' },
  therapies: [{ name: 'Vemurafenib' }],
  match: { directlyApplicable: true, reasons: [] },
  publication: { pmid: '999', title: 'Synthetic BRAF study', url: 'https://example.org/braf' },
};

const clinicalReport = {
  profileId: profileA.profileId,
  caseId: caseA.caseId,
  status: 'complete',
  generatedAt: '2026-12-18T10:12:00Z',
  unresolved: [],
  results: [
    {
      mutationId: 'mut_braf',
      gene: 'BRAF',
      variant: { name: 'V600E' },
      status: 'matched',
      evidence: [evidenceRecord],
      assertions: [],
      warnings: [],
    },
  ],
  clinicalEvidence: [evidenceRecord],
  graph: { nodes: [{ id: 'n1' }], edges: [] },
};

async function setupMockBackend(page, { failCases = false, expireNext = false } = {}) {
  let currentUser = userA;
  let casesForA = [caseA];
  let profilesForA = [profileA];

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const authHeader = req.headers()['authorization'] || '';

    if (expireNext && path !== '/auth/login') {
      await route.fulfill({
        status: 401,
        json: { success: false, error: { code: 'UNAUTHORIZED', message: 'Session expired' }, requestId: 'req-401' },
      });
      return;
    }

    if (path === '/auth/login') {
      const body = req.postDataJSON();
      currentUser = body.email === userB.email ? userB : userA;
      const token = currentUser.id === 'user-b' ? 'token-b' : 'token-a';
      await route.fulfill({ status: 200, json: { success: true, data: { user: currentUser, token }, requestId: 'req-login' } });
      return;
    }

    if (path === '/auth/me') {
      const u = authHeader.includes('token-b') ? userB : userA;
      await route.fulfill({ status: 200, json: { success: true, data: { user: u }, requestId: 'req-me' } });
      return;
    }

    if (path === '/capabilities') {
      await route.fulfill({ status: 200, json: { success: true, data: capabilitiesPayload, requestId: 'req-cap' } });
      return;
    }

    if (path === '/cases' && req.method() === 'GET') {
      if (failCases) {
        await route.fulfill({
          status: 503,
          json: { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Database unavailable' }, requestId: 'req-503' },
        });
        return;
      }
      const items = authHeader.includes('token-b') ? [caseB] : casesForA;
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items, pagination: { total: items.length, page: 1, limit: 10 } }, requestId: 'req-cases' },
      });
      return;
    }

    if (path === '/cases' && req.method() === 'POST') {
      const body = req.postDataJSON();
      const created = { ...caseA, caseId: 'case:33333333-3333-3333-3333-333333333333', ...body };
      casesForA = [created, ...casesForA];
      await route.fulfill({ status: 201, json: { success: true, data: created, requestId: 'req-case-create' } });
      return;
    }

    if (path === `/cases/${caseA.caseId}`) {
      await route.fulfill({ status: 200, json: { success: true, data: caseA, requestId: 'req-case-detail' } });
      return;
    }

    if (path === `/cases/${caseA.caseId}/profiles` && req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items: profilesForA, pagination: { total: profilesForA.length, page: 1 } }, requestId: 'req-profiles' },
      });
      return;
    }

    if (path === '/ingestion/inspect' && req.method() === 'POST') {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            format: 'MAF',
            sha256: 'abc123',
            sampleIds: ['SAMPLE_A'],
            availableFields: ['Hugo_Symbol', 'Chromosome', 'Start_Position', 'Reference_Allele'],
            genomeBuildDeclarations: ['GRCh38'],
            sourceRows: 1,
            diagnostics: [],
          },
          requestId: 'req-inspect',
        },
      });
      return;
    }

    if (path === '/ingestion/normalize' && req.method() === 'POST') {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            profile: {
              ...profileA,
              sampleMetadata: [{ sampleId: 'SAMPLE_A', genomeBuild: 'GRCh38' }],
              mutations: [
                {
                  mutationId: 'mut_braf',
                  gene: 'BRAF',
                  chromosome: '7',
                  position: 140753336,
                  referenceAllele: 'A',
                  alternateAllele: 'T',
                  variantType: 'SBS',
                  proteinChange: 'p.V600E',
                  vaf: 0.42,
                  totalCopyNumber: null,
                },
              ],
              copyNumberSegments: [],
            },
            quality: { counts: { totalInputRows: 1, selectedRows: 1, acceptedRows: 1, rejectedRows: 0, duplicateRecords: 0 } },
            readiness: { clinicalEvidence: { status: 'READY', missingPrerequisites: [] } },
            provenance: [],
            missingColumns: [],
            warnings: [],
          },
          requestId: 'req-normalize',
        },
      });
      return;
    }

    if (path === `/cases/${caseA.caseId}/profiles` && req.method() === 'POST') {
      await route.fulfill({
        status: 201,
        json: { success: true, data: { profile: profileA, duplicate: false }, requestId: 'req-upload' },
      });
      return;
    }

    if (path === `/profiles/${profileA.profileId}`) {
      await route.fulfill({ status: 200, json: { success: true, data: profileA, requestId: 'req-profile' } });
      return;
    }

    if (path === `/profiles/${profileA.profileId}/analyses` && req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: { success: true, data: { items: [analysisA], pagination: { total: 1, page: 1 } }, requestId: 'req-analyses' },
      });
      return;
    }

    if (path === `/profiles/${profileA.profileId}/analyses` && req.method() === 'POST') {
      await route.fulfill({ status: 202, json: { success: true, data: analysisA, requestId: 'req-launch' } });
      return;
    }

    if (path === `/analyses/${analysisA.analysisId}/status`) {
      await route.fulfill({ status: 200, json: { success: true, data: analysisA, requestId: 'req-status' } });
      return;
    }

    if (path === `/analyses/${analysisA.analysisId}/summary`) {
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            schemaVersion: '1.0.0',
            analysisId: analysisA.analysisId,
            profileId: profileA.profileId,
            status: 'COMPLETED',
            modules: [],
            researchOnly: true,
          },
          requestId: 'req-summary',
        },
      });
      return;
    }

    if (path === `/analyses/${analysisA.analysisId}/clinical-evidence`) {
      await route.fulfill({ status: 200, json: { success: true, data: clinicalReport, requestId: 'req-ev' } });
      return;
    }

    await route.fulfill({
      status: 404,
      json: { success: false, error: { code: 'NOT_FOUND', message: 'Not found: ' + path }, requestId: 'req-404' },
    });
  });
}

async function loginAs(page, email) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('SyntheticPass123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app/);
}

test('redirects protected nested routes to login and returns after auth', async ({ page }) => {
  await setupMockBackend(page);
  await page.goto(`/app/cases/${caseA.caseId}`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email address').fill(userA.email);
  await page.getByLabel('Password', { exact: true }).fill('SyntheticPass123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${caseA.caseId}`));
  await expect(page.getByRole('heading', { name: caseA.displayLabel })).toBeVisible();
});

test('navigates end-to-end through /app cases, upload, profile, and clinical evidence', async ({ page }) => {
  await setupMockBackend(page);
  await loginAs(page, userA.email);
  await expect(page).toHaveTitle(/Dashboard · Helix/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome back');

  await page.getByRole('link', { name: 'Research Cases' }).click();
  await expect(page).toHaveURL(/\/app\/cases$/);
  await expect(page).toHaveTitle(/Research Cases · Helix/);

  await page.getByRole('link', { name: `Open ${caseA.displayLabel}` }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${caseA.caseId}$`));

  await page.getByRole('link', { name: 'Upload mutation profile' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${caseA.caseId}/upload$`));
  await page.locator('input[type=file]').setInputFiles({
    name: 'sample.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nBRAF\t7\t140753336\tA\n'),
  });
  await page.getByRole('button', { name: 'Inspect file' }).click();
  await page.getByRole('button', { name: 'Configure metadata' }).click();
  await page.getByRole('button', { name: 'Preview normalized records' }).click();
  await page.getByRole('button', { name: 'Review & confirm' }).click();
  await page.getByRole('button', { name: 'Persist genomic profile' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/profiles/${profileA.profileId}$`));

  await page.getByRole('button', { name: 'Run clinical pipeline' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/analyses/${analysisA.analysisId}/evidence$`));
  await expect(page.getByRole('heading', { name: 'Vemurafenib', exact: true })).toBeVisible();
});

test('enforces capability-driven states for gated, pending, and unavailable modules', async ({ page }) => {
  await setupMockBackend(page);
  await loginAs(page, userA.email);

  // Gated module: signatures
  await page.goto(`/app/analyses/${analysisA.analysisId}/signatures`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Gated / Disabled')).toBeVisible();

  // Implemented FE-05 module with NOT_REQUESTED slot in analysisA: pathways
  await page.goto(`/app/analyses/${analysisA.analysisId}/pathways`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/was not requested in this analysis run/i)).toBeVisible();

  // Unregistered/deferred capability: predictions
  await page.goto(`/app/analyses/${analysisA.analysisId}/predictions`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Not registered on worker')).toBeVisible();

  // Settings page shows live capabilities
  await page.goto('/app/settings', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Backend capability manifest' })).toBeVisible();
  await expect(page.getByText('clinicalEvidence')).toBeVisible();
});

test('isolates query cache across accounts on sign-out and handles 401/503 errors', async ({ page }) => {
  await setupMockBackend(page);
  await loginAs(page, userA.email);
  await expect(page.getByText(caseA.displayLabel)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/login/);

  await loginAs(page, userB.email);
  await expect(page.getByText(caseB.displayLabel)).toBeVisible();
  await expect(page.getByText(caseA.displayLabel)).toHaveCount(0);
});

test('surfaces API error state with requestId and supports responsive sidebar', async ({ page }) => {
  await setupMockBackend(page, { failCases: true });
  await loginAs(page, userA.email);
  await expect(page.getByRole('alert')).toContainText('Database unavailable');
  await expect(page.getByText('Request ID: req-503')).toBeVisible();

  // Responsive mobile drawer without horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('redirects to login on expired 401 session', async ({ page }) => {
  await setupMockBackend(page);
  await loginAs(page, userA.email);

  await page.unroute('**/api/v1/**');
  await setupMockBackend(page, { expireNext: true });
  await page.goto('/app/cases', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login/);
});

test('live twin loads real contract shapes and submits a scenario without demo fallback',async({page})=>{
  test.setTimeout(90000)
  await setupMockBackend(page)
  await loginAs(page,userA.email)
  const root='/app/analyses/'+analysisA.analysisId+'/simulator'
  await page.route('**/api/v1/**',route=>{
    const req=route.request()
    const path=decodeURIComponent(new URL(req.url()).pathname)
    const send=data=>route.fulfill({json:{success:true,data}})
    if(path.endsWith('/results'))return send({items:[{moduleId:'clonalEvolution'}]})
    if(path.endsWith('/results/clonalEvolution'))return send({result:{data:{clones:[
      {cloneId:'lineage',exclusivePopulationFraction:.8,cellularPrevalence:.8,mutationIds:['m1']}
    ]}}})
    if(path.endsWith('/mutations'))return send({items:[{mutationId:'m1',gene:'BRAF',vaf:.2}],pagination:{total:1}})
    if(path.endsWith('/simulations') && req.method()==='GET')return send({items:[]});
    if(path.endsWith('/simulations')){
      expect(req.postDataJSON().configuration.scenarioConfiguration.netGrowthRatesPerDay.lineage).toBe(.02)
      return send({simulationId:'child'})
    }
    if(path.endsWith('/child/status'))return send({status:'COMPLETED'})
    if(path.endsWith('/child/results/simulation'))return send({result:{data:{analysisId:'child',timePoints:[0,30],timeUnit:'days',
      populationUnit:'relative_burden',totalTumourBurden:[.8,.5],populationTrajectories:[{cloneId:'lineage',values:[.8,.5]}]}}})
    return route.fallback()
  })
  await page.goto(root)
  await expect(page.getByText(/LIVE ANALYSIS/)).toBeVisible({timeout:20000})
  await page.locator('.tt-clone button').first().click()
  await expect(page.locator('.tt-table')).toContainText('BRAF')
  await page.getByText('Configure hypothetical treatment').click()
  await page.locator('.tt-plan input[name=name]').fill('Switch')
  await page.getByLabel('drug',{exact:true}).fill('A')
  await page.locator('input[name=g0]').fill('0.02')
  await page.locator('input[name=d0-0]').fill('0.05')
  await page.getByText('Run simulation',{exact:true}).click()
  await expect(page.locator('.tt-caption')).toContainText('Switch',{timeout:15000})
  await expect(page.getByRole('navigation',{name:'Analysis sections'}).getByText('Digital Twin',{exact:true})).toHaveCount(0)
  await expect(page.locator('.tt').first()).toHaveCSS('color-scheme','light')
  await page.screenshot({path:'test-results/integrated-simulator.png',fullPage:true})
  await page.route('**/results?limit=50',route=>route.fulfill({json:{success:true,data:{items:[]}}}))
  await page.reload()
  await expect(page.getByText(/no completed clonal/)).toBeVisible({timeout:20000})
  await expect(page.locator('.tt-view')).toHaveCount(0)
})

test('blue workspace and searchable setup retain the current profile context',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await setupMockBackend(page);await loginAs(page,userA.email);
 await expect(page.locator('.helixa-console')).toBeVisible();
 await page.screenshot({path:'/private/tmp/helixa-console-dashboard.png',fullPage:true,animations:'disabled'});
 await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
 await expect(page.getByRole('button',{name:'Expand sidebar',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Expand sidebar',exact:true}).click();
 await page.goto(`/app/profiles/${profileA.profileId}`,{waitUntil:'domcontentloaded'});
 await page.getByRole('link',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Setup',exact:true})).toBeVisible();
 await page.screenshot({path:'/private/tmp/helixa-console-setup.png',fullPage:true,animations:'disabled'});
 await page.getByRole('textbox',{name:'Search setup'}).fill('Genome');
 await expect(page.locator('.console-setup-grid').getByRole('link',{name:'Genome Browser',exact:true})).toHaveAttribute('href',`/app/profiles/${profileA.profileId}/genome`);
 await page.getByRole('textbox',{name:'Search setup'}).fill('not-a-real-view-xyz');
 await expect(page.getByRole('heading',{name:'No matching tools'})).toBeVisible();
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 await page.getByRole('textbox',{name:'Search setup'}).fill('Mutation Explorer');
 await page.locator('.console-setup-grid').getByRole('link',{name:'Mutation Explorer',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/app/profiles/${profileA.profileId}/mutations$`));
 expect(errors).toEqual([]);
});

test('view finder keeps analysis destinations and setup works on mobile',async({page})=>{
 await setupMockBackend(page);await loginAs(page,userA.email);
 await page.goto(`/app/analyses/${analysisA.analysisId}/evidence`,{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:/Find a view or tool/}).click();
 const finder=page.getByRole('dialog');
 await page.getByRole('textbox',{name:'Find a workspace view'}).fill('Simulator');
 await expect(finder.getByRole('link',{name:'Simulator',exact:false})).toHaveAttribute('href',`/app/analyses/${analysisA.analysisId}/simulator`);
 await page.screenshot({path:'/private/tmp/helixa-console-finder.png',animations:'disabled'});
 await page.keyboard.press('Escape');await expect(finder).not.toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Open navigation',exact:true}).click();
 await page.getByRole('link',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Setup',exact:true})).toBeVisible();
 await page.getByRole('textbox',{name:'Search setup'}).fill('Simulator');
 await expect(page.locator('.console-setup-grid').getByRole('link',{name:'Simulator',exact:false})).toHaveAttribute('href',`/app/analyses/${analysisA.analysisId}/simulator`);
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 await page.screenshot({path:'/private/tmp/helixa-console-setup-mobile.png',fullPage:true,animations:'disabled'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('case to profile to analysis keeps one fixed sidebar and a clear return path',async({page})=>{
 await setupMockBackend(page);await loginAs(page,userA.email);
 const sidebarLinks=()=>page.locator('.sidebar nav a').evaluateAll(links=>links.map(link=>link.getAttribute('href')));
 await expect(page.locator('.sidebar')).toBeVisible();
 const initialLinks=await sidebarLinks();
 await page.getByRole('link',{name:'Research Cases',exact:true}).click();
 await page.getByRole('link',{name:`Open ${caseA.displayLabel}`,exact:true}).click();
 await expect(page.getByText('Next: Open a mutation profile',{exact:true})).toBeVisible();
 expect(await sidebarLinks()).toEqual(initialLinks);
 await expect(page.locator('.case-details')).not.toHaveAttribute('open','');
 await page.screenshot({path:'/private/tmp/helixa-simple-case.png',fullPage:true,animations:'disabled'});
 await page.getByRole('link',{name:'Open profile',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/app/profiles/${profileA.profileId}$`));
 expect(await sidebarLinks()).toEqual(initialLinks);
 await expect(page.getByRole('navigation',{name:'Profile sections'}).getByRole('link')).toHaveCount(3);
 await page.getByRole('combobox',{name:'More profile tools'}).selectOption(`/app/profiles/${profileA.profileId}/quality`);
 await expect(page).toHaveURL(/\/quality$/);
 await page.getByRole('navigation',{name:'Research workflow'}).getByRole('link',{name:'Case',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/app/cases/${caseA.caseId}$`));
 await page.getByRole('link',{name:'Open profile',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Profile sections'})).toBeVisible();
 await page.screenshot({path:'/private/tmp/helixa-simple-profile.png',fullPage:true,animations:'disabled'});
 await page.getByRole('button',{name:'Run clinical pipeline',exact:true}).click();
 await expect(page).toHaveURL(/\/evidence$/);
 expect(await sidebarLinks()).toEqual(initialLinks);
 await expect(page.getByRole('navigation',{name:'Analysis sections'}).getByRole('link')).toHaveCount(4);
 await page.getByRole('combobox',{name:'More analysis tools'}).selectOption(`/app/analyses/${analysisA.analysisId}/pathways`);
 await expect(page).toHaveURL(/\/pathways$/);
 await page.screenshot({path:'/private/tmp/helixa-simple-analysis.png',fullPage:true,animations:'disabled'});
 await page.getByRole('navigation',{name:'Research workflow'}).getByRole('link',{name:'Profile',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/app/profiles/${profileA.profileId}$`));
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'/private/tmp/helixa-simple-profile-mobile.png',fullPage:true,animations:'disabled'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('merged patient view keeps the simple sidebar and plain-language analysis tabs',async({page})=>{
 await setupMockBackend(page);
 await page.route('**/api/v1/auth/login',route=>route.fulfill({json:{success:true,data:{user:{...userA,role:'patient'},token:'token-a'}}}));
 await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{success:true,data:{user:{...userA,role:'patient'}}}}));
 await loginAs(page,userA.email);
 await expect(page.locator('.sidebar').getByRole('link',{name:'Cancer cohorts',exact:true})).toHaveCount(0);
 await page.goto(`/app/analyses/${analysisA.analysisId}`,{waitUntil:'domcontentloaded'});
 const sections=page.getByRole('navigation',{name:'Analysis sections'});
 await expect(sections.getByRole('link')).toHaveCount(2);
 await expect(sections.getByRole('link',{name:'Plain-Language Summary',exact:true})).toBeVisible();
 await expect(sections.getByRole('link',{name:'Printable Summary',exact:true})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'More analysis tools'})).toHaveCount(0);
 await page.getByRole('link',{name:'Settings',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Setup',exact:true})).toBeVisible();
 await page.getByRole('textbox',{name:'Search setup'}).fill('Simulator');
 await expect(page.getByRole('heading',{name:'No matching tools',exact:true})).toBeVisible();
});
