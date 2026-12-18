import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';
import { evaluateModuleReadiness } from '../src/modules/ingestion/quality/moduleReadiness.js';
import { liveModuleReadiness } from '../src/modules/analysis/readiness.js';
import { configuredClonalProfile, registerClonalAdapters } from '../src/modules/analysis/clonal.adapters.js';

function profile() {
  const p = JSON.parse(readFileSync(new URL('../../contracts/fixtures/MutationProfile.valid.json', import.meta.url)));
  p.sampleMetadata[0].tumourPurity = .8;
  p.sampleMetadata[0].sequencingType = 'WGS';
  p.sampleMetadata[0].metadata = {};
  p.copyNumberSegments = [];
  for (const m of p.mutations) Object.assign(m, { chromosome: '1', vaf: .2, totalCopyNumber: 2, minorCopyNumber: null, totalReadDepth: null, referenceReadCount: null, alternateReadCount: null, filters: ['PASS'] });
  return p;
}

describe('live readiness matches implemented scientific adapters', () => {
  it('does not block live networks or annotations on resources missing at import', () => {
    const p = profile();
    p.sampleMetadata[0].cancerType = null;
    p.mutations.forEach(m => { m.gene = null; m.proteinChange = null; });
    const r = evaluateModuleReadiness(p);
    expect(r.pathways.status).toBe('INPUT_READY');
    expect(r.clinicalEvidence.status).toBe('INPUT_READY');
    expect(r.signatures.missingPrerequisites).toEqual([]);
    expect(r.clonalEvolution.status).toBe('CONFIGURATION_REQUIRED');
  });
  it('accepts unique covering total-CN segments without requiring minor CN or read counts', () => {
    const p = profile(), m = p.mutations[0];
    m.totalCopyNumber = null;
    p.copyNumberSegments = [{sampleId:m.sampleId, genomeBuild:m.genomeBuild, chromosome:m.chromosome, startPosition:m.position, endPosition:m.endPosition, totalCopyNumber:2}];
    expect(evaluateModuleReadiness(p).clonalEvolution.missingPrerequisites).toEqual(['explicit mutation multiplicity']);
    p.copyNumberSegments.push({...p.copyNumberSegments[0]});
    expect(evaluateModuleReadiness(p).clonalEvolution.missingPrerequisites).toContain('unambiguous total copy-number coverage');
  });
  it('validates explicit run-specific measurements through the real clonal readiness adapter', async () => {
    const p = profile(), m = p.mutations[0];
    p.sampleMetadata[0].tumourPurity = null;
    m.totalCopyNumber = null;
    const registry = registerClonalAdapters(new ModuleRegistry(), {client:{health:async()=>({status:'ok'}),call:async()=>{}}});
    expect((await liveModuleReadiness(registry,p)).clonalEvolution.status).toBe('BLOCKED');
    const parameters = {clonalEvolution:{tumourPurity:.8, mutationMultiplicity:1, mutationInputs:{[m.mutationId]:{totalCopyNumber:2}}}};
    expect((await liveModuleReadiness(registry,p,parameters)).clonalEvolution.status).toBe('INPUT_READY');
    expect(p.sampleMetadata[0].tumourPurity).toBeNull();
    expect(m.totalCopyNumber).toBeNull();
    parameters.clonalEvolution.tumourPurity = .01;
    expect((await liveModuleReadiness(registry,p,parameters)).clonalEvolution).toMatchObject({status:'BLOCKED',reason:'MISSING_INPUT_FIELDS'});
  });
  it('rejects measurements for unrelated mutations and out-of-range purity', () => {
    expect(()=>configuredClonalProfile(profile(),{mutationInputs:{unrelated:{totalCopyNumber:2}}})).toThrow();
    expect(()=>configuredClonalProfile(profile(),{tumourPurity:80})).toThrow();
  });
  it('reports current service and reference failures instead of an import snapshot', async () => {
    const registry = new ModuleRegistry();
    registry.register('signatures',{moduleVersion:'test',handler:async()=>{},readiness:async()=>({ready:false,reason:'MISSING_REFERENCE_RESOURCE'})});
    expect((await liveModuleReadiness(registry,profile())).signatures).toMatchObject({status:'BLOCKED',reason:'MISSING_REFERENCE_RESOURCE'});
    registry.entries.get('signatures').readiness=async()=>({ready:true});
    expect((await liveModuleReadiness(registry,profile())).signatures.status).toBe('INPUT_READY');
  });
});
