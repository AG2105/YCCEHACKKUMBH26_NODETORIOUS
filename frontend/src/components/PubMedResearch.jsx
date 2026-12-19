import LiteratureSummary from './LiteratureSummary';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, LoaderCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useUserScope } from '../lib/query/hooks';
import { SourceLink, Badge, ErrorNotice } from './ui';

export default function PubMedResearch({ analysisId, autoSearch = false }) {
  const scope = useUserScope(), client = useQueryClient();
  const [latest, setLatest] = useState(null);
  const key = ['analysis', scope, analysisId, 'literature'];
  const saved = useQuery({ queryKey: key, queryFn: async ({ signal }) => {
    try { return await api(`/analyses/${analysisId}/literature`, { signal }); }
    catch (error) { if (error.status === 404) return null; throw error; }
  }, enabled: Boolean(analysisId), retry: false });
  const search = useMutation({ mutationFn: () => api(`/analyses/${analysisId}/literature`, { method: 'POST', body: {} }), onSuccess: report => {
    setLatest(report);
    if (!['unavailable', 'not_searchable'].includes(report.status)) {
      client.setQueryData(key, report);
      client.invalidateQueries({ queryKey: ['analysis', scope, analysisId, 'report'] });
    }
  } });
  const attempted = useRef(false);
  const { mutate } = search;
  useEffect(() => {
    const key = `helix.pubmed.started:${analysisId}`;
    if (!autoSearch || !saved.isSuccess || saved.data || attempted.current || sessionStorage.getItem(key)) return;
    attempted.current = true; sessionStorage.setItem(key, 'true'); mutate();
  }, [autoSearch, saved.isSuccess, saved.data, analysisId, mutate]);
  const report = latest || saved.data;
  return <section className="panel pubmed-research" aria-label="Additional research from PubMed">
    <div className="board-heading"><div><div className="eyebrow">ADDITIONAL RESEARCH</div><h2><BookOpen size={22} /> PubMed literature</h2><p>Published research, separate from curated CIViC evidence.</p></div>
      <button className="button button-outline" disabled={search.isPending || saved.isLoading} onClick={() => search.mutate()}>{search.isPending ? <><LoaderCircle size={16} className="spin" /> Searching PubMed…</> : report ? 'Refresh PubMed' : 'Search PubMed'}</button></div>
    <p>Search uses gene, available protein change, and cancer type. Papers may discuss a different population or treatment context; inclusion is not a sensitivity or resistance finding.</p>
    <ErrorNotice error={search.error || saved.error} />
    {!report && !search.isPending && <p>Search to retrieve publication details, available abstracts, and original paper links.</p>}
    {search.isPending && <p role="status">Retrieving publications and abstracts. This may take up to 45 seconds.</p>}
    {report && <>
      <div className="result-summary"><Badge tone={report.status === 'complete' ? 'green' : 'amber'}>{report.status.replaceAll('_', ' ')}</Badge><span>{report.searchedGroups} searches</span><span>Retrieved {new Date(report.generatedAt).toLocaleString()}</span></div>
      {report.omittedGroups > 0 && <p>{report.omittedGroups} additional mutation groups were omitted by the five-search limit.</p>}
      {report.status === 'not_searchable' && <p>No usable gene annotations were available. Add verified gene annotations before searching.</p>}
      {report.results.map(group => <div key={group.query} className="pubmed-group">
        <h3>{group.gene} {group.proteinChange || ''} <Badge tone="neutral">{group.scope === 'gene_and_disease' ? 'Gene-level search' : 'Variant search'}</Badge></h3>
        <details><summary>View exact search</summary><p>{group.query}</p></details>
        {group.status === 'unavailable' ? <p role="status">PubMed was unavailable for this search ({group.errorCode}). This is not a negative finding. Retry later.</p> : <>
          <p>{group.total} search hits · showing {group.papers.length}. Search relevance is not clinical applicability.</p>
          {!group.papers.length && <p>No papers were returned for this exact search. This does not establish absence of evidence.</p>}
          {group.papers.map(paper => <article key={paper.pmid} className="evidence-card">
            <div className="evidence-card-top"><span>PMID {paper.pmid}</span>{paper.retracted && <Badge tone="red">Retracted publication</Badge>}</div>
            <h3><SourceLink href={paper.url}>{paper.title}</SourceLink></h3>
            <p>{paper.journal} · {paper.publicationDate || 'Date unavailable'}</p>
            <p>{paper.publicationTypes.join(' · ')}</p>
            <LiteratureSummary paper={paper} prefix={`pubmed-${report.results.indexOf(group)}`} />
            <details><summary>Read published abstract</summary>{paper.abstract.length ? paper.abstract.map((part, index) => <p key={index}>{part.label && <strong>{part.label}: </strong>}{part.text}</p>) : <p>No abstract is supplied by PubMed for this publication.</p>}</details>
          </article>)}
        </>}
      </div>)}
      <p className="table-note">Abstracts are displayed as published. No automated treatment claims are inferred.</p>
    </>}
  </section>;
}
