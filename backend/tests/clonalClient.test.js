import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createClonalClient } from '../src/clients/clonal.client.js';
import { registerClonalAdapters } from '../src/modules/analysis/clonal.adapters.js';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';

const fixture = name => JSON.parse(readFileSync(new URL(
  '../../contracts/fixtures/' + name + '.valid.json', import.meta.url), 'utf8'));
describe('canonical Clonal HTTP client', () => {
  it('validates both sides and sends only fixed endpoint paths', async () => {
    const request = fixture('ProfileAnalysisRequest'), result = fixture('ClonalResult');
    let target;
    const client = createClonalClient({fetchImpl:async (url, options) => {
      target = url.pathname;
      expect(JSON.parse(options.body)).toEqual(request);
      return new globalThis.Response(JSON.stringify(result));
    }});
    expect(await client.call('clonality',request)).toEqual(result);
    expect(target).toBe('/clonality/infer');
  });
  it('rejects malformed or mismatched successful outputs', async () => {
    const client=createClonalClient({fetchImpl:async()=>new globalThis.Response('{}')});
    await expect(client.call('clonality',fixture('ProfileAnalysisRequest')))
      .rejects.toMatchObject({code:'VALIDATION_ERROR',retryable:false});
  });
  it('sanitizes transport failures and respects cancellation', async () => {
    const client=createClonalClient({fetchImpl:async()=>{throw new Error('private payload');}});
    await expect(client.call('clonality',fixture('ProfileAnalysisRequest')))
      .rejects.toMatchObject({code:'SERVICE_UNAVAILABLE',retryable:true});
    const controller=new globalThis.AbortController();controller.abort();
    await expect(client.call('clonality',fixture('ProfileAnalysisRequest'),{signal:controller.signal}))
      .rejects.toMatchObject({code:'CANCELLED',retryable:false});
  });
  it('caps response size', async () => {
    const client=createClonalClient({maxBytes:2,fetchImpl:async()=>new globalThis.Response('{"data":1}')});
    await expect(client.call('clonality',fixture('ProfileAnalysisRequest')))
      .rejects.toMatchObject({code:'MODULE_FAILED'});
  });
  it('registers all Clonal modules and keeps missing multiplicity blocked', async () => {
    const registry=registerClonalAdapters(new ModuleRegistry(),{client:{call:async()=>{}}});
    expect(registry.list().filter(e=>e.available)).toHaveLength(3);
    const profile=fixture('ProfileAnalysisRequest').profile;
    expect((await registry.get('clonalEvolution').readiness({profile,configuration:{}})).ready).toBe(false);
    profile.sampleMetadata[0].tumourPurity=.8;
    expect((await registry.get('clonalEvolution').readiness({
      profile,configuration:{mutationMultiplicity:1},
    })).ready).toBe(true);
  });
  it('requires a focus and one complete sample while permitting partial joint observations', async () => {
    const profile=structuredClone(fixture('ProfileAnalysisRequest').profile);
    const first=profile.sampleMetadata[0],mutation=profile.mutations[0];
    first.tumourPurity=.8;
    mutation.totalReadDepth=100;
    mutation.alternateReadCount=20;
    mutation.totalCopyNumber=2;
    const second=structuredClone(first);
    second.sampleId='sample-relapse';
    second.tumourPurity=.7;
    const secondMutation=structuredClone(mutation);
    secondMutation.sampleId=second.sampleId;
    secondMutation.mutationId=`${mutation.mutationId}-relapse`;
    profile.sampleMetadata.push(second);
    profile.mutations.push(secondMutation);
    const registry=registerClonalAdapters(new ModuleRegistry(),{client:{
      health:async()=>{},
    }});
    const entry=registry.get('clonalEvolution');
    const configuration={inferMultiplicity:true,focusSampleId:first.sampleId};
    expect((await entry.readiness({profile,configuration})).ready).toBe(true);
    profile.mutations.pop();
    expect((await entry.readiness({profile,configuration})).ready).toBe(true);
    expect((await entry.readiness({profile,configuration:{inferMultiplicity:true}})).ready).toBe(false);
    mutation.alternateReadCount=null;
    expect((await entry.readiness({profile,configuration})).ready).toBe(false);
  });
  it('passes advanced clonality settings to the canonical Python request', async () => {
    const request=fixture('ProfileAnalysisRequest'),profile=structuredClone(request.profile);
    const sample=profile.sampleMetadata[0],mutation=profile.mutations[0];
    sample.tumourPurity=.8;
    mutation.chromosome='X';
    mutation.totalReadDepth=100;
    mutation.alternateReadCount=20;
    mutation.totalCopyNumber=2;
    const result=fixture('ClonalResult'),calls=[];
    const registry=registerClonalAdapters(new ModuleRegistry(),{client:{
      health:async()=>{},
      call:async(route,body)=>{calls.push({route,body});return result;},
    }});
    const context={
      profile,analysisId:request.analysisId,moduleId:'clonalEvolution',
      dependencyArtifacts:{},
      configuration:{
        inferMultiplicity:true,
        focusSampleId:sample.sampleId,
        normalCopyNumbersBySample:{[sample.sampleId]:{X:1}},
        normalCopyNumbersByMutation:{[sample.sampleId]:{[mutation.mutationId]:0}},
        copyNumberStates:{[mutation.mutationId]:[
          {fraction:1,totalCopyNumber:2,mutationMultiplicity:1},
        ]},
      },
    };
    expect((await registry.get('clonalEvolution').readiness({
      profile,configuration:context.configuration,
    })).ready).toBe(true);
    await registry.get('clonalEvolution').handler(context);
    const forwarded=calls[0].body.profile.sampleMetadata[0].metadata.clonality;
    expect(calls[0].route).toBe('clonality');
    expect(forwarded.inferMultiplicity).toBe(true);
    expect(forwarded.focusSampleId).toBe(sample.sampleId);
    expect(forwarded.normalCopyNumbers).toEqual({X:1});
    expect(forwarded.normalCopyNumbersByMutation).toEqual({[mutation.mutationId]:0});
    expect(forwarded.copyNumberStates[mutation.mutationId]).toEqual([
      {fraction:1,totalCopyNumber:2,mutationMultiplicity:1},
    ]);
  });
});
