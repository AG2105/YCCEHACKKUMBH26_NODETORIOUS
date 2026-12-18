import {createHash} from 'node:crypto';
import {CbioPortalClient} from '../../integrations/cbioportal/cbioportal.client.js';
import {cohortSampleSchema,idSchema,versionSchema} from '../reference-data/contracts.js';
import {assertInput} from '../profiles/persistence.errors.js';
export function patientGroup(studyId,patientId){return /^TCGA-[A-Za-z0-9]{2}-[A-Za-z0-9]{4}$/.test(patientId)?`TCGA:patient:${patientId}`:`cbioportal:${studyId}:patient:${patientId}`;}
export function splitFor(groupId,seed,{train=.7,dev=.15}={}){const hash=createHash('sha256').update(`${seed}\0${groupId}`).digest('hex');const value=parseInt(hash.slice(0,13),16)/0x10000000000000;return value<train?'train':value<train+dev?'dev':'held_out';}
const numeric=value=>{if(value==null||String(value).trim()===''||/^(NA|N\/A|NAN)$/i.test(value))return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;};
export function clinicalOutcomes(attributes){const status=attributes.OS_STATUS?.trim().toUpperCase();return {overallSurvivalMonths:numeric(attributes.OS_MONTHS),overallSurvivalEvent:['1:DECEASED','DECEASED','1'].includes(status)?true:['0:LIVING','LIVING','0'].includes(status)?false:null};}
function attributeMap(rows,key,allowed){const map=new Map();for(const r of rows){if(!allowed.has(r[key]))continue;const values=map.get(r[key])??{};assertInput(!Object.hasOwn(values,r.clinicalAttributeId)||values[r.clinicalAttributeId]===r.value,'Conflicting clinical attribute values');values[r.clinicalAttributeId]=r.value;map.set(r[key],values);}return map;}
export function buildCohortRecords({study,profile,samples,mutations,sampleClinical=[],patientClinical=[],seed='med03-v1'}){
 const ids=new Set(samples.map(s=>s.sampleId));assertInput(ids.size===samples.length,'Duplicate cohort sample IDs');
 const patients=new Set(samples.map(s=>s.patientId));const sampleAttrs=attributeMap(sampleClinical,'sampleId',ids),patientAttrs=attributeMap(patientClinical,'patientId',patients);
 const bySample=new Map();for(const m of mutations){assertInput(ids.has(m.sampleId)&&(!m.studyId||m.studyId===study.studyId)&&(!m.molecularProfileId||m.molecularProfileId===profile.molecularProfileId),'Mutation references an unexpected cohort sample/profile');const list=bySample.get(m.sampleId)??[];list.push(m);bySample.set(m.sampleId,list);}
 return samples.map(s=>{
  assertInput(s.patientId&&s.studyId===study.studyId,'Sample patient/study identifiers are missing or mismatched');
  const attributes=sampleAttrs.get(s.sampleId)??{},patientAttributes=patientAttrs.get(s.patientId)??{};
  const rows=bySample.get(s.sampleId)??[];const groupId=patientGroup(study.studyId,s.patientId);
  const record=cohortSampleSchema.parse({schemaVersion:'1.0.0',sampleId:`cbioportal:${study.studyId}:sample:${s.sampleId}`,patientId:`cbioportal:${study.studyId}:patient:${s.patientId}`,groupId,studyId:study.studyId,sourceSampleId:s.sampleId,sourcePatientId:s.patientId,
   sampleType:s.sampleType??null,cancerType:attributes.CANCER_TYPE_DETAILED??attributes.CANCER_TYPE??study.cancerType?.name??null,genomeBuild:study.referenceGenome??null,
   split:splitFor(groupId,seed),genes:[...new Set(rows.map(m=>m.gene?.hugoGeneSymbol).filter(Boolean))].sort(),
   mutations:rows.map(m=>({gene:m.gene?.hugoGeneSymbol??null,entrezGeneId:m.entrezGeneId??null,chromosome:m.chr??null,position:m.startPosition??null,referenceAllele:m.referenceAllele??null,alternateAllele:m.variantAllele??null,proteinChange:m.proteinChange??null,mutationType:m.mutationType??null,genomeBuild:m.ncbiBuild??study.referenceGenome??null})),
   clinicalAttributes:attributes,patientAttributes,outcomes:clinicalOutcomes(patientAttributes),mutationCoverage:'RECORDED_VARIANTS_ONLY',
  });return record;
 });
}
export function buildFeatureExport(samples){const vocabulary=[...new Set(samples.filter(s=>s.split==='train').flatMap(s=>s.genes))].sort();const indices=new Map(vocabulary.map((gene,i)=>[gene,i]));return {vocabulary,rows:samples.map(s=>({sampleId:s.sampleId,groupId:s.groupId,split:s.split,mutatedGeneIndices:s.genes.filter(g=>indices.has(g)).map(g=>indices.get(g)),unseenGeneCount:s.genes.filter(g=>!indices.has(g)).length,label:s.cancerType,outcomes:s.outcomes}))};}
export async function importCohortDataset(store,{client=new CbioPortalClient(),studyId,molecularProfileId,datasetId,version,sourceVersion,licenseUrl='https://www.cbioportal.org/data_sets.jsp',sampleLimit=100,seed='med03-v1',signal}){
 idSchema.parse(datasetId);versionSchema.parse(version);assertInput(sourceVersion&&seed,'Explicit source version and split seed are required');assertInput(Number.isInteger(sampleLimit)&&sampleLimit>=1&&sampleLimit<=10000,'Sample limit must be between 1 and 10000');
 const study=await client.study(studyId,signal),profiles=await client.profiles(studyId,signal);
 const candidates=profiles.filter(p=>p.molecularAlterationType==='MUTATION_EXTENDED'&&p.studyId===studyId&&(!molecularProfileId||p.molecularProfileId===molecularProfileId));
 assertInput(candidates.length===1,'Choose an unambiguous MUTATION_EXTENDED molecular profile');const profile=candidates[0];
 const all=await client.samples(studyId,signal);const samples=all.filter(s=>s.sequenced===true).sort((a,b)=>a.sampleId.localeCompare(b.sampleId)).slice(0,sampleLimit);assertInput(samples.length>0,'No sequenced public samples found');
 // Only the chosen public sample IDs are submitted; uploaded patient profiles are never sent.
 const mutations=[];for(let i=0;i<samples.length;i+=100)mutations.push(...await client.mutations(profile.molecularProfileId,samples.slice(i,i+100).map(s=>s.sampleId),signal));
 const sampleClinical=await client.clinical(studyId,'SAMPLE',samples.map(s=>s.sampleId),signal),patientClinical=await client.clinical(studyId,'PATIENT',[...new Set(samples.map(s=>s.patientId))],signal);
 const records=buildCohortRecords({study,profile,samples,mutations,sampleClinical,patientClinical,seed});const features=buildFeatureExport(records);
 const counts={samples:records.length,patients:new Set(records.map(s=>s.groupId)).size,mutations:mutations.length,train:0,dev:0,held_out:0};for(const r of records)counts[r.split]++;
 const splitManifest={schemaVersion:'1.0.0',seed,algorithm:'sha256-patient-group-threshold-v1',fractions:{train:.7,dev:.15,held_out:.15},assignments:records.map(s=>({sampleId:s.sampleId,groupId:s.groupId,split:s.split}))};
 const sourceUrl=`https://www.cbioportal.org/study/summary?id=${encodeURIComponent(studyId)}`;
 return store.publish('cohorts',datasetId,version,{files:{'samples.ndjson':records,'features.ndjson':features.rows,'vocabulary.ndjson':features.vocabulary.map((gene,index)=>({gene,index})),'splits.ndjson':[splitManifest]},metadata:{source:'cBioPortal',sourceUrl,sourceVersion,licenseUrl,retrievedAt:new Date().toISOString(),coverage:{scope:samples.length===all.length?'complete_input':'bounded_subset',description:`${samples.length} sequenced samples selected by sorted sample ID from ${all.length} study samples; source mutations restricted to ${profile.molecularProfileId}.`},statistics:counts,
  metadata:{studyId,studyName:study.name,molecularProfileId:profile.molecularProfileId,sourceImportDate:study.importDate??null,sourceReferenceGenome:study.referenceGenome??null,publicationId:study.pmid??null,seed,splitAlgorithm:splitManifest.algorithm,splitManifestSha256:createHash('sha256').update(JSON.stringify(splitManifest)).digest('hex'),featureVocabulary:'TRAIN_SPLIT_ONLY',clinicalAttributesAvailable:sampleClinical.length,patientAttributesAvailable:patientClinical.length},
  warnings:['Patient-grouped deterministic splits are fixed before feature vocabulary construction.','Small subsets may have empty splits; no outcome-driven reseeding is performed.','Only train samples define feature columns; unseen dev/held-out genes are counted separately.','Zero in a sparse feature row means no recorded variant, not confirmed wild type.','Cell-line response datasets are not joined to patient outcomes.','Treatment-specific outcomes are not inferred from survival fields.'],
 }});
}
