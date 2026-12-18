import { TextDecoder } from 'node:util';
import { readFile, stat } from 'node:fs/promises';
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { IngestionError, requireValue } from '../ingestion.errors.js';
import { ingestionLimits } from '../ingestion.constants.js';
const unzip = promisify(gunzip);
export async function readInput(input, options = {}) {
  const limits = { ...ingestionLimits(), ...options.limits };
  const name = input.name ?? input.path ?? '';
  requireValue(/\.(maf(?:\.gz)?|vcf|vcf\.gz|csv|tsv)$/i.test(name), 'Supported extensions: .maf, .maf.gz, .vcf, .vcf.gz, .csv, .tsv');
  if (input.path) requireValue((await stat(input.path)).size <= limits.fileBytes, 'File size limit exceeded');
  const bytes = input.buffer ?? await readFile(input.path);
  requireValue(bytes.length <= limits.fileBytes, 'File size limit exceeded');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const gzip = bytes[0] === 31 && bytes[1] === 139;
  requireValue(gzip === /\.gz$/i.test(name), 'Gzip content and extension must agree');
  let decoded = bytes;
  if (gzip) { try { decoded = await unzip(bytes, { maxOutputLength: limits.decompressedBytes }); } catch { throw new IngestionError('Invalid gzip or decompressed size limit exceeded'); } }
  requireValue(decoded.length <= limits.decompressedBytes, 'Decompressed size limit exceeded');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(decoded).replace(/^\uFEFF/, ''); } catch { throw new IngestionError('Input must be UTF-8 text'); }
  const lines = text.split(/\r?\n/);
  requireValue(lines.every(line=>line.length<=65536),'Line exceeds 64 KiB text limit');
  const header = lines.find(line => line.trim() && !line.startsWith('#')) ?? '';
  const format = /^##fileformat=VCFv4\./m.test(text) && /^#CHROM\t/m.test(text) ? 'VCF' : /^Start_[Pp]osition$/m.test(header.split('\t').join('\n')) && header.split('\t').includes('Reference_Allele') ? 'MAF' : /^sample_id[,\t]/.test(header) ? (header.includes('\t') ? 'TSV' : 'CSV') : null;
  requireValue(format, 'Unrecognized genomic file content or missing required header');
  requireValue(format === 'VCF' ? /\.vcf(?:\.gz)?$/i.test(name) : format === 'MAF' ? /\.maf(?:\.gz)?$/i.test(name) : /\.(csv|tsv)$/i.test(name), 'Extension does not match detected content');
  return { text, lines, format, hash, limits, fileId: `file:${hash}` };
}
