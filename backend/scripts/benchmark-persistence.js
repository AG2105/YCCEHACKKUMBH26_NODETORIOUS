import {Buffer} from 'node:buffer';
import {performance} from 'node:perf_hooks';
import {resourceUsage} from 'node:process';
import {isolatedMongo} from '../tests/helpers/isolatedMongo.js';
import {caseService} from '../src/modules/cases/cases.service.js';
import {profileService} from '../src/modules/profiles/profiles.service.js';
import {normalizeMutationFile} from '../src/modules/ingestion/ingestion.service.js';
const db=await isolatedMongo();
try{
 const cases=caseService(db.models),profiles=profileService(db.models);
 for(const count of [1000,10000,100000]){
  const c=await cases.createCase({displayLabel:`SYNTHETIC benchmark ${count}`});
  const buffer=Buffer.from('##fileformat=VCFv4.2\n##reference=GRCh38\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSYNTHETIC\n'+Array.from({length:count},(_,i)=>`1\t${i+1}\t.\tC\tT\t.\tPASS\t.\tGT\t0/1`).join('\n')+'\n');
  const start=performance.now();
  let normalized=await normalizeMutationFile({name:'synthetic.vcf',buffer},{caseId:c.caseId,limits:{outputBytes:256*1024*1024}});
  const normalizationMs=performance.now()-start;
  const persistStart=performance.now();
  const result=await profiles.persistMutationProfile(c.caseId,normalized);normalized=null;
  const persistenceMs=performance.now()-persistStart;
  const id=result.profile.profileId,storedCount=await db.models.Mutation.countDocuments({profileId:id});
  if(storedCount!==count)throw new Error('Stored benchmark count mismatch');
  const readStart=performance.now();const page=await profiles.listMutations(id,{page:1,limit:100});const paginationMs=performance.now()-readStart;
  const reconstructStart=performance.now();const canonical=await profiles.getCanonicalMutationProfile(id);const reconstructionMs=performance.now()-reconstructStart;
  if(canonical.mutations.length!==count||page.items.length!==100)throw new Error('Retrieval benchmark count mismatch');
  console.log(JSON.stringify({records:count,normalizationMs:Math.round(normalizationMs),persistenceMs:Math.round(persistenceMs),mutationInsertionMs:Math.round(result.metrics.mutationInsertionMs),insertionThroughputRecordsPerSecond:Math.round(count/(result.metrics.mutationInsertionMs/1000)),paginationMs:Math.round(paginationMs),reconstructionMs:Math.round(reconstructionMs),storedCount,peakRssMiB:Math.round(resourceUsage().maxRSS/1024)}));
 }
}finally{await db.close();}
