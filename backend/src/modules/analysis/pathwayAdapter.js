import { StringClient } from '../../integrations/string/stringClient.js';
import { ReactomeClient } from '../../integrations/reactome/reactomeClient.js';
import { MlClient } from '../../clients/ml.js';
import { ExecutionFailure } from './state.js';
import { validateContract } from '../../contracts/validator.js';
import { envelope } from './scientificAdapters.js';
export function registerPathwayAdapter(registry,{string=new StringClient(),reactome=new ReactomeClient(),ml=new MlClient(process.env.SIGNATURE_ML_SERVICE_URL??'http://localhost:8001')}={}) {
 registry.register('pathways',{moduleVersion:'unit-seed-pagerank-1',hardDependencies:['annotations'],optionalDependencies:[],idempotent:true,maxAttempts:1,timeoutMs:300000,readiness:async({profile})=>{
  try {await ml.health();return {ready:profile.mutations.length>0,reason:'MISSING_INPUT_FIELDS'};}catch{return {ready:false,reason:'SERVICE_UNAVAILABLE'};}
 },handler:async c=>{
  const projectedProfile=structuredClone(c.profile);
  const annotationsById=new Map((c.dependencyArtifacts.annotations?.data??[]).map(a=>[a.mutationId,a]));
  for(const mutation of projectedProfile.mutations){if(mutation.gene){mutation.gene=mutation.gene.toUpperCase();continue;}const row=annotationsById.get(mutation.mutationId);const symbols=[...new Set((row?.geneIdentifiers??[]).filter(g=>!/^ENSG[0-9]+$/.test(g)))];if(symbols.length===1)mutation.gene=symbols[0];}
  const genes=[...new Set(projectedProfile.mutations.map(m=>m.gene).filter(Boolean))];
  // Do not silently select arbitrary genes or call a huge live network genome-wide.
  if(genes.length>25)throw new ExecutionFailure('UNSUPPORTED_INPUT');
  const network=await string.fetchNetwork(genes,{minScore:700,addNodes:0,signal:c.signal});
  if(!network.edges.length)throw new ExecutionFailure('UNSUPPORTED_INPUT');
  const nodes=network.nodes.map(n=>n.geneSymbol),pathways=new Map();
  const nodePathways=new Array(nodes.length);
  let nextIndex=0;
  await Promise.all(Array.from({length:Math.min(4,nodes.length)},async()=>{while(nextIndex<nodes.length){const i=nextIndex++;nodePathways[i]=await reactome.fetchPathwaysForGene(nodes[i],{signal:c.signal});}}));
  for(let i=0;i<nodes.length;i++) {
   const gene=nodes[i];
   for(const row of nodePathways[i]){const p=pathways.get(row.pathwayId)??{pathwayId:row.pathwayId,name:row.name,genes:[]};p.genes.push(gene);pathways.set(p.pathwayId,p);}
  }
  if(!pathways.size)throw new ExecutionFailure('UNSUPPORTED_INPUT');
  const sourceReferences=[{database:'STRING',recordId:null,url:'https://string-db.org/',datasetVersion:null,retrievedAt:new Date().toISOString()},{database:'Reactome',recordId:null,url:'https://reactome.org/',datasetVersion:null,retrievedAt:new Date().toISOString()}];
  await c.reportProgress?.({percentage:50,stage:'executing'});
  const request={schemaVersion:'1.0.0',analysisId:c.analysisId,profile:projectedProfile};
  if(!validateContract('ProfileAnalysisRequest',request).valid)throw new ExecutionFailure('VALIDATION_ERROR');
  const data=await ml.executeBoundary('/api/v1/pathways/analyze','PathwayResult',{request,network:{nodes,edges:network.edges.map(e=>({source:e.sourceGene,target:e.targetGene,weight:e.normalizedWeight})),pathways:[...pathways.values()],version:'bounded-live-string-reactome',sourceReferences}},c.analysisId,c);
  return envelope(c,'unit-seed-pagerank-1',data,sourceReferences);
 }});return registry;
}
