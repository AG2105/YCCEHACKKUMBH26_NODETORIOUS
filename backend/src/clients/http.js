import { Buffer } from 'node:buffer';
import { setTimeout as delay } from 'node:timers/promises';

export class ProviderError extends Error {
  constructor(provider, code, status = 503) { super(`${provider}: ${code}`); this.provider=provider; this.code=code; this.status=status; }
}
export class BoundedCache extends Map {
  constructor(limit=256, ttlMs=3600000) { super(); this.limit=limit; this.ttlMs=ttlMs; this.expiry=new Map(); }
  set(key,value) { if (!super.has(key) && this.size>=this.limit) this.delete(this.keys().next().value); this.expiry.set(key,Date.now()+this.ttlMs); return super.set(key,value); }
  has(key) { if ((this.expiry.get(key)??0)<=Date.now()) this.delete(key); return super.has(key); }
  get(key) { return this.has(key)?super.get(key):undefined; }
  delete(key) { this.expiry.delete(key); return super.delete(key); }
  clear() { this.expiry.clear(); super.clear(); }
}
let active=0;
// Bound both active retrieval and waiting callers; never log URLs or submitted data.
export async function requestJson(url, {provider='service', fetchImpl=globalThis.fetch, timeoutMs=10000, maxBytes=8388608, retries=0, signal, ...options}={}) {
  if (active>=8) throw new ProviderError(provider,'CONCURRENCY_LIMIT');
  active++;
  try {
    for (let attempt=0;;attempt++) {
      signal?.throwIfAborted();
      const timeout=globalThis.AbortSignal.timeout(timeoutMs);
      const combined=signal?globalThis.AbortSignal.any([signal,timeout]):timeout;
      try {
        // The abort race covers clients/body readers that do not themselves honour the signal.
        let abort;
        const cancelled=new Promise((_,reject)=>{abort=()=>reject(new ProviderError(provider,signal?.aborted?'CANCELLED':'TIMEOUT'));combined.addEventListener('abort',abort,{once:true});});
        try {
          const work=(async()=>{
            const response=await fetchImpl(url,{...options,signal:combined});
            if (!response.ok) { await response.body?.cancel?.(); throw new ProviderError(provider,`HTTP_${response.status}`,response.status); }
            if (Number(response.headers?.get?.('content-length'))>maxBytes) { await response.body?.cancel?.(); throw new ProviderError(provider,'RESPONSE_TOO_LARGE'); }
            if (response.body?.getReader) {
              const reader=response.body.getReader(),chunks=[];let bytes=0;
              try { for (;;) { const {done,value}=await reader.read(); if(done)break; bytes+=value.byteLength;if(bytes>maxBytes)throw new ProviderError(provider,'RESPONSE_TOO_LARGE');chunks.push(Buffer.from(value)); } }
              catch(error) { await reader.cancel().catch(()=>{});throw error; }
              return JSON.parse(Buffer.concat(chunks).toString('utf8'));
            }
            // Compatibility with injected fetch implementations in owner tests.
            const data=await response.json();if(Buffer.byteLength(JSON.stringify(data))>maxBytes)throw new ProviderError(provider,'RESPONSE_TOO_LARGE');return data;
          })();
          return await Promise.race([work,cancelled]);
        } finally { combined.removeEventListener('abort',abort); }
      } catch(error) {
        const transient=error instanceof TypeError || error.code==='TIMEOUT' || error.status===429 || error.status>=500;
        if(signal?.aborted || !transient || attempt>=Math.min(retries,2))throw error;
        await delay(100*(attempt+1),undefined,{signal});
      }
    }
  } finally {active--;}
}
