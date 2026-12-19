import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { assertInput } from '../profiles/persistence.errors.js';
import { clinicalReportStore } from '../evidence/evidence.reports.js';
// Each scenario is an independent durable analysis, using the existing queue/artifact model.
export function simulationRoutes(service) {
 const router=Router();
 const schema=z.object({configuration:z.record(z.string(),z.unknown())}).strict();
 router.post('/analyses/:analysisId/simulations',async(req,res)=>{
  const parent=await service.get(req.params.analysisId),body=schema.parse(req.body);
  assertInput(parent.slots.some(s=>s.moduleId==='clonalEvolution'&&s.status==='COMPLETED'),'Completed clonal result required',409,'VALIDATION_ERROR');
  const requested=(body.configuration.hypotheticalTherapySchedule??[]).map(p=>p.drugId);
  const allowed=new Set(parent.configuration.parameters.resistanceForecast?.drugIds??[]);
  const evidenceSlot=parent.slots.find(s=>s.moduleId==='clinicalEvidence'&&s.status==='COMPLETED'&&s.artifactId);
  if(evidenceSlot?.artifactId){
    const evidence=await service.readArtifact(evidenceSlot.artifactId);
    for(const row of evidence.data??[])for(const drug of row.therapyIds??[])allowed.add(drug);
    if(requested.some(id=>!allowed.has(id))){
      const sourceId=evidenceSlot.reusedFrom?evidence.analysisId:req.params.analysisId;
      try{
        const report=await clinicalReportStore(service.models.AnalysisRun.db).read(sourceId);
        for(const outcome of report?.results??[]){
          for(const item of [...(outcome.evidence??[]),...(outcome.assertions??[])]){
            if(item.publication?.retracted)continue;
            for(const therapy of item.therapies??[]){
              if(therapy?.id)allowed.add(`civic:therapy:${therapy.id}`);
            }
          }
        }
      }catch(err){
        if(err?.statusCode!==404)throw err;
      }
    }
  }
  assertInput(requested.every(id=>allowed.has(id)),'Drug identifier has no evidence or response result in this analysis',400,'VALIDATION_ERROR');
  const reuseEvidence=evidenceSlot?.moduleVersion===service.registry.get('clinicalEvidence')?.moduleVersion && evidenceSlot;
  const configuration={modules:evidenceSlot?['simulation','clinicalEvidence']:['simulation'],parameters:{clonalEvolution:parent.configuration.parameters.clonalEvolution??{},resistanceForecast:{drugIds:[...new Set([...(parent.configuration.parameters.resistanceForecast?.drugIds??[]),...(body.configuration.hypotheticalTherapySchedule??[]).map(p=>p.drugId)])]},simulation:body.configuration},independentRerun:true};
  const reuse=reuseEvidence?{clinicalEvidence:{...evidenceSlot,sourceAnalysisId:evidenceSlot.reusedFrom??parent.analysisId}}:{};
  const run=await service.create(parent.profileId,configuration,null,null,reuse,parent.analysisId);
  sendSuccess(req,res,{simulationId:run.analysisId,parentAnalysisId:parent.analysisId,run},202);
 });
 router.get('/analyses/:analysisId/simulations',async(req,res)=>{await service.get(req.params.analysisId);const items=await service.models.AnalysisRun.find({parentAnalysisId:req.params.analysisId}).select({analysisId:1,status:1,createdAt:1,completedAt:1,parentAnalysisId:1,_id:0}).sort({createdAt:-1}).limit(100).lean();sendSuccess(req,res,{items,limit:100});});
 return router;
}
