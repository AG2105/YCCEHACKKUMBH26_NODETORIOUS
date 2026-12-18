import { optional } from '../normalization/primitives.js';
import { requireValue } from '../ingestion.errors.js';
export function parseMaf(file) {
  const lines = file.lines.map((text, i) => ({ text, line: i + 1 })).filter(x => x.text.trim() && !x.text.startsWith('#'));
  requireValue(lines.length, 'Missing MAF header');
  const aliases = { Start_position: 'Start_Position', End_position: 'End_Position' };
  const fields = lines.shift().text.split('\t').map(field => aliases[field] ?? field);
  for (const key of ['Chromosome','Start_Position','End_Position','Reference_Allele','Tumor_Seq_Allele2','Tumor_Sample_Barcode']) requireValue(fields.includes(key), `Missing MAF column: ${key}`);
  requireValue(new Set(fields).size === fields.length, 'Duplicate MAF headers');
  requireValue(lines.length <= file.limits.records, 'Record count limit exceeded');
  const rows = lines.map(({text,line}) => { const values = text.split('\t'); const row = Object.fromEntries(fields.map((key,i) => [key,values[i]])); return { row, line, malformed: values.length !== fields.length }; });
  return { fields, samples: [...new Set(rows.map(x => optional(x.row.Tumor_Sample_Barcode)).filter(Boolean))], builds: rows.map(x => x.row.NCBI_Build).filter(Boolean), rows };
}
