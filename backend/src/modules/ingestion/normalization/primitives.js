import { requireValue } from '../ingestion.errors.js';
export const missing = value => value === undefined || value === null || ['', '.', 'NA', 'N/A', 'NULL', 'NAN'].includes(String(value).trim().toUpperCase());
export const optional = value => missing(value) ? null : String(value).trim();
export function numeric(value, integer = false) { if (missing(value)) return null; const n = Number(value); requireValue(Number.isFinite(n) && n >= 0 && (!integer || Number.isSafeInteger(n)), 'Invalid non-negative numeric field'); return n; }
export function chromosome(value) { const c = String(value).replace(/^chr/i, '').toUpperCase().replace(/^M$/, 'MT'); requireValue(/^(?:[1-9]|1[0-9]|2[0-2]|X|Y|MT)$/.test(c), 'Unsupported chromosome/contig'); return c; }
export function genomeBuild(value) { if (missing(value)) return null; const build = { hg19: 'GRCh37', grch37: 'GRCh37', '37': 'GRCh37', hg38: 'GRCh38', grch38: 'GRCh38', '38': 'GRCh38' }[String(value).toLowerCase()]; requireValue(build, 'Unsupported genome build'); return build; }
export function resolveBuild(declarations, explicit) { const builds = [...new Set([...declarations, explicit].filter(x => !missing(x)).map(genomeBuild))]; requireValue(builds.length === 1, builds.length ? 'Conflicting genome-build declarations' : 'Genome build is required'); return builds[0]; }
