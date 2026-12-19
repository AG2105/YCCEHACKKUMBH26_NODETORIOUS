import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useUserScope } from '../../lib/query/hooks';
import { Button, ErrorNotice } from '../../components/ui';
function useJourneyPlan() {
  const { analysisId } = useParams(), scope = useUserScope();
  return useQuery({ queryKey:['analysis',scope,analysisId,'journey'], queryFn:({signal})=>api(`/analyses/${analysisId}/journey`,{signal}), enabled:Boolean(analysisId), retry:false });
}
export default function JourneyRequirements({ modules, title }) {
  const plan = useJourneyPlan(), { analysis, profile } = useOutletContext() || {};
  const navigate = useNavigate();
  const [confirmed, setConfirmed] = useState(false), [source, setSource] = useState(''), [assay, setAssay] = useState('');
  const run = useMutation({mutationFn:()=>api(`/profiles/${profile?.profileId || analysis.profileId}/analyze`,{method:'POST',body:{parameters:{tumorResearch:{somaticProvenance:{confirmedSomatic:true,source:source.trim(),...(assay?{sequencingType:assay}:{})}}}}}),onSuccess:data=>navigate(`/app/analyses/${data.analysisId}`)});
  const excluded = plan.data?.excluded?.filter(s=>modules.includes(s.moduleId)) || [];
  if (!excluded.length) return null;
  const needsContext = excluded.some(s=>s.moduleId==='tumorResearch' && s.missing.some(m=>/somatic|provenance/.test(m)));
  return <section className="panel compact-panel"><h2>{title || 'What is needed'}</h2>{excluded.map(s=><p key={s.moduleId}><strong>{s.status==='SERVICE_UNAVAILABLE'?'Service unavailable':'Needs data'}:</strong> {s.missing.join('; ')}</p>)}
    {needsContext && <form onSubmit={e=>{e.preventDefault();if(confirmed&&source.trim())run.mutate();}}><p>Supply only verified facts for a new run. Your uploaded profile stays unchanged.</p><label className="checkbox-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />I confirm these are verified somatic calls</label><label>Source/provenance<input aria-label="Research call source" value={source} onChange={e=>setSource(e.target.value)} maxLength={500} /></label><label>Known assay<select value={assay} onChange={e=>setAssay(e.target.value)}><option value="">Not supplied</option><option value="WGS">WGS</option><option value="WES">WES</option><option value="PANEL">Panel</option></select></label><ErrorNotice error={run.error}/><Button loading={run.isPending} disabled={!confirmed||!source.trim()}>Analyze with this context</Button></form>}
    {excluded.some(s=>s.moduleId==='clonalEvolution')&&<Link className="source-link" to={`/app/profiles/${profile?.profileId || analysis?.profileId}/analyze?modules=clonalEvolution`}>Supply missing measured clone inputs</Link>}
  </section>;
}
