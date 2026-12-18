import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createClonalClient } from '../src/clients/clonal.client.js';
import { registerClonalAdapters } from '../src/modules/analysis/clonal.adapters.js';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';

const fixture = name => JSON.parse(readFileSync(new URL(
  '../../contracts/fixtures/' + name + '.valid.json', import.meta.url), 'utf8'));
describe('canonical Param HTTP client', () => {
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
  it('registers all Param modules and keeps missing multiplicity blocked', async () => {
    const registry=registerClonalAdapters(new ModuleRegistry(),{client:{call:async()=>{}}});
    expect(registry.list().filter(e=>e.available)).toHaveLength(3);
    const profile=fixture('ProfileAnalysisRequest').profile;
    expect((await registry.get('clonalEvolution').readiness({profile,configuration:{}})).ready).toBe(false);
    profile.sampleMetadata[0].tumourPurity=.8;
    expect((await registry.get('clonalEvolution').readiness({
      profile,configuration:{mutationMultiplicity:1},
    })).ready).toBe(true);
  });
});
