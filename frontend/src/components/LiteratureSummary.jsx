import EvidenceConfidence from './EvidenceConfidence';
import { SourceLink } from './ui';
export default function LiteratureSummary({ paper, prefix = 'paper' }) {
  const summary = paper.summary;
  if (!summary) return <p>Refresh the PubMed results to generate a source-backed summary.</p>;
  const target = id => `${prefix}-${id}`;
  return <section className="literature-summary" aria-label="Source-backed paper summary">
    <EvidenceConfidence assessment={paper.confidence} passageTarget={target} />
    <h4>Source-backed summary</h4>
    <p className="table-note">Selected abstract excerpts · {summary.version}. Source wording is preserved.</p>
    {summary.status === 'abstract_unavailable' && <p>No abstract is available; study details and findings cannot be summarized.</p>}
    {summary.claims.map((claim, index) => <p key={index}><strong>{claim.category}: </strong>{claim.text}{' '}{claim.citationIds.map(id => <a key={id} className="source-link" href={`#${target(id)}`} aria-label={`Supporting passage for ${claim.category}`}>[source]</a>)}</p>)}
    <dl className="meta-grid">{summary.contextChecks.map(check => <div key={check.label}><dt>{check.label}: {check.searchedTerm || 'Not specified'}</dt><dd>{check.status === 'mentioned_in_abstract' ? 'Mentioned in abstract' : check.status === 'not_specified' ? 'Search term not supplied' : 'Not verified in abstract'}{' '}{check.citationIds.map(id => <a className="source-link" key={id} href={`#${target(id)}`}>[passage]</a>)}</dd></div>)}</dl>
    {summary.passages.length > 0 && <div className="supporting-passages"><h4>Supporting passages</h4>{summary.passages.map(p => <blockquote key={p.id} id={target(p.id)}><p>{p.quote}</p><footer>{p.section} · <SourceLink href={p.sourceUrl}>PMID {p.pmid}</SourceLink></footer></blockquote>)}</div>}
    {summary.limitations.map(note => <p className="table-note" key={note}>{note}</p>)}
  </section>;
}
