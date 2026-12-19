import { test, expect } from '@playwright/test';
const id='analysis:11111111-1111-1111-1111-111111111111';
const profileId='profile:11111111-1111-1111-1111-111111111111';
const caseId='case:11111111-1111-1111-1111-111111111111';
async function mock(page,{missing=false}={}) {
  let reads=0, submitted=null;
  await page.addInitScript(()=>sessionStorage.setItem('helix.session','synthetic-token'));
  await page.route('**/api/v1/**',async route=>{
    const path=new URL(route.request().url()).pathname.replace('/api/v1','');
    let data={};
    if(path==='/auth/me')data={user:{id:'synthetic-user',name:'Researcher',email:'test@example.org',role:'doctor'}};
    else if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:'event: snapshot\ndata: {"status":"RUNNING","sequence":1}\n\n'});
    else if(path.endsWith('/status')){reads++;data={analysisId:id,profileId,caseId,status:reads===1?'RUNNING':'PARTIALLY_COMPLETED',progress:reads===1?25:100,successfulCoverage:50,requiresRecovery:false,slots:[{moduleId:'cohortComparison',status:'COMPLETED',artifactId:'saved-cohort'},{moduleId:'clinicalEvidence',status:'FAILED',retryEligible:true,errors:[{code:'SERVICE_UNAVAILABLE',message:'Provider unavailable'}]}]};}
    else if(path===`/profiles/${profileId}`)data={profileId,caseId,createdAt:'2026-12-19T00:00:00Z',sourceFilename:'research.maf',genomeBuild:'GRCh38',mutationCount:1,sampleMetadata:[{sampleId:'S1',genomeBuild:'GRCh38'}]};
    else if(path.endsWith('/journey'))data={preset:'med03-1',included:['clinicalEvidence','cohortComparison'],excluded:missing?[{moduleId:'tumorResearch',status:'NEEDS_DATA',missing:['confirmation that these are verified somatic calls','source/provenance of the somatic calls']}]:[]};
    else if(path.endsWith('/report'))data={runStatus:'PARTIALLY_COMPLETED',result:{analysisId:id,profileId,status:'PARTIALLY_COMPLETED',mutationOverview:{mutationCount:1,genomeBuilds:['GRCh38']},provenance:{sources:[]}},moduleStates:[]};
    else if(path.endsWith('/summary'))data={schemaVersion:'1.0.0',analysisId:id,profileId,status:'PARTIALLY_COMPLETED',modules:[],researchOnly:true};
    else if(path===`/profiles/${profileId}/analyze`){submitted=route.request().postDataJSON();data={analysisId:id,profileId,status:'QUEUED'};}
    else if(path===`/cases/${caseId}`)data={caseId,displayLabel:'Synthetic UI validation',status:'ACTIVE'};
    else if(path==='/capabilities')data={schemaVersion:'capabilities-1',researchOnly:true,modules:[],unavailable:{}};
    await route.fulfill({json:{success:true,data}});
  });
  return {submitted:()=>submitted,reads:()=>reads};
}
test('terminal report and header converge after a quiet stream disconnect',async({page})=>{
  const tracker=await mock(page);
  await page.goto(`/app/analyses/${id}/report`);
  await expect(page.locator('.context-meta-row')).toContainText('PARTIALLY_COMPLETED');
  await expect(page.locator('.context-meta-row')).not.toContainText('RUNNING');
  await expect(page.getByRole('navigation',{name:'Analysis sections'}).getByRole('link')).toHaveText(['Overview','Signatures','Pathways','Clone Tree & Resistance','Evidence']);
  await expect(page.getByText('File: research.maf',{exact:false})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(tracker.reads()).toBeGreaterThanOrEqual(1);
});
test('uses source metadata without asking for somatic confirmation',async({page})=>{
  await mock(page,{missing:true});
  await page.goto(`/app/analyses/${id}`);
  await expect(page.getByRole('region',{name:'Explainable oncology board'})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:'I confirm these are verified somatic calls',exact:true})).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'Research call source'})).toHaveCount(0);
  await expect(page.getByText('No supported subtype prediction to explain.',{exact:false})).toBeVisible();
});

test('opens every visualizer on the results page without selecting a tool',async({page})=>{
  await mock(page);
  await page.goto(`/app/analyses/${id}`);
  const board=page.getByRole('region',{name:'All visualizers',exact:true});
  await expect(board).toBeVisible();
  for(const name of ['Mutational signatures','Pathway networks','Clone tree and resistance','3D tumour','Genome browser','Protein structures','Knowledge graph','Clinical evidence']) {
    await expect(board.getByRole('region',{name:`${name} visualizer`,exact:true})).toBeVisible();
  }
  await expect(board.getByText('No completed clonal analysis',{exact:true})).toBeVisible();
});

test('oncology board displays persisted SHAP contributions with an explicit baseline',async({page})=>{
  await mock(page);
  await page.route('**/analyses/*/status',route=>route.fulfill({json:{success:true,data:{analysisId:id,profileId,caseId,status:'COMPLETED',slots:[{moduleId:'tumorResearch',status:'COMPLETED'}]}}}));
  const shap={status:'completed',method:'SHAP PermutationExplainer',baseValue:-1,predictionValue:0.5,additivityResidual:0,output:'Calibrated Basal-vs-Other log odds',baseline:'Single reference vector of training feature means',features:[{feature:'gene:TP53',value:1,referenceValue:0.2,shapValue:1.5,source:'Observed gene indicator'}],limitations:['Attribution does not establish causation.']};
  await page.route('**/analyses/*/results/tumorResearch',route=>route.fulfill({json:{success:true,data:{result:{status:'COMPLETED',data:{stages:{prediction:{status:'completed',reasons:[],data:{predicted_class:'Basal',basal_probability:0.622,model_version:'synthetic-SHAP-fixture',explanation:{shap}}}}}}}}}));
  await page.goto(`/app/analyses/${id}`);
  const board=page.getByRole('region',{name:'Explainable oncology board'});
  await expect(board.getByText('SHAP PermutationExplainer',{exact:true})).toBeVisible();
  await expect(board.getByText('Single reference vector of training feature means',{exact:true})).toBeVisible();
  await expect(board.getByText('Reference score -1.0000',{exact:false})).toContainText('model score 0.5000');
  await board.getByText('All SHAP values and observed inputs',{exact:true}).click();
  await expect(board.getByRole('cell',{name:'gene:TP53',exact:true})).toBeVisible();
  await expect(board.getByText('Attribution does not establish causation.',{exact:true})).toBeVisible();
});
