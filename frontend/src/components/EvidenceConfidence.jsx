import { Badge, SourceLink } from './ui';
export default function EvidenceConfidence({ assessment, passageTarget = id => id }) {
  if (!assessment) return null;
  const danger = assessment.integrity.status === 'retracted';
  return <section className="evidence-confidence" aria-label="Evidence confidence">
    <h4>Evidence confidence <Badge tone={danger ? 'red' : 'amber'}>{assessment.overall.label}</Badge></h4>
    <p><strong>Context coverage: {assessment.context.matched}/{assessment.context.required} checks verified</strong> · {assessment.context.provided} terms supplied</p>
    <dl className="meta-grid">{assessment.context.checks.map(check => <div key={check.label}><dt>{check.label}: {check.term || 'Not supplied'}</dt><dd>{check.status.replaceAll('_', ' ')}{' '}{check.citationIds.map(id => <a className="source-link" key={id} href={`#${passageTarget(id)}`}>Supporting passage</a>)}</dd></div>)}</dl>
    <p>{assessment.context.explanation}</p>
    <p><strong>Study type: </strong>{assessment.study.types.join(' · ') || 'Not identified from metadata'}</p>
    <p><strong>Source integrity: </strong>{assessment.integrity.status.replaceAll('_', ' ')}</p>
    <p><strong>Cross-study consistency: </strong>Not assessed</p>
    <details><summary>How this assessment works</summary>
      <p>{assessment.study.explanation}</p><p>{assessment.integrity.explanation}</p>
      {assessment.integrity.notices.map((notice, index) => <p key={index}>{notice.type}: <SourceLink href={notice.url}>Publication notice {notice.pmid || ''}</SourceLink></p>)}
      <SourceLink href={assessment.integrity.sourceUrl}>Check current PubMed record</SourceLink>
      <p>{assessment.consistency.explanation}</p>
      {assessment.limitations.map(note => <p key={note}>{note}</p>)}
      <p className="table-note">Rules: {assessment.version}</p>
    </details>
    <p className="table-note">Context coverage is a count of source checks, not a truth percentage or a treatment recommendation.</p>
  </section>;
}
