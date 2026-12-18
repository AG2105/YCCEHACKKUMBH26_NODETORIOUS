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
async function mockApi(page,{hasCase=false,hasProfile=false,partial=false}={}){
  let cases=hasCase?[researchCase]:[],profiles=hasProfile?[profile]:[];
  await page.route('**/api/v1/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1','');let data,status=200;
    if(path==='/auth/me')data={user};
    else if(['/auth/register','/auth/login'].includes(path))data={user,token:'synthetic-token'};
    else if(path==='/cases'&&req.method()==='POST'){cases=[{...researchCase,...req.postDataJSON()}];data=cases[0];status=201;}
    else if(path==='/cases')data={items:cases,pagination:{total:cases.length,page:1}};
    else if(path.endsWith('/profiles')&&req.method()==='POST'){profiles=[profile];data={profile,duplicate:false};status=201;}
    else if(path.endsWith('/profiles'))data={items:profiles,pagination:{total:profiles.length}};
    else if(path.endsWith('/clinical-evidence')){data=structuredClone(result);if(partial){data.status='unavailable';data.results[0].status='provider_unavailable';data.results[0].evidence=[];data.clinicalEvidence=[];status=path.startsWith('/analyses/')?200:503;}}
    else if(path.endsWith('/analyses')&&req.method()==='POST'){data={analysisId:'analysis:test',status:'QUEUED'};status=202;}
    else if(path.endsWith('/status'))data={analysisId:'analysis:test',status:partial?'FAILED':'COMPLETED',modules:[]};
    else if(path.endsWith('/results/clinicalEvidence'))data={result:{data:[record]}};
    else {await route.fulfill({status:404,json:{success:false,error:{message:'Unexpected test request: '+path}}});return;}
    await route.fulfill({status,json:{success:true,data,requestId:'synthetic-request'}});
  });
}
async function signIn(page){await page.goto('/login',{waitUntil:'domcontentloaded'});await page.getByLabel('Email address').fill(user.email);await page.getByLabel('Password',{exact:true}).fill('SyntheticPass123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/(app|workspace)/);if(!page.url().includes('/workspace')){await page.goto('/workspace',{waitUntil:'domcontentloaded'});await expect(page).toHaveURL(/workspace/);}}
test('landing page and mobile layout render without overflow',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/',{waitUntil:'domcontentloaded'});await expect(page.getByRole('heading',{level:1})).toContainText('Every mutation.');await expect(page.getByRole('link',{name:'Start exploring'})).toBeVisible();await page.screenshot({path:'/private/tmp/helix-landing-desktop.png',fullPage:true,animations:'disabled'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/private/tmp/helix-landing-mobile.png',fullPage:true,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);expect(errors).toEqual([]);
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
  await mockApi(page);await signIn(page);await page.getByRole('button',{name:'New case'}).click();await page.getByLabel('Case label').fill(researchCase.displayLabel);await page.getByLabel('Cancer context').fill(researchCase.cancerType);await page.getByRole('button',{name:'Create case',exact:true}).click();await expect(page.getByRole('heading',{name:researchCase.displayLabel,exact:true})).toBeVisible();await page.locator('input[type=file]').setInputFiles({name:'synthetic.maf',mimeType:'text/plain',buffer:Buffer.from('Synthetic fixture only')});await page.getByRole('button',{name:'Import profile'}).click();await expect(page.getByText('Profile ready',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Run clinical pipeline'}).click();await expect(page.getByRole('heading',{name:'Synthetic therapy',exact:true})).toBeVisible();await page.getByRole('button',{name:'Read finding'}).click();await expect(page.getByText('Synthetic publication',{exact:false})).toBeVisible();await expect(page.getByRole('link',{name:'Original publication'})).toHaveAttribute('href','https://example.org/publication');await page.getByLabel('Context matches only').check();await expect(page.getByRole('heading',{name:'Synthetic therapy'})).toBeVisible();await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'/private/tmp/helix-workspace-desktop.png',fullPage:true,animations:'disabled'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/private/tmp/helix-workspace-mobile.png',fullPage:false,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.getByRole('button',{name:'Open navigation'}).click();await expect(page.getByRole('link',{name:'Reference sources'})).toBeVisible();
});
test('keeps unavailable evidence visible instead of presenting an empty success',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true,partial:true});await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();await page.getByRole('button',{name:'Run clinical pipeline'}).click();await page.getByRole('button',{name:'Mutation outcomes'}).click();await expect(page.getByText('provider unavailable',{exact:true})).toBeVisible();
});
test('queues, polls and loads persisted evidence',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true});await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();await page.getByRole('button',{name:'Run clinical pipeline'}).click();await page.getByRole('button',{name:'Load saved evidence'}).click();await expect(page.getByText('1 context-matched records saved.',{exact:false})).toBeVisible();
});
test('shows a stale-worker skip reason and requests a fresh run on retry',async({page})=>{
  await mockApi(page,{hasCase:true,hasProfile:true});
  let failed=true;
  await page.route('**/api/v1/analyses/analysis:test/status',route=>route.fulfill({status:200,json:{success:true,data:{analysisId:'analysis:test',status:failed?'FAILED':'COMPLETED',modules:failed?[{moduleId:'clinicalEvidence',status:'SKIPPED',skipReason:'MODULE_UNAVAILABLE',errors:[]}]:[]}}}));
  await page.route('**/api/v1/analyses/analysis:test/clinical-evidence',route=>failed?route.fulfill({status:404,json:{success:false,error:{message:'Report unavailable'}}}):route.fulfill({status:200,json:{success:true,data:result}}));
  await signIn(page);await page.getByRole('button',{name:'Open '+researchCase.displayLabel}).click();
  await page.getByRole('button',{name:'Run clinical pipeline'}).click();
  await expect(page.getByRole('alert').getByText('MODULE_UNAVAILABLE',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('did not have the clinical-evidence module loaded');
  failed=false;
  const next=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/analyses'));
  await page.getByRole('button',{name:'Run clinical pipeline'}).click();
  expect((await next).postDataJSON().independentRerun).toBe(true);
  await expect(page.getByRole('heading',{name:'Synthetic therapy'})).toBeVisible();
});
