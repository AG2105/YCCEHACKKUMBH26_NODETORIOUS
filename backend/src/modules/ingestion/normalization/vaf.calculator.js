import { requireValue } from '../ingestion.errors.js';
import { numeric } from './primitives.js';
export function calculateVaf({ reference, alternate, depth, reported, alleleDepths, biallelic = true }) {
  reference = numeric(reference, true); alternate = numeric(alternate, true); depth = numeric(depth, true); reported = numeric(reported);
  requireValue(reported === null || reported <= 1, 'Reported VAF must be between zero and one');
  if (alleleDepths) { alleleDepths = alleleDepths.map(x => numeric(x, true)); if (alleleDepths.every(x => x !== null)) depth ??= alleleDepths.reduce((a,b) => a+b, 0); }
  if (depth === null && biallelic && reference !== null && alternate !== null) depth = reference + alternate;
  requireValue(depth === null || [reference, alternate].every(x => x === null || x <= depth), 'Read count exceeds total depth');
  const calculated = depth > 0 && alternate !== null ? alternate / depth : null;
  return { referenceReadCount: reference, alternateReadCount: alternate, totalReadDepth: depth, vaf: calculated ?? reported, method: calculated !== null ? 'calculated' : reported !== null ? 'reported' : 'unavailable', inconsistent: calculated !== null && reported !== null && Math.abs(calculated - reported) > 0.05 };
}
