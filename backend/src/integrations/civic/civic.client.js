import {
  SEARCH_VARIANTS, GET_VARIANT, GET_EVIDENCE, GET_ASSERTIONS,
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
    intervalMs = 400,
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

  async request(query, variables) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.throttle();
      try {
        const response = await this.fetchImpl(this.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
          },
          body: JSON.stringify({ query, variables }),
          signal: globalThis.AbortSignal.timeout(this.timeoutMs),
        });
        if (response.status === 429 || response.status >= 500) {
          if (attempt < 2) {
            const retryAfter = Number(response.headers.get('retry-after'));
            await response.body?.cancel();
            await this.sleep(Math.min(5000, Math.max(500 * 2 ** attempt, retryAfter * 1000 || 0)));
            continue;
          }
          throw new CivicError('PROVIDER_UNAVAILABLE', 'CIViC is temporarily unavailable.');
        }
        if (!response.ok) throw new CivicError('PROVIDER_HTTP_ERROR', 'CIViC rejected the request.');
        const payload = await response.json();
        // Never accept partial GraphQL data as a complete negative result.
        if (payload.errors?.length || !payload.data) {
          throw new CivicError('PROVIDER_GRAPHQL_ERROR', 'CIViC returned an incomplete or invalid GraphQL result.');
        }
        return payload.data;
      } catch (error) {
        if (error instanceof CivicError) throw error;
        if (attempt === 2) throw new CivicError('PROVIDER_UNAVAILABLE', 'Could not retrieve CIViC evidence.');
        await this.sleep(500 * 2 ** attempt);
      }
    }
  }

  async paginate(query, variables, select) {
    const nodes = [];
    const cursors = new Set();
    let after = null;
    for (let page = 0; page < this.maxPages; page += 1) {
      const connection = select(await this.request(query, { ...variables, after }));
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

  async findVariants({ gene, name, civicVariantId }) {
    if (civicVariantId) {
      const data = await this.request(GET_VARIANT, { id: civicVariantId });
      if (!Object.hasOwn(data, 'variant')) throw new CivicError('PROVIDER_SCHEMA_ERROR', 'Missing CIViC variant result.');
      return data.variant ? [data.variant] : [];
    }
    return this.paginate(SEARCH_VARIANTS, { gene, name }, (data) => {
      if (!Object.hasOwn(data, 'gene')) return undefined;
      return data.gene === null
        ? { nodes: [], pageInfo: { hasNextPage: false } }
        : data.gene.variants;
    });
  }

  async getRecords(id) {
    // Sequential calls share one throttle. Assertion evidence links are an unpaginated list in CIViC.
    const evidence = await this.paginate(GET_EVIDENCE, { id }, (data) => data.evidenceItems);
    const assertions = await this.paginate(GET_ASSERTIONS, { id }, (data) => data.assertions);
    return { evidence, assertions };
  }
}
