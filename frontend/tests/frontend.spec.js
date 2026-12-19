import { test, expect } from '@playwright/test';
test.beforeEach(async ({page}) => {
  await page.addStyleTag({content:'html { scroll-behavior: auto !important; }'});
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
});
const user={id:'synthetic-user',name:'Test Researcher',email:'researcher@example.org'};
const researchCase={caseId:'case:00000000-0000-0000-0000-000000000001',displayLabel:'Lung research 001',cancerType:'lung adenocarcinoma',createdAt:'2026-12-18T10:00:00Z',status:'ACTIVE'};
const profile={profileId:'profile:00000000-0000-0000-0000-000000000001',mutationCount:1,genomeBuild:'GRCh38',createdAt:'2026-12-18T10:00:00Z'};
const record={id:101,mutationId:'mut_001',url:'https://civicdb.org/evidence/101',evidenceType:'PREDICTIVE',evidenceLevel:'B',evidenceDirection:'SUPPORTS',significance:'SENSITIVITYRESPONSE',description:'Synthetic English evidence statement for browser tests only.',disease:{name:'Lung adenocarcinoma'},therapies:[{name:'Synthetic therapy'}],match:{directlyApplicable:true,reasons:[]},publication:{pmid:'123',title:'Synthetic publication',url:'https://example.org/publication'}};
const result={profileId:profile.profileId,caseId:researchCase.caseId,status:'complete',generatedAt:'2026-12-18T10:00:00Z',unresolved:[],results:[{mutationId:'mut_001',gene:'EGFR',variant:{name:'L858R'},status:'matched',evidence:[record],assertions:[],warnings:[]}],clinicalEvidence:[record],graph:{nodes:[{id:'test'}],edges:[]}};
const cohortComparison={module:'cohortComparison',status:'COMPLETED',data:{datasetVersion:'v1',metric:'MEAN_JACCARD_OVER_RECORDED_MUTATED_GENES',comparisons:[{cohortId:'synthetic-reference@v1:Synthetic cancer',value:.5}],profileSummary:{variantRecordCount:1,mappedVariantCount:1,unmappedVariantCount:0,uniqueObservedGeneCount:1},datasets:[{datasetId:'synthetic-reference',version:'v1',sourceVersion:'Synthetic browser fixture',sourceUrl:'https://example.org/reference',coverageScope:'bounded_subset',eligibleSampleCount:2,eligiblePatientCount:2,excludedHeldOutPatientCount:1,cancerGroups:[{cancerType:'Synthetic cancer',patientCount:2,meanJaccard:.5,medianJaccard:.5,maximumJaccard:.5,meanSharedGeneCount:1,meanRecordedGeneCount:2,medianRecordedGeneCount:2,genePrevalence:[{gene:'EGFR',carrierCount:1,denominator:2,prevalence:.5,confidenceInterval95:{lower:.1,upper:.9}}]}]}],warnings:[{code:'NOT_DIAGNOSTIC',message:'Research-only comparison; not a diagnosis.'}]}};
async function mockApi(page,{hasCase=false,hasProfile=false,partial=false,cohortSkipReason='MISSING_REFERENCE_RESOURCE',onProfileUpload}={}){
  let cases=hasCase?[researchCase]:[],profiles=hasProfile?[profile]:[];
  await page.route('**/api/v1/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1','');let data,status=200;
    if(path==='/auth/me')data={user};
    else if(['/auth/register','/auth/login'].includes(path))data={user,token:'synthetic-token'};
    else if(path==='/cases'&&req.method()==='POST'){cases=[{...researchCase,...req.postDataJSON()}];data=cases[0];status=201;}
    else if(path==='/cases')data={items:cases,pagination:{total:cases.length,page:1}};
    else if(path.endsWith('/profiles')&&req.method()==='POST'){onProfileUpload?.(req.postDataBuffer()?.toString('utf8')??'');profiles=[profile];data={profile,duplicate:false};status=201;}
    else if(path.endsWith('/profiles'))data={items:profiles,pagination:{total:profiles.length}};
    else if(path.endsWith('/clinical-evidence')){data=structuredClone(result);if(partial){data.status='unavailable';data.results[0].status='provider_unavailable';data.results[0].evidence=[];data.clinicalEvidence=[];status=path.startsWith('/analyses/')?200:503;}}
    else if(path.endsWith('/analyses')&&req.method()==='POST'){data={analysisId:'analysis:test',status:'QUEUED'};status=202;}
    else if(path.endsWith('/status'))data={analysisId:'analysis:test',status:partial?'PARTIALLY_COMPLETED':'COMPLETED',modules:[{moduleId:'clinicalEvidence',status:partial?'FAILED':'COMPLETED',errors:[]},{moduleId:'cohortComparison',status:partial?'SKIPPED':'COMPLETED',skipReason:partial?cohortSkipReason:null,errors:[]}]};
    else if(path.endsWith('/results/clinicalEvidence'))data={result:{data:[record]}};
    else if(path.endsWith('/results/cohortComparison'))data={result:cohortComparison};
    else {await route.fulfill({status:404,json:{success:false,error:{message:'Unexpected test request: '+path}}});return;}
    await route.fulfill({status,json:{success:true,data,requestId:'synthetic-request'}});
  });
}
async function signIn(page){await page.goto('/login',{waitUntil:'domcontentloaded'});await page.getByLabel('Email address').fill(user.email);await page.getByLabel('Password',{exact:true}).fill('SyntheticPass123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/(app|workspace)/);if(!page.url().includes('/workspace')){await page.goto('/workspace',{waitUntil:'domcontentloaded'});await expect(page).toHaveURL(/workspace/);}}
test('landing page and mobile layout render without overflow',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewportSize({width:1632,height:1000});await page.goto('/',{waitUntil:'domcontentloaded'});await expect(page.getByRole('heading',{level:1})).toContainText('Transform DNAInto Discoveries');await expect(page.getByRole('link',{name:'Get Started'})).toBeVisible();await page.evaluate(async()=>{await Promise.all([...document.images].map(image=>{image.loading='eager';return image.decode();}));});await page.screenshot({path:'/private/tmp/helix-landing-desktop.png',fullPage:true,animations:'disabled'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/private/tmp/helix-landing-mobile.png',fullPage:true,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);expect(errors).toEqual([]);
});
test('protects workspace and supports real form contract, refresh, sign out',async({page})=>{
  await mockApi(page);await page.goto('/workspace',{waitUntil:'domcontentloaded'});await expect(page).toHaveURL(/login/);await signIn(page);await expect(page.getByText('A clean slate for your next discovery')).toBeVisible();await page.reload();await expect(page.getByRole('heading',{name:'Your research, connected.'})).toBeVisible();await page.getByRole('button',{name:'Sign out'}).click();await expect(page).toHaveURL(/login/);
});
test('registers through the backend contract',async({page})=>{
  await mockApi(page);await page.goto('/register',{waitUntil:'domcontentloaded'});await page.getByLabel('Full name').fill(user.name);await page.getByLabel('Email address').fill(user.email);await page.getByLabel('Password',{exact:true}).fill('SyntheticPass123!');const request=page.waitForRequest(r=>r.url().endsWith('/auth/register'));await page.getByRole('button',{name:'Create account',exact:true}).click();expect((await request).postDataJSON()).toMatchObject({name:user.name,email:user.email,password:'SyntheticPass123!'});await expect(page).toHaveURL(/\/app/);
});
test('shows meaningful authentication errors',async({page})=>{
  await page.route('**/api/v1/auth/login',route=>route.fulfill({status:401,json:{success:false,error:{message:'Invalid email, password or session.'}}}));await page.goto('/login',{waitUntil:'domcontentloaded'});await page.getByLabel('Email address').fill(user.email);await page.getByLabel('Password',{exact:true}).fill('wrong');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Invalid email');
});
test('creates case, uploads profile, evaluates and reads sourced English evidence',async({page})=>{
  await mockApi(page);await signIn(page);await page.getByRole('button',{name:'New case'}).click();await page.getByLabel('Case label').fill(researchCase.displayLabel);await page.getByLabel('Cancer context').fill(researchCase.cancerType);await page.getByRole('button',{name:'Create case',exact:true}).click();await expect(page.getByRole('heading',{name:researchCase.displayLabel,exact:true})).toBeVisible();await page.getByLabel('Mutation file',{exact:true}).setInputFiles({name:'synthetic.maf',mimeType:'text/plain',buffer:Buffer.from('Synthetic fixture only')});await page.getByRole('button',{name:'Import profile'}).click();await expect(page.getByText('Profile ready',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Run research analysis'}).click();await expect(page.getByRole('heading',{name:'Synthetic therapy',exact:true})).toBeVisible();await page.getByRole('button',{name:'Read finding'}).click();await expect(page.getByText('Synthetic publication',{exact:false})).toBeVisible();await expect(page.getByRole('link',{name:'Original publication'})).toHaveAttribute('href','https://example.org/publication');await page.getByLabel('Context matches only').check();await expect(page.getByRole('heading',{name:'Synthetic therapy'})).toBeVisible();await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'/private/tmp/helix-workspace-desktop.png',fullPage:true,animations:'disabled'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/private/tmp/helix-workspace-mobile.png',fullPage:false,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.getByRole('button',{name:'Open navigation'}).click();await expect(page.getByRole('link',{name:'Reference sources'})).toBeVisible();
});
test('uploads copy-number segments and clonal metadata with a mutation profile',async({page})=>{
  let multipart='';
  await mockApi(page,{hasCase:true,onProfileUpload:body=>{multipart=body;}});await signIn(page);
  await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByLabel('Mutation file').setInputFiles({name:'synthetic.maf',mimeType:'text/plain',buffer:Buffer.from('synthetic')});
  await page.getByLabel('Copy-number segments file').setInputFiles({name:'synthetic_copy_number.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from('sample_id')});
  await page.getByLabel('Clonal metadata file').setInputFiles({name:'synthetic_clonal_metadata.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({tumourPurity:0.65,metadata:{clonality:{mutationMultiplicities:{'mutation:synthetic':1}}}}))});
  await page.getByRole('button',{name:'Import profile'}).click();
  await expect(page.getByText('Profile ready',{exact:true})).toBeVisible();
  expect(multipart).toContain('name="copyNumber"');
  expect(multipart).toContain('"tumourPurity":0.65');
  expect(multipart).toContain('"mutationMultiplicities"');
});
test('keeps unavailable evidence visible instead of presenting an empty success',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true,partial:true});await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();await page.getByRole('button',{name:'Run research analysis'}).click();await page.getByRole('button',{name:'Mutation outcomes'}).click();await expect(page.getByText('provider unavailable',{exact:true})).toBeVisible();
});
test('queues, polls and loads persisted evidence',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true});await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();await page.getByRole('button',{name:'Run research analysis'}).click();await page.getByRole('button',{name:'Load saved evidence'}).click();await expect(page.getByText('1 context-matched records saved.',{exact:false})).toBeVisible();
});
test('shows descriptive cohort metrics without a cancer diagnosis',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true});await signIn(page);
  await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByRole('button',{name:'Run research analysis'}).click();
  await expect(page.getByRole('heading',{name:'Research cohort comparison'})).toBeVisible();
  await expect(page.getByText('Mean gene Jaccard 50.0%',{exact:true})).toBeVisible();
  await expect(page.getByText(/cannot tell whether a person or specimen is cancerous or benign/i)).toBeVisible();
});
test('explains when no compatible reference cohort is installed',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true,partial:true});await signIn(page);
  await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByRole('button',{name:'Run research analysis'}).click();
  await expect(page.getByText(/No compatible public cohort dataset is installed/i)).toBeVisible();
});
test('distinguishes an unloaded cohort handler from missing reference data',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true,partial:true,cohortSkipReason:'MODULE_UNAVAILABLE'});await signIn(page);
  await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByRole('button',{name:'Run research analysis'}).click();
  await expect(page.getByText(/analysis service did not load the cohort-comparison handler/i)).toBeVisible();
  await expect(page.getByText(/Import a permitted cBioPortal cohort/i)).toHaveCount(0);
});
test('shows a stale-worker skip reason and requests a fresh run on retry',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true});
  let failed=true;
  await page.route('**/api/v1/analyses/analysis:test/status',route=>route.fulfill({status:200,json:{success:true,data:{analysisId:'analysis:test',status:failed?'FAILED':'COMPLETED',modules:failed?[{moduleId:'clinicalEvidence',status:'SKIPPED',skipReason:'MODULE_UNAVAILABLE',errors:[]}]:[]}}}));
  await page.route('**/api/v1/analyses/analysis:test/clinical-evidence',route=>failed?route.fulfill({status:404,json:{success:false,error:{message:'Report unavailable'}}}):route.fulfill({status:200,json:{success:true,data:result}}));
  await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByRole('button',{name:'Run research analysis'}).click();
  await expect(page.getByRole('alert').getByText('MODULE_UNAVAILABLE',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('The requested analysis module is unavailable');
  failed=false;
  const next=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/analyses'));
  await page.getByRole('button',{name:'Run research analysis'}).click();
  expect((await next).postDataJSON().independentRerun).toBe(true);
  await expect(page.getByRole('heading',{name:'Synthetic therapy'})).toBeVisible();
});

