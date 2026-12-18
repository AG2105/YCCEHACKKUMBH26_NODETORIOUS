import { requestJson } from '../../clients/http.js';
import {
  SEARCH_VARIANTS, GET_VARIANT, GET_EVIDENCE, GET_ASSERTIONS, GET_RECORDS,
} from './civic.queries.js';

export class CivicError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CivicError';
    this.code = code;
  }
}

export class CivicClient {
  constructor({
    endpoint = process.env.CIVIC_API_URL || 'https://civicdb.org/api/graphql',
    apiKey = process.env.CIVIC_API_KEY,
    timeoutMs = Number(process.env.CIVIC_TIMEOUT_MS || 10000),
    fetchImpl = globalThis.fetch,
    intervalMs = Number(process.env.CIVIC_INTERVAL_MS ?? 80),
    maxPages = 100,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) {
      throw new Error('CIVIC_TIMEOUT_MS must be an integer from 100 to 60000.');
    }
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new Error('CIVIC_API_URL must use HTTPS.');
    Object.assign(this, { endpoint, apiKey, timeoutMs, fetchImpl, intervalMs, maxPages, sleep });
    this.queue = Promise.resolve();
    this.nextRequestAt = 0;
  }

  async throttle() {
    const turn = this.queue.then(async () => {
      const delay = this.nextRequestAt - Date.now();
      if (delay > 0) await this.sleep(delay);
      this.nextRequestAt = Date.now() + this.intervalMs;
    });
    this.queue = turn.catch(() => {});
    await turn;
  }

  async request(query, variables,{signal}={}) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      signal?.throwIfAborted();
      await this.throttle();
      signal?.throwIfAborted();
      try {
        const payload=await requestJson(this.endpoint,{
          provider:'CIViC',signal,fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,maxBytes:8388608,
          method:'POST',headers:{'Content-Type':'application/json',...(this.apiKey?{Authorization:`Bearer ${this.apiKey}`}:{})},body:JSON.stringify({query,variables}),
        });
        // Never accept partial GraphQL data as a complete negative result.
        if (payload.errors?.length || !payload.data) {
          throw new CivicError('PROVIDER_GRAPHQL_ERROR', 'CIViC returned an incomplete or invalid GraphQL result.');
        }
        return payload.data;
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof CivicError) throw error;
        if(error.status<500&&error.status!==429)throw new CivicError('PROVIDER_HTTP_ERROR','CIViC rejected the request.');
        if (attempt === 2) throw new CivicError('PROVIDER_UNAVAILABLE', 'Could not retrieve CIViC evidence.');
        await this.sleep(500 * 2 ** attempt);
      }
    }
  }

  async paginate(query, variables, select,options={}) {
    const nodes = [];
    const cursors = new Set();
    let after = null;
    for (let page = 0; page < this.maxPages; page += 1) {
      const connection = select(await this.request(query, { ...variables, after },options));
      if (!connection || !Array.isArray(connection.nodes)
        || typeof connection.pageInfo?.hasNextPage !== 'boolean') {
        throw new CivicError('PROVIDER_SCHEMA_ERROR', 'CIViC returned an unexpected response shape.');
      }
      nodes.push(...connection.nodes);
      if (!connection.pageInfo.hasNextPage) return nodes;
      after = connection.pageInfo.endCursor;
      if (!after || cursors.has(after)) {
        throw new CivicError('PROVIDER_PAGINATION_ERROR', 'CIViC pagination did not advance.');
      }
      cursors.add(after);
    }
    throw new CivicError('PROVIDER_LIMIT_EXCEEDED', 'CIViC lookup exceeded the page limit; results were not returned as complete.');
  }

  async findVariants({ gene, name, civicVariantId },options={}) {
    if (civicVariantId) {
      const data = await this.request(GET_VARIANT, { id: civicVariantId },options);
      if (!Object.hasOwn(data, 'variant')) throw new CivicError('PROVIDER_SCHEMA_ERROR', 'Missing CIViC variant result.');
      return data.variant ? [data.variant] : [];
    }
    return this.paginate(SEARCH_VARIANTS, { gene, name }, (data) => {
      if (!Object.hasOwn(data, 'gene')) return undefined;
      return data.gene === null
        ? { nodes: [], pageInfo: { hasNextPage: false } }
        : data.gene.variants;
    },options);
  }

  async paginateConnection(initialConnection, query, variables, select, options = {}) {
    if (!initialConnection || !Array.isArray(initialConnection.nodes)
      || typeof initialConnection.pageInfo?.hasNextPage !== 'boolean') {
      throw new CivicError('PROVIDER_SCHEMA_ERROR', 'CIViC returned an unexpected response shape.');
    }
    const nodes = [...initialConnection.nodes];
    if (!initialConnection.pageInfo.hasNextPage) return nodes;
    const cursors = new Set();
    let after = initialConnection.pageInfo.endCursor;
    if (!after) {
      throw new CivicError('PROVIDER_PAGINATION_ERROR', 'CIViC pagination did not advance.');
    }
    cursors.add(after);
    for (let page = 1; page < this.maxPages; page += 1) {
      const connection = select(await this.request(query, { ...variables, after }, options));
      if (!connection || !Array.isArray(connection.nodes)
        || typeof connection.pageInfo?.hasNextPage !== 'boolean') {
        throw new CivicError('PROVIDER_SCHEMA_ERROR', 'CIViC returned an unexpected response shape.');
      }
      nodes.push(...connection.nodes);
      if (!connection.pageInfo.hasNextPage) return nodes;
      after = connection.pageInfo.endCursor;
      if (!after || cursors.has(after)) {
        throw new CivicError('PROVIDER_PAGINATION_ERROR', 'CIViC pagination did not advance.');
      }
      cursors.add(after);
    }
    throw new CivicError('PROVIDER_LIMIT_EXCEEDED', 'CIViC lookup exceeded the page limit; results were not returned as complete.');
  }

  async getRecords(id, options = {}) {
    // Fetch page 1 of both evidenceItems and assertions in a single GraphQL round trip.
    const page1 = await this.request(GET_RECORDS, { id }, options);
    const [evidence, assertions] = await Promise.all([
      this.paginateConnection(page1.evidenceItems, GET_EVIDENCE, { id }, (data) => data.evidenceItems, options),
      this.paginateConnection(page1.assertions, GET_ASSERTIONS, { id }, (data) => data.assertions, options),
    ]);
    return { evidence, assertions };
  }
}
