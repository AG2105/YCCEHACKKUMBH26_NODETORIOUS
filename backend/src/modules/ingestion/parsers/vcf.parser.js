import VCF from '@gmod/vcf';
import { requireValue } from '../ingestion.errors.js';
export function parseVcf(file) {
  const header = file.lines.filter(line => line.startsWith('#')).join('\n');
  const fields = file.lines.find(line => line.startsWith('#CHROM')).split('\t');
  requireValue(fields.slice(0,8).join('\t') === '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO', 'Invalid VCF columns');
  const samples = fields.slice(9);
  requireValue(new Set(samples).size === samples.length, 'Duplicate VCF samples');
  const parser = new VCF({ header });
  const records = file.lines.map((text,i) => ({text,line:i+1})).filter(x => x.text.trim() && !x.text.startsWith('#'));
  requireValue(records.length <= file.limits.records, 'Record count limit exceeded');
  const builds = [...header.matchAll(/^##reference=(.+)$/gm)].map(x => x[1]);
  return { fields, samples, builds, rows: records.map(x => ({ ...x, malformed: x.text.split('\t').length !== fields.length })), parser, header };
}
