import { clinicalReportStore } from '../evidence/evidence.reports.js';
import { withLiteratureSummaries } from '../literature/literature.summary.js';

// Sidecars enrich the shareable report without changing the frozen v1 artifact contract.
export async function reportSupplements(service, run) {
  const db = service.models.AnalysisRun.db;
  const [mutations, saved, clinical, tumor] = await Promise.all([
    service.profiles.listMutations(run.profileId, { page: 1, limit: 100 }),
    db.collection('analysis_literature_reports').findOne({ _id: run.analysisId }),
    clinicalReportStore(db).read(run.analysisId).catch(error => { if (error.code === 'NOT_FOUND') return null; throw error; }),
    (() => {
      const slot = run.slots.find(s => s.moduleId === 'tumorResearch' && s.status === 'COMPLETED');
      return slot ? service.readArtifact(slot.artifactId) : null;
    })(),
  ]);
  return {
    generatedAt: new Date().toISOString(), mutations,
    literature: withLiteratureSummaries(saved?.report), clinicalReport: clinical,
    tumorResearch: tumor,
    limitations: [
      'Research exploration only; not a diagnosis, prescription, or prediction of treatment benefit.',
      'Missing, failed, and unrequested analyses are reported explicitly and are not negative findings.',
      'CIViC associations and PubMed search results have different review and applicability criteria.',
      'The mutation table contains the first 100 records; its pagination states the complete profile count.',
      'The report uses saved research results and does not launch new analysis or literature retrieval.',
    ],
  };
}
