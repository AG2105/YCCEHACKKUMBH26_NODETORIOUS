import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});

const user = { id: 'u1', name: 'Dr. Viewer', email: 'viewer@example.org', provider: 'local' };
const caseId = 'case:99999999-9999-9999-9999-999999999999';
const profileId = 'profile:99999999-9999-9999-9999-999999999999';

async function mockFe07Api(page, { noStructures = false, unknownCoverage = false } = {}) {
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
                        coverageStart: unknownCoverage ? null : 445,
                        coverageEnd: unknownCoverage ? null : 723,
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

// Small synthetic C-alpha helix: exercises the real parser and WebGL viewer offline.
const testStructure = `data_synthetic
_chem_comp.id ALA
_chem_comp.type 'L-peptide linking'
_chem_comp.name ALANINE
_entity.id 1
_entity.type polymer
_entity_poly.entity_id 1
_entity_poly.type 'polypeptide(L)'
loop_
_entity_poly_seq.entity_id
_entity_poly_seq.num
_entity_poly_seq.mon_id
_entity_poly_seq.hetero
${Array.from({ length: 12 }, (_, i) => `1 ${i + 1} ALA n`).join('\n')}
#
_struct_asym.id A
_struct_asym.entity_id 1
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.pdbx_PDB_model_num
_atom_site.auth_asym_id
_atom_site.auth_seq_id
${Array.from({ length: 12 }, (_, i) => `ATOM ${i + 1} C CA ALA A 1 ${i + 1} ${(2.3 * Math.cos(i * 1.75)).toFixed(3)} ${(2.3 * Math.sin(i * 1.75)).toFixed(3)} ${(i * 1.5).toFixed(3)} 1.0 10.0 1 A ${i + 1}`).join('\n')}
#
`;

test('Protein Explorer initializes the real Molstar viewer and retries a failed structure download', async ({ page }) => {
  test.setTimeout(60000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await mockFe07Api(page);
  let requests = 0;
  await page.route('https://files.rcsb.org/download/4MNE.cif', route => {
    requests++;
    return requests === 1
      ? route.fulfill({ status: 503, body: 'Synthetic temporary source failure' })
      : route.fulfill({ status: 200, contentType: 'text/plain', body: testStructure });
  });
  await login(page);
  await page.goto(`/app/profiles/${profileId}/proteins`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Retry 3D viewer' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Reset camera' })).toBeDisabled();
  await expect(page.locator('.molstar-container')).toBeHidden();
  await page.getByRole('button', { name: 'Retry 3D viewer' }).click();
  await expect(page.getByRole('button', { name: 'Reset camera' })).toBeEnabled({ timeout: 30000 });
  await expect(page.locator('.molstar-container canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry 3D viewer' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset camera' }).click();
  await page.getByRole('navigation', { name: 'Research workflow' }).getByRole('link', { name: 'Profile', exact: true }).click();
  await page.getByRole('navigation', { name: 'Research workflow' }).getByRole('link', { name: 'Visualisers', exact: true }).click();
  await page.getByRole('link',{name:'Protein Structure',exact:true}).click();
  await expect(page.getByRole('button', { name: 'Reset camera' })).toBeEnabled({ timeout: 30000 });
  expect(requests).toBe(2); // The successful structure download is reused after switching views.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: '/private/tmp/helixa-protein-viewer.png', fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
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

  await page.goto(`/app/cases/${caseId}/upload?advanced=1`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'sample.maf',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hugo_Symbol\tChromosome\tStart_Position\tReference_Allele\nBRAF\t7\t140753336\tA\n'),
  });

  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('link', { name: 'Back to case' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cases/${caseId}/upload\\?advanced=1$`));
});


test('genome viewer keeps its browser while navigating loci and toggling tracks', async ({ page }) => {
  await mockFe07Api(page);
  await page.route('https://igv.org/genomes/genomes3.json', route => route.fulfill({ json: [{ id: 'hg38', name: 'Synthetic test reference', fastaURL: 'https://example.org/helixa-reference.fa', indexURL: 'https://example.org/helixa-reference.fa.fai', tracks: [] }] }));
  await page.route('https://example.org/helixa-reference.fa.fai', route => route.fulfill({ contentType: 'text/plain', body: 'chr7\t159345973\t6\t50\t51\n' }));
  await page.route('https://example.org/helixa-reference.fa', route => route.fulfill({ status: 206, contentType: 'text/plain', body: ('A'.repeat(50) + '\n').repeat(1000) }));
  await login(page);
  await page.goto(`/app/profiles/${profileId}/genome`);
  await expect(page.locator('.igv-track-label').filter({ hasText: 'Somatic Variants' })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.igv-navbar')).toHaveCSS('background-color', 'rgb(245, 249, 255)');
  const root = await page.locator('.igv-navbar').elementHandle();
  await page.getByRole('textbox', { name: 'Genomic locus or gene' }).fill('chr7:140753200-140753700');
  await page.getByRole('button', { name: 'Navigate', exact: true }).click();
  await expect(page).toHaveURL(/locus=chr7/);
  expect(await root.evaluate(element => element.isConnected)).toBe(true);
  const track = page.getByRole('checkbox', { name: /Somatic Variants/ });
  await track.uncheck();
  await expect(page.locator('.igv-track-label').filter({ hasText: 'Somatic Variants' })).toHaveCount(0);
  await track.check();
  await expect(page.locator('.igv-track-label').filter({ hasText: 'Somatic Variants' })).toBeVisible();
  expect(await root.evaluate(element => element.isConnected)).toBe(true);
  await expect(page.getByRole('button', { name: 'Retry genome browser' })).toHaveCount(0);
  await page.screenshot({ path: '/private/tmp/helixa-genome-verified.png', fullPage: true, animations: 'disabled' });
});


test('protein coverage stays unverified when the provider omits residue bounds', async ({ page }) => {
  await mockFe07Api(page, { unknownCoverage: true });
  await page.route('https://files.rcsb.org/download/4MNE.cif', route => route.fulfill({ contentType: 'text/plain', body: testStructure }));
  await login(page);
  await page.goto(`/app/profiles/${profileId}/proteins`);
  await expect(page.getByText('Coverage unavailable (of 766 aa)', { exact: true })).toBeVisible();
  await expect(page.getByText('Coverage unverified', { exact: true })).toBeVisible();
  await expect(page.getByText('Verified in coverage', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh protein sources', exact: true })).toBeVisible();
});

test('protein explorer explains placeholder genes without presenting skipped providers as failures', async ({ page }) => {
  await mockFe07Api(page);
  await page.route(`**/api/v1/profiles/${profileId}/proteins`, route => route.fulfill({ json: { success: true, data: { contractVersion: '1.0.0', geneCount: 1, proteins: [{ contractVersion: '1.0.0', geneSymbol: 'SYNTHETIC_GENE_1', uniprotAccession: null, proteinName: null, sequenceLength: null, sequence: null, domains: [], mappedMutations: [], structures: [], availability: { uniprot: 'no_mapping', rcsb: 'not_requested', alphafold: 'not_requested' } }] } } }));
  await login(page);
  await page.goto(`/app/profiles/${profileId}/proteins`);
  await expect(page.getByText('This test gene has no real protein structure', { exact: true })).toBeVisible();
  await expect(page.getByText(/It does not identify a real protein/)).toBeVisible();
  await expect(page.getByText(/RCSB and AlphaFold were not queried/)).toBeVisible();
});

test('protein explorer defaults to an available structure while preserving manual gene selection', async ({ page }) => {
  await mockFe07Api(page);
  const base = { contractVersion: '1.0.0', proteinName: null, sequence: null, sequenceLength: 10, domains: [], mappedMutations: [] };
  await page.route(`**/api/v1/profiles/${profileId}/proteins`, route => route.fulfill({ json: { success: true, data: { contractVersion: '1.0.0', geneCount: 2, proteins: [
    { ...base, geneSymbol: 'SYNTHETIC_GENE_1', uniprotAccession: null, structures: [], availability: { uniprot: 'no_mapping' } },
    { ...base, geneSymbol: 'EGFR', uniprotAccession: 'P00533', proteinName: 'Test reference metadata', structures: [{ structureId: 'TEST', source: 'rcsb_pdb', format: 'mmcif', structureUrl: 'https://files.rcsb.org/download/TEST.cif' }], availability: { uniprot: 'available', rcsb: 'available', alphafold: 'not_requested' } },
  ] } } }));
  await page.route('https://files.rcsb.org/download/TEST.cif', route => route.fulfill({ contentType: 'text/plain', body: testStructure }));
  await login(page);
  await page.goto(`/app/profiles/${profileId}/proteins`);
  await expect(page.getByRole('combobox', { name: 'Select gene' })).toHaveValue('1');
  await expect(page.getByText('P00533', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Select gene' }).selectOption('0');
  await expect(page.getByText('This test gene has no real protein structure', { exact: true })).toBeVisible();
});
