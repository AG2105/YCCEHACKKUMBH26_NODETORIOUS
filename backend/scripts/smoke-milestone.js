// Real Express + independent worker + actual Python services; disposable synthetic MongoDB only.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isolatedMongo } from '../tests/helpers/isolatedMongo.js';
import { validateContract } from '../src/contracts/validator.js';
const backend=fileURLToPath(new URL('../',import.meta.url)),root=fileURLToPath(new URL('../../',import.meta.url));
const python=process.env.MED03_PYTHON??'python3',children=[],records=[];
async function port(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
const db=await isolatedMongo(),[apiPort,scientificPort,clonalPort]=await Promise.all([port(),port(),port()]);
const env={...process.env,NODE_ENV:'test',JWT_SECRET:randomBytes(32).toString('hex'),MONGODB_URI:db.server.getUri(db.connection.name),PORT:String(apiPort),SIGNATURE_ML_SERVICE_URL:`http://127.0.0.1:${scientificPort}`,CLONAL_ML_SERVICE_URL:`http://127.0.0.1:${clonalPort}`,SIGNATURE_ML_ENABLED:'false',CIVIC_API_KEY:'',CIVIC_OFFLINE:'false',CIVIC_SNAPSHOT_PATH:'',ANALYSIS_WORKER_POLL_INTERVAL_MS:'100',ANALYSIS_WORKER_HEARTBEAT_MS:'1000',ANALYSIS_WORKER_LEASE_MS:'30000',PYTHONPATH:`${root}:${root}/ml`};
function start(command,args,cwd){const c=spawn(command,args,{cwd,env,stdio:['ignore','pipe','pipe']});children.push(c);c.stdout.on('data',()=>{});c.stderr.on('data',()=>{});return c;}
const origin=`http://127.0.0.1:${apiPort}`;let token;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
async function call(method,path,body,auth=token){const response=await globalThis.fetch(origin+path,{method,headers:{...(auth?{Authorization:`Bearer ${auth}`} :{}),...(body&&!(body instanceof globalThis.FormData)?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:body instanceof globalThis.FormData?body:JSON.stringify(body),signal:globalThis.AbortSignal.timeout(120000)});return {status:response.status,body:await response.json()};}
function record(name,data){records.push({name,...data});console.log(JSON.stringify(records.at(-1)));}
const maf=Buffer.from('Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tt_ref_count\tt_alt_count\tt_depth\nBRAF\tGRCh38\t7\t140753336\t140753336\tA\tT\tSYNTHETIC_SMOKE\t60\t40\t100\nKRAS\tGRCh38\t12\t25245350\t25245350\tC\tA\tSYNTHETIC_SMOKE\t80\t20\t100\n');
const cn='sample_id,chromosome,start_position,end_position,total_copy_number,minor_copy_number,major_copy_number,genome_build\nSYNTHETIC_SMOKE,7,140753336,140753336,2,1,1,GRCh38\nSYNTHETIC_SMOKE,12,25245350,25245350,2,1,1,GRCh38\n';
function upload(options){const form=new globalThis.FormData();form.set('file',new globalThis.Blob([maf]),'synthetic.maf');form.set('copyNumber',new globalThis.Blob([cn]),'synthetic.csv');form.set('options',JSON.stringify(options));return form;}
async function terminal(id){for(let i=0;i<1800;i++){const r=await call('GET',`/api/v1/analyses/${id}`);assert(r.status===200,'Status failed');if(['COMPLETED','PARTIALLY_COMPLETED','FAILED','CANCELLED'].includes(r.body.data.status))return r.body.data;await delay(100);}throw new Error('Worker timeout');}
try {
 start(python,['-m','uvicorn','app.scientific_main:app','--host','127.0.0.1','--port',String(scientificPort),'--no-access-log'],root);
 start(python,['-m','uvicorn','app.clonal_main:app','--host','127.0.0.1','--port',String(clonalPort),'--no-access-log'],root);
 start(process.execPath,['src/server.js'],backend);start(process.execPath,['src/workers/analysis.worker.js'],backend);
 for(let i=0;i<200;i++){try{if((await call('GET','/api/v1/health')).status===200)break;}catch{/* Wait for local process startup. */}await delay(100);}
 assert((await call('GET','/api/v1/health')).status===200,'Startup failed');
 for(const p of [scientificPort,clonalPort])for(let i=0;i<200;i++){try{if((await globalThis.fetch(`http://127.0.0.1:${p}/health`)).ok)break;}catch{/* Wait for local process startup. */}await delay(100);}
 record('services',{express:true,independentWorker:true,scientificPort,clonalPort});
 const registration=await call('POST','/api/v1/auth/register',{email:'synthetic-smoke@example.invalid',password:randomBytes(24).toString('hex'),name:'Synthetic smoke'});assert(registration.status===201,'Registration failed');token=registration.body.data.token;
 const second=await call('POST','/api/v1/auth/register',{email:'other-synthetic@example.invalid',password:randomBytes(24).toString('hex'),name:'Other synthetic'});
 const c=await call('POST','/api/v1/cases',{displayLabel:'SYNTHETIC PUBLIC ALLELE SMOKE',cancerType:'melanoma'});assert(c.status===201,'Case creation failed');const caseId=c.body.data.caseId;
 const inspected=await call('POST','/api/v1/ingestion/normalize',upload({caseId,metadata:{tumourPurity:0.8,sequencingType:'WGS'}}));assert(inspected.status===200,'Normalization failed');
 const mutationMultiplicities=Object.fromEntries(inspected.body.data.profile.mutations.map(m=>[m.mutationId,1]));
 const p=await call('POST',`/api/v1/cases/${caseId}/profiles`,upload({metadata:{tumourPurity:0.8,sequencingType:'WGS',metadata:{clonality:{mutationMultiplicities}}}}));assert(p.status===201,'Profile persistence failed');const profileId=p.body.data.profile.profileId;
 const rejected=await call('GET',`/api/v1/profiles/${profileId}/mutations`,undefined,second.body.data.token);assert(rejected.status===404,'Cross-user access accepted');record('ownership',{crossUserStatus:rejected.status});
 const modules=['annotations','pathways','clonalEvolution','clinicalEvidence','knowledgeGraph','resistanceForecast','signatures','prediction'];
 const submitted=await call('POST',`/api/v1/profiles/${profileId}/analyses`,{modules,parameters:{resistanceForecast:{drugIds:['civic:therapy:1']}}});assert(submitted.status===202,'Analysis creation failed');const id=submitted.body.data.analysisId,run=await terminal(id);
 record('worker',{status:run.status,modules:run.modules.map(m=>({module:m.moduleId,status:m.status,skipReason:m.skipReason,errors:m.errors}))});
 for(const name of ['clonalEvolution','resistanceForecast','knowledgeGraph'])assert(run.modules.find(m=>m.moduleId===name)?.status==='COMPLETED',`Actual ${name} computation failed`);
 const report=await call('GET',`/api/v1/analyses/${id}/report`);assert(report.status===200&&validateContract('AnalysisResult',report.body.data.result).valid,'Report invalid');record('report',{status:report.status,aggregateStatus:report.body.data.result.status,canonical:true});
 const clonal=(await call('GET',`/api/v1/analyses/${id}/results/clonalEvolution`)).body.data.result.data;
 const fractions=Object.fromEntries(clonal.clones.map(x=>[x.cloneId,1/clonal.clones.length]));
 const netGrowthRatesPerDay=Object.fromEntries(clonal.clones.map(x=>[x.cloneId,0.01]));const drugKillRatesPerDay={'civic:therapy:1':Object.fromEntries(clonal.clones.map(x=>[x.cloneId,0.02]))};
 const simulated=await call('POST',`/api/v1/analyses/${id}/simulations`,{configuration:{exclusivePopulationFractions:fractions,scenarioConfiguration:{parameterProvenance:'hypothetical',netGrowthRatesPerDay,drugKillRatesPerDay},hypotheticalTherapySchedule:[{drugId:'civic:therapy:1',startTime:0,endTime:5,exposure:null,exposureUnit:null}],timePoints:[0,1,2,3,4,5,6,7,8,9,10],timeUnit:'days'}});
 assert(simulated.status===202,'Scenario creation failed');const simulationId=simulated.body.data.simulationId,scenario=await terminal(simulationId);assert(scenario.modules.find(m=>m.moduleId==='simulation')?.status==='COMPLETED','Simulation computation failed');
 const artifact=await call('GET',`/api/v1/analyses/${simulationId}/results/simulation`);assert(validateContract('ModuleResult',artifact.body.data.result).valid,'Simulation output invalid');record('simulation',{status:scenario.status,canonical:true,parentAnalysisId:id,researchOnly:true});
 const sse=await globalThis.fetch(`${origin}/api/v1/analyses/${id}/events`,{headers:{Authorization:`Bearer ${token}`,'Last-Event-ID':'1'}});const events=await sse.text();assert(events.includes('event: snapshot')&&events.includes('module.completed'),'SSE replay failed');record('sse',{status:sse.status,replayed:true});
 const capabilities=await globalThis.fetch(`http://127.0.0.1:${scientificPort}/capabilities`).then(r=>r.json());record('capabilities',capabilities);
 if(process.env.MED03_SMOKE_OUTPUT)await writeFile(process.env.MED03_SMOKE_OUTPUT,JSON.stringify(records,null,2));
} finally {
 for(const child of children.reverse()){child.kill('SIGTERM');if(child.exitCode===null)await Promise.race([once(child,'exit'),delay(10000).then(()=>child.kill('SIGKILL'))]);}
 await db.close();
}
