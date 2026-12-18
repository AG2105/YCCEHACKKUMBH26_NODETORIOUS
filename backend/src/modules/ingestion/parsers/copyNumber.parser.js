import { parse } from 'csv-parse/sync';
import { readInput } from '../upload/fileValidator.js';
import { numeric, chromosome, resolveBuild } from '../normalization/primitives.js';
import { IngestionError, requireValue } from '../ingestion.errors.js';
import { validateContract } from '../../../contracts/validator.js';
export async function parseCopyNumberFile(input, options = {}) {
  const file = await readInput(input, options);
  requireValue(['CSV','TSV'].includes(file.format), 'Expected supplementary CSV/TSV');
  const selectedSamples=options.selectedSamples
    ??(options.selectedSample?[options.selectedSample]:[]);
  requireValue(Array.isArray(selectedSamples)&&selectedSamples.length>0&&selectedSamples.length<=16
    &&new Set(selectedSamples).size===selectedSamples.length,
  'Select one or more copy-number samples');
  const required = ['sample_id','chromosome','start_position','end_position','total_copy_number','minor_copy_number','major_copy_number','genome_build'];
  let rows;
  try { rows = parse(file.text, { columns: headers => { requireValue(required.every(k => headers.includes(k)) && new Set(headers).size === headers.length, 'Invalid copy-number headers'); return headers; }, delimiter: file.format === 'CSV' ? ',' : '\t', skip_empty_lines:true, bom:true, max_record_size: 65536 }); } catch { throw new IngestionError('Invalid copy-number table'); }
  requireValue(rows.length <= file.limits.records, 'Copy-number record limit exceeded');
  const segments = rows.map(row => {
    requireValue(selectedSamples.includes(row.sample_id), 'Copy-number sample differs from selected tumour samples');
    const segment = { schemaVersion:'1.0.0', sampleId:row.sample_id, chromosome:chromosome(row.chromosome), startPosition:numeric(row.start_position,true), endPosition:numeric(row.end_position,true), totalCopyNumber:numeric(row.total_copy_number), minorCopyNumber:numeric(row.minor_copy_number), majorCopyNumber:numeric(row.major_copy_number), genomeBuild:resolveBuild([row.genome_build],options.genomeBuild), confidence:null, provenance:{ schemaVersion:'1.0.0', sources:[], softwareVersion:'ingestion-1', notes:[`${file.fileId}:1-based-closed`] } };
    requireValue(validateContract('CopyNumberSegment',segment).valid, 'Invalid copy-number interval or measurements');
    return segment;
  });
  const index = new Map();
  for (const segment of segments) {
    const key=`${segment.sampleId}\u0000${segment.chromosome}`;
    const list = index.get(key) ?? [];
    list.push(segment);
    index.set(key,list);
  }
  for (const list of index.values()) { list.sort((a,b) => a.startPosition-b.startPosition); for(let i=1;i<list.length;i++) requireValue(list[i].startPosition > list[i-1].endPosition, 'Overlapping copy-number segments are ambiguous'); }
  return { segments, index, file };
}
export function matchSegment(index, mutation) {
  const list = index.get(`${mutation.sampleId}\u0000${mutation.chromosome}`)
    ?? index.get(mutation.chromosome) ?? [];
  let lo=0, hi=list.length-1, found=null;
  while(lo<=hi) { const mid=(lo+hi)>>1; if(list[mid].startPosition <= mutation.position) {found=list[mid];lo=mid+1;} else hi=mid-1; }
  return found && found.endPosition >= mutation.endPosition ? found : null;
}
