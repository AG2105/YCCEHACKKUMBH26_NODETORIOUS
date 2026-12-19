import JourneyRequirements from '../../features/analysis/JourneyRequirements';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useUserScope, useAnalysisModuleResultQuery } from '../../lib/query/hooks';
import { Badge } from '../../components/ui';
const sections = [
  { title: 'Signatures', ids: ['tumorResearch', 'signatures'], to: 'signatures', detail: 'SBS96 and ID83 counts are distinct from fitted signature activities.' },
  { title: 'Pathways', ids: ['tumorResearch', 'pathways'], to: 'pathways', detail: 'Reactome enrichment uses the available gene and reference context; STRING is optional and experimental.' },
  { title: 'Clone Tree & Resistance', ids: ['clonalEvolution', 'resistanceForecast'], to: 'clones', detail: 'Clone inference needs measured VAF, copy number, purity and multiplicity. Missing response data remains Unknown.' },
  { title: 'Evidence', ids: ['clinicalEvidence'], to: 'evidence', detail: 'Curated CIViC evidence and optional PubMed literature, with original sources and limitations.' },
  { title: 'Cohort comparison', ids: ['cohortComparison'], to: 'cohorts', detail: 'Descriptive overlap with installed reference cohorts, not a diagnosis.' },
];
export default function AnalysisJourneyOverview() {
  const { analysisId } = useParams(), { analysis, profile } = useOutletContext() || {};
  const scope = useUserScope();
  const plan = useQuery({ queryKey: ['analysis', scope, analysisId, 'journey'], queryFn: ({ signal }) => api(`/analyses/${analysisId}/journey`, { signal }), retry: false });
  const slots = analysis?.slots || analysis?.modules || [];
  const research = useAnalysisModuleResultQuery(analysisId, 'tumorResearch', { enabled: slots.some(s => s.moduleId === 'tumorResearch' && s.status === 'COMPLETED') });
  const researchStages = research.data?.result?.data?.stages;
  const labels = { sbs96_spectrum:'SBS96 counts', sbs96_activities:'Fitted SBS96 signatures', id83_spectrum:'ID83 counts', id83_activities:'Fitted ID83 signatures', reactome_enrichment:'Reactome enrichment', string_influence:'Experimental STRING propagation' };
  return <section className="panel compact-panel journey-results" aria-label="Analysis sections overview"><h2>Your analysis, in one place</h2><p>Open any section below. Processing status and scientific availability are shown separately; a finished request does not mean every scientific result is available.</p>
    <div className="module-grid">{sections.map(section => {
      const stages = slots.filter(s => section.ids.includes(s.moduleId));
      const missing = plan.data?.excluded?.filter(s => section.ids.includes(s.moduleId)) || [];
      return <article className="panel compact-panel" key={section.title}><h3><Link className="source-link" to={`/app/analyses/${analysisId}/${section.to}`}>{section.title}</Link></h3><p>{section.detail}</p>
        {stages.map(s => <p key={s.moduleId}><Badge tone={s.status === 'COMPLETED' ? 'green' : 'amber'}>{s.status === 'COMPLETED' ? 'Processing completed — open to review stage results' : s.status}</Badge>{s.errors?.[0]?.message || s.skipReason || ''}</p>)}
        {section.to === 'signatures' && plan.data?.readiness?.tumorResearch?.stageReadiness && <p>{plan.data.readiness.tumorResearch.stageReadiness.signatureFitting}</p>}
        {researchStages && (section.to === 'signatures' ? ['sbs96_spectrum','sbs96_activities','id83_spectrum','id83_activities'] : section.to === 'pathways' ? ['reactome_enrichment','string_influence'] : []).map(id => <p key={id}>{labels[id]}: <Badge tone={researchStages[id]?.status === 'completed' ? 'green' : 'amber'}>{researchStages[id]?.status || 'unknown'}</Badge> {(researchStages[id]?.reasons || []).map(reason=>reason.replaceAll('_',' ')).join('; ')}</p>)}
        {missing.map(s => <p key={s.moduleId}><strong>{s.status === 'SERVICE_UNAVAILABLE' ? 'Service unavailable' : 'Needs data'}:</strong> {s.missing.join('; ')}</p>)}
        {!stages.length && !missing.length && <p>Not included in this run. Analyze this profile with the current preset to check eligibility.</p>}
        {!!missing.length && <Link className="source-link" to={`/app/profiles/${profile?.profileId || analysis?.profileId}/analyze`}>Review requirements and supply inputs</Link>}
      </article>;
    })}</div>
    <JourneyRequirements modules={['tumorResearch','clonalEvolution','resistanceForecast']} title="Complete missing context" />
    {analysis?.requiresRecovery && <p role="alert">Execution lost its lease. Saved successful results remain available. Operator confirmation that the previous execution has stopped is required before retrying; this prevents overlapping work.</p>}
  </section>;
}
