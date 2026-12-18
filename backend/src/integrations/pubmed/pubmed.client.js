import { Buffer } from 'node:buffer';
import { setTimeout as delay } from 'node:timers/promises';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { requestJson, ProviderError, BoundedCache } from '../../clients/http.js';

const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, processEntities: false });
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function text(value) {
  if (value == null) return '';
  if (typeof value !== 'object') return String(value).replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? match;
    const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
  return Object.entries(value).filter(([key]) => !key.startsWith('@')).map(([, part]) => array(part).map(text).join(' ')).join(' ').replace(/\s+/g, ' ').trim();
}
export function parseArticles(xml) {
  if (/<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new ProviderError('PubMed', 'INVALID_XML');
  // Preserve word order when PubMed uses inline typography.
  const root = parser.parse(xml.replace(/<\/?(?:i|b|u|sup|sub)\b[^>]*>/g, ''));
  if (!root.PubmedArticleSet || root.PubmedArticleSet.ERROR) throw new ProviderError('PubMed', 'INVALID_RESPONSE');
  return array(root.PubmedArticleSet.PubmedArticle).map(record => {
    const citation = record.MedlineCitation, article = citation?.Article;
    const pmid = text(citation?.PMID);
    if (!/^\d+$/.test(pmid) || !article) throw new ProviderError('PubMed', 'INVALID_ARTICLE');
    const identifiers = array(record.PubmedData?.ArticleIdList?.ArticleId);
    const doi = text(identifiers.find(id => id?.['@IdType'] === 'doi')) || null;
    const date = article.Journal?.JournalIssue?.PubDate;
    const abstract = array(article.Abstract?.AbstractText).map(part => ({
      label: part?.['@Label'] || null, text: text(part),
    })).filter(part => part.text);
    const notices = array(citation.CommentsCorrectionsList?.CommentsCorrections).filter(c => ['RetractionIn', 'ExpressionOfConcernIn', 'ErratumIn', 'CorrectedandRepublishedIn', 'RetractedandRepublishedIn'].includes(c?.['@RefType'])).map(c => {
      const noticePmid = text(c.PMID);
      return { type: c['@RefType'], pmid: /^\d+$/.test(noticePmid) ? noticePmid : null, url: /^\d+$/.test(noticePmid) ? `https://pubmed.ncbi.nlm.nih.gov/${noticePmid}/` : null };
    });
    return {
      integrity: { checked: true, notices },
      pmid, title: text(article.ArticleTitle), journal: text(article.Journal?.Title),
      publicationDate: [text(date?.Year), text(date?.Month), text(date?.Day)].filter(Boolean).join('-') || text(date?.MedlineDate) || null,
      authors: array(article.AuthorList?.Author).slice(0, 20).map(a => text(a.CollectiveName) || [text(a.ForeName), text(a.LastName)].filter(Boolean).join(' ')),
      publicationTypes: array(article.PublicationTypeList?.PublicationType).map(text),
      abstract, doi, url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      retracted: array(citation.CommentsCorrectionsList?.CommentsCorrections).some(c => c?.['@RefType'] === 'RetractionIn') || array(article.PublicationTypeList?.PublicationType).some(t => text(t) === 'Retracted Publication'),
    };
  });
}

export class PubMedClient {
  constructor({ fetchImpl = globalThis.fetch, intervalMs = 350, timeoutMs = 8000 } = {}) {
    Object.assign(this, { fetchImpl, intervalMs, timeoutMs });
    this.queue = Promise.resolve(); this.nextAt = 0; this.waiting = 0;
    this.cache = new BoundedCache(100, 3600000);
  }
  async throttle(signal) {
    if (this.waiting >= 16) throw new ProviderError('PubMed', 'CONCURRENCY_LIMIT');
    this.waiting++;
    const turn = this.queue.then(async () => {
      signal?.throwIfAborted();
      await delay(Math.max(0, this.nextAt - Date.now()), undefined, { signal });
      this.nextAt = Date.now() + this.intervalMs;
    });
    this.queue = turn.catch(() => {});
    try { await turn; } finally { this.waiting--; }
  }
  url(path, params) {
    const url = new URL(path, BASE);
    url.search = new globalThis.URLSearchParams({ db: 'pubmed', tool: 'helixa_research', ...params });
    if (process.env.NCBI_API_KEY) url.searchParams.set('api_key', process.env.NCBI_API_KEY);
    if (process.env.NCBI_EMAIL) url.searchParams.set('email', process.env.NCBI_EMAIL);
    return url;
  }
  async search(query, { signal } = {}) {
    const cached = this.cache.get(query);
    if (cached) return { ...cached, retrievalMode: 'memory_cache' };
    const deadline = globalThis.AbortSignal.timeout(20000);
    const combined = signal ? globalThis.AbortSignal.any([signal, deadline]) : deadline;
    try {
      await this.throttle(combined);
      const data = await requestJson(this.url('esearch.fcgi', { term: query, retmode: 'json', retmax: '5', sort: 'relevance' }), {
        provider: 'PubMed', fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs, maxBytes: 1048576, signal: combined,
      });
      const search = data.esearchresult;
      if (!Array.isArray(search?.idlist) || search.errorlist || data.error || !/^\d+$/.test(String(search.count))) throw new ProviderError('PubMed', 'INVALID_SEARCH_RESPONSE');
      const ids = search.idlist;
      if (ids.length > 5 || ids.some(id => !/^\d+$/.test(id))) throw new ProviderError('PubMed', 'INVALID_IDENTIFIERS');
      let papers = [];
      if (ids.length) {
        await this.throttle(combined);
        const requestSignal = globalThis.AbortSignal.any([combined, globalThis.AbortSignal.timeout(this.timeoutMs)]);
        const response = await this.fetchImpl(this.url('efetch.fcgi', { id: ids.join(','), retmode: 'xml' }), { signal: requestSignal, headers: { Accept: 'application/xml' } });
        if (!response.ok) { await response.body?.cancel(); throw new ProviderError('PubMed', `HTTP_${response.status}`); }
        const reader = response.body.getReader(), chunks = []; let size = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read(); if (done) break;
            size += value.byteLength;
            if (size > 2097152) throw new ProviderError('PubMed', 'RESPONSE_TOO_LARGE');
            chunks.push(Buffer.from(value));
          }
        } catch (error) { await reader.cancel().catch(() => {}); throw error; }
        papers = parseArticles(Buffer.concat(chunks).toString('utf8'));
        if (papers.length !== ids.length || new Set(papers.map(p => p.pmid)).size !== ids.length || papers.some(p => !ids.includes(p.pmid))) throw new ProviderError('PubMed', 'INCOMPLETE_RESPONSE');
      }
      const result = { query, total: Number(search.count), papers, retrievedAt: new Date().toISOString(), retrievalMode: 'live' };
      this.cache.set(query, result); return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof ProviderError) throw error;
      throw new ProviderError('PubMed', combined.aborted ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE');
    }
  }
}
