import { buildBiologicalKnowledgeGraph } from '../genomics/knowledgeGraph.service.js';
import { createHash } from 'node:crypto';
import { provenance, envelope } from './scientificAdapters.js';
export function combinedGraph(context) {
 const nodes=new Map(),edges=new Map(),sources=[];
 const node=(id,type,label)=>{nodes.set(id,{id,type,label});return id;};
 const link=(source,target,relationship,evidence=[])=>{const id=`edge:${createHash('sha256').update(JSON.stringify([source,target,relationship])).digest('hex')}`;edges.set(id,{id,source,target,relationship,supportingEvidenceIds:evidence});};
 // Reuse Vedansh's source graph, with an explicit canonical identity/relation adapter.
 const biological=buildBiologicalKnowledgeGraph({sampleId:context.profile.sampleMetadata[0].sampleId,annotatedMutations:context.profile.mutations});
 const translated=new Map();
 for(const {data} of biological.nodes){const id=data.type==='Mutation'?`mutation:${encodeURIComponent(data.mutationId)}`:data.type==='Gene'?`gene:symbol:${encodeURIComponent(data.label)}`:null;if(id){translated.set(data.id,id);node(id,data.type,data.label);}}
 for(const {data} of biological.edges){const source=translated.get(data.source),target=translated.get(data.target);if(source&&target&&data.relationship==='AFFECTS_GENE')link(source,target,'AFFECTS');}

 for(const artifact of Object.values(context.dependencyArtifacts))sources.push(...artifact.provenance.sources);
 for(const annotation of context.dependencyArtifacts.annotations?.data??[]) {
  for(const gene of annotation.geneIdentifiers){if(!/^ENSG[0-9]+$/.test(gene))continue;const g=node(`gene:Ensembl:${gene}`,'Gene',gene);link(node(`mutation:${encodeURIComponent(annotation.mutationId)}`,'Mutation',annotation.mutationId),g,'AFFECTS');for(const p of annotation.geneIdentifiers.filter(x=>/^ENSG[0-9]+$/.test(x)).length===1?annotation.proteinAnnotations:[])link(g,node(`protein:Ensembl:${p.proteinId}`,'Protein',p.proteinId),'ENCODES');}
 }
 for(const p of context.dependencyArtifacts.pathways?.data.pathways??[]){const id=node(`pathway:Reactome:${p.pathwayId}`,'Pathway',p.name);for(const gene of p.affectedGenes)link(node(`gene:symbol:${encodeURIComponent(gene)}`,'Gene',gene),id,'PARTICIPATES_IN');}
 for(const clone of context.dependencyArtifacts.clonalEvolution?.data.clones??[]){const id=node(`clone:${encodeURIComponent(context.analysisId)}:${encodeURIComponent(clone.cloneId)}`,'Clone',clone.cloneId);for(const mid of clone.mutationIds)link(id,node(`mutation:${encodeURIComponent(mid)}`,'Mutation',mid),'CONTAINS');if(clone.parentCloneId)link(id,node(`clone:${encodeURIComponent(context.analysisId)}:${encodeURIComponent(clone.parentCloneId)}`,'Clone',clone.parentCloneId),'DESCENDS_FROM');}
 for(const e of context.dependencyArtifacts.clinicalEvidence?.data??[]){const id=node(`evidence:${encodeURIComponent(e.evidenceId)}`,'Evidence',e.evidenceId);for(const m of e.molecularProfile.mutationIds)link(node(`mutation:${encodeURIComponent(m)}`,'Mutation',m),id,'ASSOCIATED_WITH',[e.evidenceId]);for(const d of e.therapyIds)link(id,node(`drug:${encodeURIComponent(d)}`,'Drug',d),'ASSOCIATED_WITH',[e.evidenceId]);sources.push({database:e.sourceDatabase,recordId:e.sourceRecordId,url:e.sourceUrl,datasetVersion:e.datasetVersion,retrievedAt:e.retrievedAt});for(const publication of e.publicationIds)link(id,node(`publication:${encodeURIComponent(publication)}`,'Publication',publication),'CITES',[e.evidenceId]);}
 return {schemaVersion:'1.0.0',nodes:[...nodes.values()],edges:[...edges.values()],metadata:{graphId:`graph:${context.analysisId}`,version:'combined-1',description:'Source grounded associations from available artifacts; no inferred drug benefit. Canonical pathway artifacts do not retain raw PPI edges',provenance:provenance(sources)}};
}
export function registerGraphAdapter(registry) {
 return registry.register('knowledgeGraph',{moduleVersion:'combined-graph-1',hardDependencies:[],optionalDependencies:['annotations','pathways','clonalEvolution','clinicalEvidence'],idempotent:true,maxAttempts:1,timeoutMs:30000,readiness:({profile})=>({ready:profile.mutations.length>0,reason:'MISSING_INPUT_FIELDS'}),handler:async c=>{const data=combinedGraph(c);return envelope(c,'combined-graph-1',data,data.metadata.provenance.sources);}});
}
