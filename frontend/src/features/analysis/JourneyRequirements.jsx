import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useUserScope } from '../../lib/query/hooks';
function useJourneyPlan() {
  const { analysisId } = useParams(), scope = useUserScope();
  return useQuery({ queryKey:['analysis',scope,analysisId,'journey'], queryFn:({signal})=>api(`/analyses/${analysisId}/journey`,{signal}), enabled:Boolean(analysisId), retry:false });
}
export default function JourneyRequirements({ modules, title }) {
  const plan = useJourneyPlan(), { analysis, profile } = useOutletContext() || {};
  const excluded = plan.data?.excluded?.filter(s=>modules.includes(s.moduleId)) || [];
  if (!excluded.length) return null;
  const needsContext = excluded.some(s=>s.moduleId==='tumorResearch' && s.missing.some(m=>/somatic|provenance/.test(m)));
  return <section className="panel compact-panel"><h2>{title || 'What is needed'}</h2>{excluded.map(s=><p key={s.moduleId}><strong>{s.status==='SERVICE_UNAVAILABLE'?'Service unavailable':'Needs data'}:</strong> {s.missing.join('; ')}</p>)}
    {needsContext && <p>Somatic status is read from source metadata. This source does not establish somatic-only calls; signature analysis stays unavailable. Pathway mapping uses supplied genes independently.</p>}
    {excluded.some(s=>s.moduleId==='clonalEvolution')&&<Link className="source-link" to={`/app/profiles/${profile?.profileId || analysis?.profileId}/analyze?modules=clonalEvolution`}>Supply missing measured clone inputs</Link>}
  </section>;
}
