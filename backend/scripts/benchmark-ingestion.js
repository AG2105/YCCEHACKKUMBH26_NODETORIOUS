import { Buffer } from 'node:buffer';
import {normalizeMutationFile} from '../src/modules/ingestion/ingestion.service.js';
import {performance} from 'node:perf_hooks';
import {resourceUsage} from 'node:process';
for(const count of [1000,10000,100000]){
 const header='##fileformat=VCFv4.2\n##reference=GRCh38\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSYNTHETIC\n';
 const buffer=Buffer.from(header+Array.from({length:count},(_,i)=>`1\t${i+1}\t.\tC\tT\t.\tPASS\t.\tGT\t0/1`).join('\n')+'\n');
 const start=performance.now();
 const result=await normalizeMutationFile({name:'synthetic.vcf',buffer},{limits:{outputBytes:256*1024*1024}});
 console.log(JSON.stringify({records:count,inputBytes:buffer.length,elapsedMs:Math.round(performance.now()-start),peakRssMiB:Math.round(resourceUsage().maxRSS/1024),valid:result.profile.mutations.length,rejected:result.quality.rejectedRows,correct:result.profile.mutations.length===count,outputLimitMiB:256}));
}
