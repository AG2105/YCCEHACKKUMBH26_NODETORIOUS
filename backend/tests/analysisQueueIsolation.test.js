import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { analysisModels, initializeAnalyses } from '../src/models/analysis.js';
import { caseService } from '../src/modules/cases/cases.service.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
let db;
beforeAll(async()=>{db=await isolatedMongo();},120000);
afterAll(async()=>{await db?.close();});
describe('shared-database analysis queue isolation',()=>{
  it('keeps legacy workers away from namespaced clinical jobs',async()=>{
    const legacy=analysisModels(db.connection,{namespace:''});
    const clinical=analysisModels(db.connection,{namespace:'synthetic_clinical'});
    await initializeAnalyses(legacy);await initializeAnalyses(clinical);
    await clinical.AnalysisRun.create({analysisId:'analysis:synthetic-namespace-test',status:'QUEUED',slots:[]});
    const settings={ANALYSIS_WORKER_LEASE_MS:30000};
    expect(await new AnalysisWorker({models:legacy,settings}).claim()).toBeNull();
    const claimed=await new AnalysisWorker({models:clinical,settings}).claim();
    expect(claimed.analysisId).toBe('analysis:synthetic-namespace-test');
    expect(claimed.status).toBe('RUNNING');
    expect(clinical.AnalysisRun.collection.name).toBe('synthetic_clinical_analysis_runs');
    expect(await legacy.AnalysisRun.countDocuments()).toBe(0);
  });
  it('prevents archival while another namespace is analyzing a shared case',async()=>{
    const cases=caseService(db.models);const c=await cases.createCase({displayLabel:'Synthetic shared case'});
    const other=analysisModels(db.connection,{namespace:'synthetic_other'});
    await other.AnalysisRun.create({analysisId:'analysis:synthetic-shared-archive',caseId:c.caseId,status:'QUEUED',slots:[]});
    await expect(cases.archiveCase(c.caseId)).rejects.toThrow('active analyses');
  });
  it('keeps registry models separate and rejects unsafe namespace values',()=>{
    const a=analysisModels(db.connection,{namespace:'synthetic_a'});
    const b=analysisModels(db.connection,{namespace:'synthetic_b'});
    expect(a.AnalysisRun).not.toBe(b.AnalysisRun);
    expect(a.AnalysisArtifact.collection.name).toBe('synthetic_a_analysis_artifacts');
    expect(()=>analysisModels(db.connection,{namespace:'invalid.namespace'})).toThrow('Invalid ANALYSIS_QUEUE_NAMESPACE');
  });
});