const referenceManifest={datasetId:'synthetic-reference',version:'v1',source:'PRISM',sourceVersion:'Synthetic browser fixture',sourceUrl:'https://example.org/reference',licenseUrl:'https://example.org/terms',retrievedAt:'2026-12-18T10:00:00Z',coverage:{scope:'bounded_subset',description:'Synthetic subset for browser tests only.'},statistics:{measurements:1,cellLines:1,rejectedRows:0,samples:2,patients:2,held_out:1},warnings:['Fixture only.']};
async function mockLibrary(page,{empty=false,unavailable=false}={}){
 await mockApi(page);
 await page.route(/\/api\/v1\/(drugs|cohorts)\//,async route=>{
  const url=new URL(route.request().url()),path=url.pathname;let data;
  if(unavailable){await route.fulfill({status:503,json:{success:false,error:{message:'Reference data failed integrity verification'}}});return;}
  if(path.endsWith('/datasets'))data={items:empty?[]:[{...referenceManifest,source:path.includes('/drugs/')?'PRISM':'cBioPortal'}]};
  else if(path.endsWith('/drugs'))data={items:[{drugId:'PRISM:drug:BRD-SYNTH',name:'Synthetic compound',targetNames:['EGFR'],measurementCount:1}],pagination:{page:1,total:1,limit:25}};
  else if(path.endsWith('/measurements'))data={items:[{measurementId:'synthetic-measurement',cellLineId:'PRISM:cell-line:ACH-SYNTH',cellLineName:'Synthetic line',cancerType:'lung',metric:'AUC',value:0,unit:'dimensionless'}],pagination:{page:1,total:1,limit:25}};
  else if(path.endsWith('/samples'))data={items:[{sampleId:'synthetic-sample',sourceSampleId:'SYNTH-001',sourcePatientId:'SYNTH-P1',cancerType:'Synthetic cancer',genes:['TP53'],outcomes:{overallSurvivalMonths:null,overallSurvivalEvent:null}}],pagination:{page:1,total:1,limit:25}};
  else if(path.endsWith('/similar'))data={items:[{sampleId:'synthetic-sample',split:'train',similarity:.5,sharedGenes:['TP53']}],scanned:1};
  else throw new Error('Unexpected reference route '+path);
  await route.fulfill({status:200,json:{success:true,data}});
 });
}
test('browses drugs, preserves assay units and supports repeated searches',async({page})=>{
 await mockLibrary(page);await signIn(page);await page.getByRole('link',{name:'Drug intelligence'}).click();
 await expect(page.getByRole('button',{name:'Synthetic compound',exact:true})).toBeVisible();
 await expect(page.getByText('Bounded subset',{exact:true})).toBeVisible();
 await page.getByLabel('Search compounds').fill('EGFR');await page.getByRole('button',{name:'Search',exact:true}).click();
 await expect(page.getByRole('button',{name:'Synthetic compound',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('button',{name:'Synthetic compound',exact:true}).click();
 await expect(page.getByRole('cell',{name:'dimensionless',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'0',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'All compounds'}).click();await expect(page.getByRole('button',{name:'Synthetic compound',exact:true})).toBeVisible();
 await page.screenshot({path:'/private/tmp/helix-drugs-desktop.png',fullPage:true,animations:'disabled'});
});
test('browses cohort splits, retains unknown outcomes and retrieves gene overlap',async({page})=>{
 await mockLibrary(page);await signIn(page);await page.getByRole('link',{name:'Cancer cohorts'}).click();
 await expect(page.getByRole('cell',{name:'SYNTH-001 Patient SYNTH-P1',exact:true})).toBeVisible();await expect(page.getByText('Event unknown',{exact:true})).toBeVisible();
 const request=page.waitForRequest(r=>r.url().includes('/samples?')&&r.url().includes('split=held_out'));
 await page.getByLabel('Cohort split').selectOption('held_out');await request;
 await page.getByLabel('Mutated gene symbols').fill('TP53, BRCA1');await page.getByRole('button',{name:'Find similar profiles'}).click();
 await expect(page.getByText('50.0% observed-gene overlap',{exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'/private/tmp/helix-cohorts-mobile.png',fullPage:true,animations:'disabled'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('shows an empty reference library without fabricated records',async({page})=>{
 await mockLibrary(page,{empty:true});await signIn(page);await page.getByRole('link',{name:'Drug intelligence'}).click();await expect(page.getByText('No reference releases imported yet',{exact:true})).toBeVisible();
});
test('surfaces reference integrity failures',async({page})=>{
 await mockLibrary(page,{unavailable:true});await signIn(page);await page.getByRole('link',{name:'Cancer cohorts'}).click();await expect(page.getByRole('alert')).toContainText('Reference data failed integrity verification');
});

test('latest workspace exposes the merged cohort and drug reference libraries',async({page})=>{
 await mockLibrary(page);await signIn(page);await page.goto('/app/cohorts',{waitUntil:'domcontentloaded'});
 await expect(page.getByRole('heading',{name:'Cancer cohorts',exact:true})).toBeVisible();
 await expect(page.getByRole('cell',{name:'SYNTH-001 Patient SYNTH-P1',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Drug intelligence',exact:true}).click();
 await expect(page).toHaveURL(/\/app\/drugs$/);await expect(page.getByRole('button',{name:'Synthetic compound',exact:true})).toBeVisible();
});
test('latest analysis cohort tab displays the merged comparison result',async({page})=>{
 await mockApi(page);await signIn(page);await page.goto('/app/analyses/analysis:test/cohorts',{waitUntil:'domcontentloaded'});
 await expect(page.getByRole('heading',{name:'Research cohort comparison',exact:true})).toBeVisible();
 await expect(page.getByText('Mean gene Jaccard 50.0%',{exact:true})).toBeVisible();
 await expect(page.getByText(/cannot tell whether a person or specimen is cancerous or benign/i)).toBeVisible();
});
test('latest launch screen includes the cohort module in its submitted execution plan',async({page})=>{
 await mockApi(page);
 const modules=[{id:'annotations',available:true,hardDependencies:[],optionalDependencies:[]},{id:'clinicalEvidence',available:true,hardDependencies:[],optionalDependencies:[]},{id:'cohortComparison',available:true,hardDependencies:['annotations'],optionalDependencies:[]}];
 await page.route('**/api/v1/analysis/modules',route=>route.fulfill({json:{success:true,data:modules}}));
 await page.route('**/api/v1/capabilities',route=>route.fulfill({json:{success:true,data:{schemaVersion:'capabilities-1',researchOnly:true,modules,unavailable:{}}}}));
 await page.route(`**/api/v1/profiles/${profile.profileId}`,route=>route.fulfill({json:{success:true,data:profile}}));
 await page.route(`**/api/v1/profiles/${profile.profileId}/readiness`,route=>route.fulfill({json:{success:true,data:{clinicalEvidence:{status:'READY'},cohortComparison:{status:'READY'}}}}));
 await signIn(page);await page.goto(`/app/profiles/${profile.profileId}/analyze`,{waitUntil:'domcontentloaded'});
 await page.getByText('Advanced analysis settings',{exact:true}).click();
 await page.getByRole('checkbox',{name:'cohortComparison',exact:true}).check();
 const launch=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/analyses'));
 await page.getByRole('button',{name:'Launch analysis',exact:false}).click();
 expect((await launch).postDataJSON().modules).toEqual(['clinicalEvidence','cohortComparison']);
});

test('Helixa landing navigation, mobile menu, and research entry use real routes',async({page})=>{
 await page.goto('/',{waitUntil:'domcontentloaded'});
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Support',exact:true}).click();
 await expect(page.locator('#contact')).toBeInViewport();
 await page.getByLabel('Stay Connected',{exact:true}).fill('researcher@example.org');
 await page.getByLabel('Stay Connected',{exact:true}).press('Enter');
 await expect(page.getByRole('status')).toContainText('Newsletter sign-ups are coming soon');
 await page.goto('/',{waitUntil:'domcontentloaded'});await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Open menu',exact:true}).click();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Features',exact:true}).click();
 await expect(page.locator('#services')).toBeInViewport();
 await expect(page.getByRole('button',{name:'Open menu',exact:true})).toBeVisible();
 await page.goto('/',{waitUntil:'domcontentloaded'});
 await page.getByLabel('Search genomic research').fill('TP53');
 await page.getByLabel('Research category').selectOption('Drug intelligence');
 await page.getByRole('button',{name:'Explore research',exact:true}).click();
 await expect(page).toHaveURL(/\/login$/);
});
