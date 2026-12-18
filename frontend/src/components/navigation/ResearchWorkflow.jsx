import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
export default function ResearchWorkflow({
  current,
  caseId,
  profileId,
  analysisId
}) {
  const steps = [{
    id: 'case',
    label: 'Case',
    to: caseId ? `/app/cases/${caseId}` : '/app/cases'
  }, {
    id: 'profile',
    label: 'Profile',
    to: profileId ? `/app/profiles/${profileId}` : null
  }, {
    id: 'analysis',
    label: 'Analysis',
    to: analysisId ? `/app/analyses/${analysisId}` : null
  }, {
    id: 'visualisers',
    label: 'Visualisers',
    to: analysisId ? `/app/analyses/${analysisId}/visualisers` : profileId ? `/app/profiles/${profileId}/visualisers` : null
  }];
  return <nav className="research-workflow" aria-label="Research workflow"><ol>{steps.map((step, index) => <li key={step.id} aria-current={current === step.id ? 'step' : undefined}>{index > 0 && <ChevronRight size={13} />}<span className="workflow-step-number">{index + 1}</span>{step.to && current !== step.id ? <Link to={step.to}>{step.label}</Link> : <span>{step.label}</span>}</li>)}</ol><span>{current === 'case' ? 'Choose or upload a profile' : current === 'profile' ? 'Review the data, then start an analysis' : current === 'visualisers' ? 'Explore this run visually' : 'Review findings for this run'}</span></nav>;
}
