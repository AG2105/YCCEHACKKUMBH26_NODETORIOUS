import { reportSupplements } from './report.supplements.js';
import { Buffer } from 'node:buffer';
import { caseService } from '../cases/cases.service.js';
import { assertInput } from '../profiles/persistence.errors.js';
import { simulationRoutes } from './simulation.routes.js';
import { Router } from 'express';
import { consolidate, summary } from './report.service.js';
import { buildOncologyReportPdf } from './pdfGenerator.js';
import { sendSuccess } from '../../utils/responses.js';
import { evaluateModuleReadiness } from '../ingestion/quality/moduleReadiness.js';
import { liveModuleReadiness } from '../analysis/readiness.js';
export function reportRoutes(service) {
 const router=Router();
 router.get('/analyses/:analysisId/summary',async(req,res)=>sendSuccess(req,res,await summary(service,req.params.analysisId)));
 router.get('/analyses/:analysisId/report',async(req,res)=>{
  const result=await consolidate(service,req.params.analysisId);
  if(req.query.download==='true')res.attachment('research-analysis.json');
  const run=await service.get(req.params.analysisId),header=await service.profiles.ready(run.profileId);
  let readiness=header.readiness;
  if(service.profiles.getCanonicalMutationProfile){
   const canonical=await service.profiles.getCanonicalMutationProfile(run.profileId);
   readiness=service.registry?await liveModuleReadiness(service.registry,canonical,run.configuration?.parameters??{}):evaluateModuleReadiness(canonical);
  }
  const simulationSlot=run.slots.find(s=>s.moduleId==='simulation'&&s.status==='COMPLETED');
  const payload={...await reportSupplements(service,run),result,case:await caseService(service.persistence).getCase(run.caseId),readiness,runStatus:run.status,moduleStates:(await summary(service,req.params.analysisId)).modules,researchOnly:true,simulation:simulationSlot?await service.readArtifact(simulationSlot.artifactId):null,simulationUrl:`/api/v1/analyses/${req.params.analysisId}/results/simulation`};
  assertInput(Buffer.byteLength(JSON.stringify(payload))<=33554432,'Report exceeds limit; retrieve individual results',413,'UNSUPPORTED_INPUT');
  sendSuccess(req,res,payload);
 });
 router.get('/analyses/:analysisId/report/pdf',async(req,res)=>{
  const result=await consolidate(service,req.params.analysisId);
  const run=await service.get(req.params.analysisId);
  const payload={...await reportSupplements(service,run),result,case:await caseService(service.persistence).getCase(run.caseId),runStatus:run.status,moduleStates:(await summary(service,req.params.analysisId)).modules};
  assertInput(Buffer.byteLength(JSON.stringify(payload))<=33554432,'Report exceeds limit; retrieve individual results',413,'UNSUPPORTED_INPUT');
  const pdfBuffer=buildOncologyReportPdf(payload);
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition',`attachment; filename="oncology-board-report-${req.params.analysisId}.pdf"`);
  res.status(200).send(pdfBuffer);
 });
 router.get('/analyses/:analysisId/knowledge-graph',async(req,res)=>sendSuccess(req,res,(await service.results(req.params.analysisId,'knowledgeGraph')).result.data));
 router.use(simulationRoutes(service));
 return router;
}
