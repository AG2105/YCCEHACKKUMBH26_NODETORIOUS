import {useOutletContext,useParams} from 'react-router-dom';
import CohortComparison from '../../components/CohortComparison';
import {ErrorNotice} from '../../components/ui';
import {ModuleStatusNotice,ScientificLimitationNote} from '../../components/common/StateViews';
import {useAnalysisModuleResultQuery} from '../../lib/query/hooks';
export default function AnalysisCohortsPage(){
 const {analysisId}=useParams();
 const {analysis}=useOutletContext()||{};
 const slot=(analysis?.slots||analysis?.modules||[]).find(s=>s.moduleId==='cohortComparison');
 const pending=['PENDING','QUEUED','RUNNING'].includes(slot?.status);
 const resultQuery=useAnalysisModuleResultQuery(analysisId,'cohortComparison',{enabled:slot?.status==='COMPLETED'});
 return <div className="page-stack"><ErrorNotice error={resultQuery.error}/>{pending||resultQuery.isLoading?<ModuleStatusNotice status={slot?.status||'LOADING'} message={pending?'Cohort comparison is queued or running. Results will appear after the worker finishes.':'Loading cohort comparison…'}/>:<CohortComparison result={resultQuery.data?.result||null} moduleState={slot}/>}<ScientificLimitationNote title="Public cohort context">This comparison describes recorded mutated genes in imported reference cohorts. It is not a cancer diagnosis, prognosis, or patient response prediction. Held-out reference patients are excluded.</ScientificLimitationNote></div>;
}
