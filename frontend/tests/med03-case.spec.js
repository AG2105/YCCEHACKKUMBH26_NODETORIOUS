import { test, expect } from '@playwright/test';

async function verifyCaseResearchBoard(page, role) {
  const caseId = 'case:med03';
  const profileId = 'profile:med03';
  const createdAt = '2026-12-18T10:00:00Z';
  const profile = { profileId, caseId, createdAt, mutationCount: 200 };
  const research = {
    analysisId: 'analysis:research',
    caseId,
    profileId,
    status: 'PARTIALLY_COMPLETED',
    modules: [
      { moduleId: 'tumorResearch', status: 'COMPLETED' },
      { moduleId: 'clonalEvolution', status: 'SKIPPED', skipReason: 'MISSING_INPUT_FIELDS' },
      { moduleId: 'resistanceForecast', status: 'SKIPPED', skipReason: 'DEPENDENCY_FAILURE' },
      { moduleId: 'clinicalEvidence', status: 'COMPLETED' },
    ],
  };
  const clonal = {
    analysisId: 'analysis:clonal',
    caseId,
    profileId,
    status: 'COMPLETED',
    modules: ['clonalEvolution', 'resistanceForecast', 'clinicalEvidence'].map(moduleId => ({ moduleId, status: 'COMPLETED' })),
  };
  const stage = data => ({ status: 'completed', data });
  const result = data => ({ result: { status: 'COMPLETED', data } });
  const endpoints = {
    '/auth/me': { user: { name: 'Case owner', email: 'lab@example.org', role } },
    [`/cases/${caseId}`]: { caseId, createdAt, displayLabel: 'MED-03 case' },
    [`/cases/${caseId}/profiles`]: { items: [profile], pagination: { total: 1 } },
    [`/profiles/${profileId}`]: profile,
    [`/profiles/${profileId}/analyses`]: { items: [clonal], pagination: { total: 1 } },
    '/analyses/analysis:research/status': research,
    '/analyses/analysis:research/results/clinicalEvidence': result([]),
    '/analyses/analysis:research/results/tumorResearch': result({
      stages: {
        sbs96_spectrum: stage({ accepted: 150 }),
        id83_spectrum: stage({ accepted: 50 }),
        sbs96_activities: stage({ signatures: [{ signatureId: 'SBS3', exposure: 0.6, attributedMutationCount: 90 }] }),
        id83_activities: { status: 'unavailable', reasons: ['reference_unavailable'] },
        reactome_enrichment: stage({ testedPathways: 1, pathways: [
          { pathwayId: 'R-HSA-1', name: 'DNA repair', pValue: 0.01, qValue: 0.02, affectedGenes: ['BRCA2'] },
        ] }),
        string_influence: stage({ observedGraphCoverage: { query_genes_in_graph: 1, query_genes: 3 } }),
        prediction: { status: 'prediction_unavailable', reasons: ['unsupported_assay'] },
      },
    }),
    '/analyses/analysis:clonal/status': clonal,
    '/analyses/analysis:clonal/results/clonalEvolution': result({
      clones: [{ classification: 'TRUNK' }, { classification: 'BRANCH' }],
    }),
    '/analyses/analysis:clonal/results/resistanceForecast': result({
      relationships: [{ status: 'SUPPORTED', score: 0.25 }, { status: 'UNKNOWN', score: null }],
    }),
    '/analyses/analysis:clonal/results/clinicalEvidence': result([
      { evidenceId: 'civic:1', sourceDatabase: 'CIViC', sourceRecordId: '1', sourceUrl: 'https://civicdb.org/evidence/1' },
    ]),
    '/analyses/analysis:clonal/simulations': { items: [{ status: 'COMPLETED' }] },
  };
  const launches = [];
  await page.addInitScript(() => sessionStorage.setItem('helix.session', 'case-test-token'));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === `/profiles/${profileId}/analyses` && route.request().method() === 'POST') {
      launches.push(route.request().postDataJSON());
      const pending = { ...research, status: 'QUEUED', modules: research.modules.map(slot => ({ ...slot, status: 'PENDING' })) };
      return route.fulfill({ status: 202, json: { success: true, data: pending } });
    }
    return endpoints[path]
      ? route.fulfill({ json: { success: true, data: endpoints[path] } })
      : route.fulfill({ status: 404, json: { success: false } });
  });
  await page.goto(`/app/cases/${caseId}`);
  const board = page.getByRole('region', { name: 'MED-03 oncology research board' });
  await expect(board.getByRole('link', { name: 'SBS3' })).toBeVisible();
  await expect(board.getByText('50 classified mutations', { exact: true })).toBeVisible();
  await expect(board.getByRole('link', { name: 'DNA repair' })).toBeVisible();
  await expect(board.getByText('STRING propagation · 1 of 3 query genes covered')).toBeVisible();
  await expect(board.getByText('unavailable · unsupported assay')).toBeVisible();
  await expect(board.getByText(/Clonal analysis needs consistent VAF/)).toBeVisible();
  await expect(board.getByText('Benchmark and reproducibility')).toHaveCount(0);
  expect(launches).toEqual([{
    modules: ['tumorResearch', 'clonalEvolution', 'resistanceForecast', 'clinicalEvidence'],
    parameters: { tumorResearch: { network: true } },
  }]);
  await board.getByRole('link', { name: 'Open SBS96 and ID83 charts' }).click();
  await expect(page).toHaveURL(/\/analyses\/analysis:research\/signatures$/);
  await expect(page.getByRole('heading', { name: 'ID83', exact: true })).toBeVisible();
  await page.goBack();
  await board.getByLabel('Analysis run').selectOption(clonal.analysisId);
  await expect(board.getByText('2 clones · 1 trunk · 1 branch')).toBeVisible();
  await expect(board.getByText('Completed simulation scenarios · 1')).toBeVisible();
  await expect(board.getByText('1 supported quantitative pairs of 2 evaluated.')).toBeVisible();
  await expect(board.getByRole('link', { name: 'CIViC · 1' })).toHaveAttribute('href', 'https://civicdb.org/evidence/1');
  await expect(board.getByRole('link', { name: 'Open fishplot and therapy schedule' }))
    .toHaveAttribute('href', '/app/analyses/analysis:clonal/simulator?scenarios=1#simulation-scenarios');
  await expect(board.getByRole('link', { name: 'SBS3' })).toHaveCount(0);
}

test('doctor case board displays stored MED-03 results for the selected run', async ({ page }) => {
  await verifyCaseResearchBoard(page, 'doctor');
});

test('patient case board displays stored MED-03 results for the selected run', async ({ page }) => {
  await verifyCaseResearchBoard(page, 'patient');
});
