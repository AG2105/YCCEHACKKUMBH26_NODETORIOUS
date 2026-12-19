import { test, expect } from '@playwright/test';
const id = 'analysis:11111111-1111-1111-1111-111111111111';
const profileId = 'profile:11111111-1111-1111-1111-111111111111';
const report = { status: 'complete', searchedGroups: 1, omittedGroups: 0, generatedAt: '2026-12-19T00:00:00Z', results: [{ gene: 'EGFR', proteinChange: 'p.L858R', scope: 'variant_and_disease', query: 'EGFR L858R lung', status: 'complete', total: 1, papers: [{ pmid: '123', title: 'Synthetic lung cancer research', journal: 'Test journal', publicationDate: '2025', publicationTypes: ['Clinical Trial'], retracted: false, url: 'https://pubmed.ncbi.nlm.nih.gov/123/', abstract: [{ label: 'RESULTS', text: 'Synthetic abstract for interface testing.' }] }] }] };
report.results[0].papers[0].summary = {
  version: 'extractive-1', status: 'available', claims: [{ category: 'Reported findings', text: 'Synthetic abstract for interface testing.', citationIds: ['pmid-123-abstract-1-1'] }],
  contextChecks: [{ label: 'Gene', searchedTerm: 'EGFR', status: 'not_verified_in_abstract', citationIds: [] }],
  passages: [{ id: 'pmid-123-abstract-1-1', pmid: '123', section: 'RESULTS', quote: 'Synthetic abstract for interface testing.', sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/123/' }], limitations: ['Selected excerpts only.'],
};
report.results[0].papers[0].confidence = {
  version: 'evidence-confidence-1', overall: { code: 'context_review', label: 'Context review required' },
  context: { matched: 0, required: 3, provided: 1, checks: [{ label: 'Gene', term: 'EGFR', status: 'not_verified', citationIds: [] }], explanation: 'Counts cited term checks.' },
  study: { types: ['Clinical Trial'], explanation: 'Metadata only.' },
  integrity: { status: 'not_fully_checked', explanation: 'Refresh metadata.', notices: [], sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/123/' },
  consistency: { status: 'not_assessed', explanation: 'Independent studies have not been compared.' },
  limitations: ['Not a probability of truth.'],
};
test('PubMed search shows abstracts and retains saved results after a failed refresh', async ({ page }) => {
  let saved = null, calls = 0;
  await page.addInitScript(() => sessionStorage.setItem('helix.session', 'synthetic-token'));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    let data, status = 200;
    if (path === '/auth/me') data = { user: { id: 'synthetic-user', name: 'Researcher', email: 'synthetic@example.org', role: 'doctor' } };
    else if (path.endsWith('/literature')) {
      if (route.request().method() === 'POST') {
        calls++;
        if (calls === 1) saved = report;
        else return route.fulfill({ json: { success: true, data: { ...report, status: 'unavailable', results: [{ ...report.results[0], status: 'unavailable', papers: [], total: null, errorCode: 'TIMEOUT' }] } } });
      }
      data = saved; status = saved ? 200 : 404;
    } else if (path.endsWith('/report/pdf')) return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4 synthetic download' });
    else if (path.endsWith('/report')) data = { result: { mutationOverview: { mutationCount: 1 }, provenance: { sources: [] } }, literature: saved, moduleStates: [] };
    else if (path.endsWith('/status')) data = { analysisId: id, profileId, status: 'FAILED', slots: [{ moduleId: 'clinicalEvidence', status: 'FAILED' }] };
    else if (path === `/profiles/${profileId}`) data = { profileId, mutationCount: 1, caseId: 'case:11111111-1111-1111-1111-111111111111' };
    else if (path === '/capabilities') data = { modules: [], availableWithPrerequisites: { literature: 'PubMed discovery' } };
    else data = {};
    await route.fulfill({ status, json: { success: status === 200, data } });
  });
  await page.goto(`/app/analyses/${id}/literature`);
  await expect(page.getByRole('heading', { name: 'PubMed literature' })).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole('button', { name: 'Search PubMed' }).click();
  await expect(page.getByRole('link', { name: 'Synthetic lung cancer research' })).toHaveAttribute('href', 'https://pubmed.ncbi.nlm.nih.gov/123/');
  await page.getByText('Read published abstract').click();
  await expect(page.getByRole('heading', { name: 'Source-backed summary' })).toBeVisible();
  await expect(page.getByText('Context coverage: 0/3 checks verified')).toBeVisible();
  await page.getByText('How this assessment works').click();
  await expect(page.getByText('Not a probability of truth.')).toBeVisible();
  await page.getByRole('link', { name: 'Supporting passage for Reported findings' }).click();
  await expect(page).toHaveURL(/#pubmed-0-pmid-123-abstract-1-1$/);
  await page.getByRole('button', { name: 'Refresh PubMed' }).click();
  await expect(page.getByText(/PubMed was unavailable for this search/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Synthetic lung cancer research' })).toBeVisible();
  expect(calls).toBe(2);
  await page.goto(`/app/analyses/${id}/report`);
  await expect(page.getByRole('heading', { name: 'PubMed summaries with citations' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PDF' }).click();
  expect((await download).suggestedFilename()).toContain('oncology-board-report-');
});

test('a normal clinical launch retrieves PubMed once without a second search click', async ({ page }) => {
  let searches = 0, stored = null;
  const caseId = 'case:11111111-1111-1111-1111-111111111111';
  const run = { analysisId: id, profileId, caseId, status: 'COMPLETED', slots: [{ moduleId: 'clinicalEvidence', status: 'COMPLETED' }] };
  await page.addInitScript(() => sessionStorage.setItem('helix.session', 'synthetic-token'));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    let data = {}, status = 200;
    if (path === '/auth/me') data = { user: { id: 'user', name: 'Researcher', email: 'synthetic@example.org', role: 'doctor' } };
    else if (path === `/profiles/${profileId}`) data = { profileId, caseId, mutationCount: 1, genomeBuild: 'GRCh38', createdAt: '2026-12-19T00:00:00Z' };
    else if (path === `/cases/${caseId}`) data = { caseId, displayLabel: 'Test case', status: 'ACTIVE', createdAt: '2026-12-19T00:00:00Z' };
    else if ([ `/profiles/${profileId}/analyses`, `/profiles/${profileId}/analyze` ].includes(path)) data = route.request().method() === 'POST' ? run : { items: [], pagination: { page: 1, limit: 1, total: 0 } };
    else if (path.endsWith('/status')) data = run;
    else if (path.endsWith('/clinical-evidence')) data = { status: 'complete', profileId, generatedAt: '2026-12-19T00:00:00Z', mutationCount: 1, results: [], unresolved: [], graph: { nodes: [], edges: [] } };
    else if (path.endsWith('/literature')) {
      if (route.request().method() === 'POST') { searches++; stored = report; }
      data = stored; status = stored ? 200 : 404;
    }
    await route.fulfill({ status, json: { success: status === 200, data } });
  });
  await page.goto(`/app/profiles/${profileId}`);
  await expect(page.getByRole('checkbox', { name: /Also retrieve PubMed/ })).toBeChecked();
  await page.getByRole('button', { name: 'Analyze', exact:true }).click();
  await page.getByRole('navigation',{name:'Analysis sections'}).getByRole('link',{name:'Evidence',exact:true}).click();
  await expect(page.getByRole('link', { name: 'Synthetic lung cancer research' })).toBeVisible();
  expect(searches).toBe(1);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Synthetic lung cancer research' })).toBeVisible();
  expect(searches).toBe(1);
});
