import {Database} from 'lucide-react';
import {Badge,Empty,SourceLink} from './ui';
import './CohortComparison.css';

const percent=value=>`${(value*100).toFixed(1)}%`;

function unavailableMessage(moduleState){
 if(!moduleState)return 'This run did not include a cohort comparison.';
 if(moduleState.status==='SKIPPED'&&moduleState.skipReason==='MODULE_UNAVAILABLE'){
  return 'The worker that claimed this run did not load the cohort-comparison handler. Restart or update the analysis worker, then run a new analysis. This is not a missing-reference-dataset message.';
 }
 if(moduleState.status==='SKIPPED'&&moduleState.skipReason==='MISSING_REFERENCE_RESOURCE'){
  return 'No compatible public cohort dataset is installed on the server. Import a permitted cBioPortal cohort and run the analysis again.';
 }
 if(moduleState.status==='SKIPPED'&&moduleState.skipReason==='UNSUPPORTED_CONFIGURATION'){
  return 'This profile or reference selection is outside the supported cohort-comparison limits.';
 }
 if(moduleState.status==='SKIPPED')return `Cohort comparison was skipped (${moduleState.skipReason||'unavailable'}).`;
 if(moduleState.status==='FAILED')return 'Cohort comparison failed. Review the analysis module status for its error code.';
 return 'Cohort comparison is unavailable for this run.';
}

export default function CohortComparison({result,moduleState}){
 if(!result)return <section className="panel cohort-comparison">
  <div className="panel-title"><div><h2>Research cohort comparison</h2><p>Observed mutation-gene patterns in imported public reference cohorts.</p></div><Database size={20}/></div>
  <Empty title={moduleState?'Comparison unavailable':'No cohort result yet'}>{unavailableMessage(moduleState)}</Empty>
 </section>;

 const {data}=result;
 return <section className="panel cohort-comparison">
  <div className="panel-title"><div><h2>Research cohort comparison</h2><p>Descriptive overlap with versioned public datasets; not a diagnosis or clinical prediction.</p></div><Database size={20}/></div>
  <div className="cohort-metrics">
   <Metric label="PROFILE VARIANTS" value={data.profileSummary.variantRecordCount}/>
   <Metric label="OBSERVED GENES" value={data.profileSummary.uniqueObservedGeneCount}/>
   <Metric label="UNMAPPED VARIANTS" value={data.profileSummary.unmappedVariantCount}/>
   <Metric label="REFERENCE DATASETS" value={data.datasets.length}/>
  </div>
  <div className="interpretation-note"><Database size={17}/><p><strong>This cannot tell whether a person or specimen is cancerous or benign.</strong> It compares recorded gene symbols only. Reference cohorts may have different assays and coverage; an unrecorded variant is not confirmed absent.</p></div>
  {data.warnings.map(warning=><p className="table-note" key={warning.code}>{warning.message}</p>)}
  {data.datasets.map(dataset=><article className="cohort-dataset" key={`${dataset.datasetId}@${dataset.version}`}>
   <div className="cohort-dataset-heading"><div><strong>{dataset.datasetId} · {dataset.version}</strong><small>Source release: {dataset.sourceVersion} · {dataset.eligiblePatientCount} eligible patients · {dataset.excludedHeldOutPatientCount} held-out patients excluded</small></div><SourceLink href={dataset.sourceUrl}>Source dataset</SourceLink></div>
   {dataset.cancerGroups.map(group=><details className="cohort-group" key={group.cancerType||'unspecified'}>
    <summary><span>{group.cancerType||'Cancer type unspecified'}</span><Badge>{group.patientCount} patients</Badge><span>Mean gene Jaccard {percent(group.meanJaccard)}</span></summary>
    <div className="cohort-group-metrics">
     <Metric label="MEAN OVERLAP" value={percent(group.meanJaccard)}/>
     <Metric label="MEDIAN OVERLAP" value={percent(group.medianJaccard)}/>
     <Metric label="MAXIMUM OVERLAP" value={percent(group.maximumJaccard)}/>
     <Metric label="MEAN SHARED GENES" value={group.meanSharedGeneCount.toFixed(2)}/>
     <Metric label="MEAN RECORDED GENES / PATIENT" value={group.meanRecordedGeneCount.toFixed(1)}/>
     <Metric label="MEDIAN RECORDED GENES / PATIENT" value={group.medianRecordedGeneCount.toFixed(1)}/>
    </div>
    <div className="table-scroll"><table className="case-table"><thead><tr><th>PROFILE GENE</th><th>REFERENCE PATIENTS WITH RECORDED VARIANT</th><th>OBSERVED PREVALENCE</th><th>95% WILSON INTERVAL</th></tr></thead><tbody>
     {group.genePrevalence.map(item=><tr key={item.gene}><td>{item.gene}</td><td>{item.carrierCount} / {item.denominator}</td><td>{percent(item.prevalence)}</td><td>{percent(item.confidenceInterval95.lower)} - {percent(item.confidenceInterval95.upper)}</td></tr>)}
    </tbody></table></div>
   </details>)}
  </article>)}
 </section>;
}

function Metric({label,value}){
 return <div className="cohort-metric"><span>{label}</span><strong>{value}</strong></div>;
}
