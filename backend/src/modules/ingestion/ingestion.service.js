import { mlUrl, mlHeaders } from '../../clients/ml.transport.js';
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { readInput } from './upload/fileValidator.js';
import { parseMaf } from './parsers/maf.parser.js';
import { parseVcf } from './parsers/vcf.parser.js';
import { parseCopyNumberFile, matchSegment } from './parsers/copyNumber.parser.js';
import { normalizeRecord } from './normalization/mutation.normalizer.js';
import { resolveBuild, optional, chromosome } from './normalization/primitives.js';
import { requestJson } from '../../clients/http.js';
import { requireValue, IngestionError } from './ingestion.errors.js';
import { validateContract } from '../../contracts/validator.js';
import { generateQualityReport } from './quality/qualityReport.js';
import { evaluateModuleReadiness } from './quality/moduleReadiness.js';
export { parseCopyNumberFile, generateQualityReport, evaluateModuleReadiness };
async function parseInput(input, options) { const file=await readInput(input,options); requireValue(['MAF','VCF'].includes(file.format),'Expected mutation MAF or VCF'); return {file, parsed:file.format==='MAF'?parseMaf(file):parseVcf(file)}; }
export async function inspectMutationFile(input, options={}) { const {file,parsed}=await parseInput(input,options); return {format:file.format,sha256:file.hash,sampleIds:parsed.samples,availableFields:parsed.fields,genomeBuildDeclarations:[...new Set(parsed.builds)],sourceRows:parsed.rows.length,diagnostics:parsed.rows.filter(row=>row.malformed).slice(0,file.limits.diagnostics).map(row=>({line:row.line,message:'Incorrect column count'})),processingOptions:{singleSample:parsed.samples.length===1,explicitSelectionRequired:parsed.samples.length!==1,multiSampleSelectionSupported:parsed.samples.length>1&&parsed.samples.length<=16,referenceAwareNormalization:false}}; }
function mafRaw(r) {
  requireValue(!optional(r.Mutation_Status) || r.Mutation_Status.trim().toLowerCase()==='somatic','MAF call is not marked somatic');
  requireValue(!optional(r.Strand) || r.Strand==='+','Unsupported MAF strand');
  const alternatives=[...new Set([optional(r.Tumor_Seq_Allele2),optional(r.Tumor_Seq_Allele1)].filter(a=>a && a!==r.Reference_Allele))];
  requireValue(alternatives.length===1,'MAF requires one alternate with attributable read counts');
  return { chromosome:r.Chromosome, position:r.Start_Position,end:r.End_Position,ref:r.Reference_Allele,alt:alternatives[0],gene:r.Hugo_Symbol,geneId:r.Entrez_Gene_Id,transcriptId:r.Transcript_ID,consequence:r.Variant_Classification,proteinChange:optional(r.HGVSp_Short)??r.HGVSp,reference:r.t_ref_count,alternate:r.t_alt_count,depth:r.t_depth,reported:r.t_vaf,filters:optional(r.FILTER)?r.FILTER.split(';'):[]};
}
async function mafAnchors(rows, build) {
  const pending=[];
  for (const entry of rows) {
    if(entry.malformed)continue;
    try {
      const {chromosome:contig, position,end,ref,alt}=mafRaw(entry.row);
      if(ref==='-'||alt==='-')pending.push([entry.line,{chromosome:chromosome(contig),position,end,ref,alt}]);
    } catch(e) { if(!(e instanceof IngestionError))throw e; }
  }
  const anchored=new Map();
  let unavailable=false;
  for(let offset=0;offset<pending.length;offset+=5000) {
    const batch=pending.slice(offset,offset+5000);
    try {
      const response=await requestJson(mlUrl(process.env.SIGNATURE_ML_SERVICE_URL??'http://localhost:8001','/api/v2/maf/anchor'),{
        provider:'ML',method:'POST',timeoutMs:12000,maxBytes:4194304,headers:{...mlHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({build,rows:batch.map(([,variant])=>variant)}),
      });
      requireValue(Array.isArray(response.rows)&&response.rows.length===batch.length,'Invalid indel normalization response');
      for(const [i,value] of response.rows.entries())if(value)anchored.set(batch[i][0],value);
    } catch {unavailable=true;break;}
  }
  return {anchored,unavailable};
}
function vcfRaws(parsed,entry,sample) {
  const v=parsed.parser.parseLine(entry.text), data=v.SAMPLES()[sample]??{}, alts=v.ALT??[];
  requireValue(alts.length>0,'Missing alternate allele');
  const ad=data.AD;
  if(ad) requireValue(parsed.parser.getMetadata('FORMAT','AD')?.Number==='R' && ad.length===alts.length+1,'FORMAT AD must have Number=R and correct cardinality');
  if(data.DP) requireValue(Number(parsed.parser.getMetadata('FORMAT','DP')?.Number)===1 && data.DP.length===1,'FORMAT DP must have Number=1');
  const af=data.AF;
  if(af) requireValue(parsed.parser.getMetadata('FORMAT','AF')?.Number==='A' && af.length===alts.length,'FORMAT AF must have Number=A and correct cardinality');
  return alts.map((alt,i)=>({chromosome:v.CHROM,position:v.POS,ref:v.REF,alt,quality:v.QUAL,reference:ad?.[0],alternate:ad?.[i+1],alleleDepths:ad,depth:data.DP?.[0],reported:af?.[i],biallelic:alts.length===1,filters:v.FILTER==='PASS'?['PASS']:Array.isArray(v.FILTER)?v.FILTER:[]}));
}
export function buildMutationProfile(mutations, metadata, sourceFiles, segments, quality, warnings) {
  const sampleMetadata=Array.isArray(metadata)?metadata:[metadata];
  const identity=sampleMetadata.length===1?sampleMetadata[0]:sampleMetadata;
  const profile={schemaVersion:'1.0.0',profileId:`profile:${createHash('sha256').update(JSON.stringify([identity,sourceFiles])).digest('hex')}`,caseId:sampleMetadata[0].caseId,sampleMetadata,mutations,copyNumberSegments:segments,sourceFiles,dataQuality:quality,validationWarnings:warnings};
  requireValue(validateContract('MutationProfile',profile).valid,'Generated profile fails shared contract validation');return profile;
}
export async function normalizeMutationFile(input, options={}) {
  const {file,parsed}=await parseInput(input,options);
  const selectedSamples=options.selectedSamples
    ??(options.selectedSample?[options.selectedSample]:(parsed.samples.length===1?parsed.samples:[]));
  requireValue(Array.isArray(selectedSamples)&&selectedSamples.length>=1&&selectedSamples.length<=16
    &&new Set(selectedSamples).size===selectedSamples.length
    &&selectedSamples.every(sample=>parsed.samples.includes(sample)),
  'Select one or more explicit tumour samples from the available sample IDs');
  const selected=selectedSamples[0];
  const selectedRows=file.format==='MAF'
    ?parsed.rows.filter(e=>selectedSamples.includes(optional(e.row.Tumor_Sample_Barcode))):parsed.rows;
  const declarations=file.format==='MAF'?selectedRows.map(e=>e.row.NCBI_Build):parsed.builds;
  const build=resolveBuild(declarations,options.genomeBuild);
  const originalBuilds=[...new Set(declarations.filter(Boolean))];
  const caseId=options.caseId??options.metadata?.caseId??`case:${randomUUID()}`;
  const metadataBySample=options.metadataBySample??{};
  requireValue(metadataBySample&&typeof metadataBySample==='object'&&!Array.isArray(metadataBySample)
    &&Object.keys(metadataBySample).every(sample=>selectedSamples.includes(sample)),
    'Metadata supplied for an unselected sample');
  const sampleMetadata=selectedSamples.map(sampleId=>{
    const metadata={schemaVersion:'1.0.0',sampleId,caseId,cancerType:null,tumourPurity:null,ploidy:null,genomeBuild:build,sequencingType:null,sampleType:null,collectionTimePoint:null,metadata:{},...options.metadata,...metadataBySample[sampleId]};
    requireValue(metadata.sampleId===sampleId&&metadata.caseId===caseId&&metadata.genomeBuild===build,
      'Metadata identity/build conflicts with selected sample or case');
    requireValue(validateContract('SampleMetadata',metadata).valid,'Invalid sample metadata');
    return metadata;
  });
  if (sampleMetadata.length === 1 && !sampleMetadata[0].metadata.med03 && selectedRows.length) {
    const explicitlySomatic = file.format === 'MAF'
      ? selectedRows.every(entry => !entry.malformed && optional(entry.row.Mutation_Status)?.toLowerCase() === 'somatic')
      : parsed.samples.length === 1 && /^##INFO=<ID=SOMATIC,Number=0,Type=Flag(?:,|>)/m.test(parsed.header)
        && selectedRows.every(entry => !entry.malformed && entry.text.split('\t')[7].split(';').includes('SOMATIC'));
    if (explicitlySomatic) {
      const marker = file.format === 'MAF' ? 'Mutation_Status' : 'INFO/SOMATIC';
      sampleMetadata[0].metadata = {
        ...sampleMetadata[0].metadata,
        med03: { somaticOnly: true, provenance: `${file.format} ${marker} in ${file.fileId}` },
      };
    }
  }
  const warnings=[{code:'REFERENCE_UNVERIFIED',message:'No reference FASTA supplied. REF validation and indel left alignment remain unresolved.'}];
  const {anchored,unavailable}=file.format==='MAF'?await mafAnchors(selectedRows,build):{anchored:new Map(),unavailable:false};
  if(unavailable)warnings.push({code:'INDEL_ANCHOR_UNAVAILABLE',message:'Some native MAF indels could not be anchored using the indexed reference.'});
  const rowObservations=file.format==='MAF'?selectedRows.length:selectedRows.length*selectedSamples.length;
  const counts={totalInputRows:parsed.rows.length,selectedRows:rowObservations,parsedRows:0,acceptedRows:0,rejectedRows:0,unsupportedAlleles:0,rejectedAlleles:0,expandedAlleles:0,duplicateRecords:0};
  const diagnostics=[], mutations=[], provenance=[], seen=new Map();
  const note=(line,message)=>{if(diagnostics.length<file.limits.diagnostics)diagnostics.push({line,message});};
  for(const entry of selectedRows) {
    const rowSamples=file.format==='MAF'?[optional(entry.row.Tumor_Sample_Barcode)]:selectedSamples;
    for(const sampleId of rowSamples) {
      let raws;
      try { requireValue(!entry.malformed,'Row has incorrect column count'); raws=file.format==='MAF'?[mafRaw(entry.row)]:vcfRaws(parsed,entry,sampleId);counts.parsedRows++; }
      catch {counts.rejectedRows++;note(entry.line,'Malformed row or invalid FORMAT cardinality');continue;}
      let accepted=false;
      for(let i=0;i<raws.length;i++) {const raw=raws[i];
        requireValue(counts.expandedAlleles < file.limits.records,'Expanded allele count limit exceeded');
        counts.expandedAlleles++;
        try {
          const samplePart=selectedSamples.length>1?`:sample:${sampleId}`:'';
          const sourceRecordId=`${file.fileId}:line:${entry.line}${samplePart}:alt:${i+1}`;
          const anchor=anchored.get(entry.line);
          const normalized=normalizeRecord(anchor?{...raw,...anchor}:raw,sampleId,build,sourceRecordId), m=normalized.mutation;
          provenance.push({mutationId:m.mutationId,sourceRecordId,line:entry.line,original:{position:raw.position,end:raw.end??null,referenceAllele:raw.ref,alternateAllele:raw.alt,genomeBuildDeclarations:originalBuilds},vafMethod:normalized.vafMethod,referenceNormalization:anchor?'REFERENCE_ANCHORED_NOT_LEFT_ALIGNED':normalized.referenceNormalization});
          if(normalized.inconsistentVaf)note(entry.line,'Reported and calculated VAF differ by more than 0.05; calculated value retained');
          if(seen.has(m.mutationId)) {counts.duplicateRecords++; const previous=seen.get(m.mutationId); if(['vaf','totalReadDepth','referenceReadCount','alternateReadCount'].some(k=>previous[k]!==m[k]))note(entry.line,'Duplicate has conflicting measurements; first record retained, no averaging');}
          else {seen.set(m.mutationId,m);mutations.push(m);} accepted=true;
        } catch(e) {counts.rejectedAlleles++; if(/Unsupported allele/.test(e.message))counts.unsupportedAlleles++;note(entry.line,e instanceof IngestionError?e.message:'Invalid variant fields');}
      }
      if(accepted)counts.acceptedRows++;else counts.rejectedRows++;
    }
  }
  if(!mutations.length) { const error=new IngestionError('No valid normalized mutations remain; inspect diagnostic examples'); error.details=diagnostics.map(d=>({path:`line:${d.line}`,message:d.message})); throw error; }
  let segments=[], copyFile;
  if(options.copyNumberInput) {const copy=await parseCopyNumberFile(options.copyNumberInput,{...options,genomeBuild:build,selectedSample:selected,selectedSamples});segments=copy.segments;copyFile=copy.file;for(const m of mutations){const s=matchSegment(copy.index,m);if(s){m.totalCopyNumber=s.totalCopyNumber;m.minorCopyNumber=s.minorCopyNumber;}}}
  const sourceFile=f=>({fileId:f.fileId,format:f.format,sha256:f.hash,genomeBuild:build,sourceVersion:null});
  const profile=buildMutationProfile(mutations,sampleMetadata,[sourceFile(file),...(copyFile?[sourceFile(copyFile)]:[])],segments,{recordCount:counts.selectedRows,acceptedCount:counts.acceptedRows,rejectedCount:counts.rejectedRows,notes:['Counts are selected sample-row observations; allele expansion and deduplication are separate.']},warnings);
  const result={profile,quality:generateQualityReport(profile,counts,diagnostics),readiness:evaluateModuleReadiness(profile),provenance,missingColumns:file.format==='MAF'?['Hugo_Symbol','Entrez_Gene_Id','NCBI_Build','t_depth','t_ref_count','t_alt_count','HGVSp_Short','Transcript_ID'].filter(k=>!parsed.fields.includes(k)):[],warnings};
  requireValue(Buffer.byteLength(JSON.stringify(result))<=file.limits.outputBytes,'Output size limit exceeded; split the input into smaller files');
  return result;
}
