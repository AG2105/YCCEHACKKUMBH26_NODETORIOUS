const reasons = {
  MODULE_UNAVAILABLE: 'The worker that claimed this analysis did not have the requested module loaded. Start an up-to-date worker from this project, then run a new evaluation.',
  UNSUPPORTED_CONFIGURATION: 'The worker and API have incompatible module versions or resource limits. Restart both from the same checkout, then run a new evaluation.',
  DEPENDENCY_FAILURE: 'An upstream analysis module did not complete. Review its status before running again.',
  MISSING_INPUT_FIELDS: 'Required mutation annotations are missing. Review the mutation outcomes or annotation source.',
  MISSING_REFERENCE_RESOURCE: 'A required reference resource is unavailable. Check the configured reference data.',
  SERVICE_UNAVAILABLE: 'A required service was unavailable. Review the detailed report and try a new evaluation after connectivity is restored.',
  TIMEOUT: 'The worker timed out while evaluating this profile. Review provider availability before trying again.',
};
export function clinicalReportFailure(report) {
  if (!report || !['partial', 'unavailable'].includes(report.status)) return null;
  const results = report.results || [];
  if (results.some(result => ['provider_unavailable', 'snapshot_miss'].includes(result.status))) {
    return { code: 'PROVIDER_UNAVAILABLE', message: 'Some evidence sources could not be retrieved. Review mutation outcomes for source errors, then retry the evaluation.' };
  }
  if (report.unresolved?.length || results.some(result => result.status === 'insufficient_annotation')) {
    const annotationUnavailable = report.annotationResults?.some(result => result.summary?.fallbackCount > 0);
    return {
      code: annotationUnavailable ? 'ANNOTATION_UNAVAILABLE' : 'MISSING_INPUT_FIELDS',
      message: annotationUnavailable
        ? 'Ensembl could not supply usable annotations for some mutations. Check annotation service connectivity and retry, or upload a profile with gene symbols and protein changes. Review mutation outcomes for affected mutations.'
        : 'Some mutations lack a gene symbol or protein change required for evidence lookup. Upload an annotated profile and run a new evaluation. Review mutation outcomes for affected mutations.',
    };
  }
  return null;
}
export function analysisFailure(job, report = null) {
  const reportFailure = clinicalReportFailure(report);
  if (reportFailure) return reportFailure;
  const failed = [...(job.slots || []), ...(job.modules || [])].find(m => ['FAILED', 'SKIPPED'].includes(m.status));
  const code = failed?.skipReason || failed?.errors?.[0]?.code || job.errors?.[0]?.code;
  return {
    code: code || (job.requiresRecovery ? 'RECOVERY_REQUIRED' : 'MODULE_FAILED'),
    message: reasons[code] || (job.requiresRecovery
      ? 'This analysis lost its worker lease and requires operator recovery. Start a new evaluation only after the old worker is stopped.'
      : 'The module failed before a detailed report was available. Review the analysis module diagnostics.'),
  };
}

// Diagnose from outcomes, including saved reports made by older workers.
export function clinicalEvidenceFailure(report) {
  const results = report?.results || [];
  if (results.some(r => ['provider_unavailable', 'snapshot_miss'].includes(r.status))) {
    return { code: 'PROVIDER_UNAVAILABLE', message: 'An evidence provider or reference snapshot was unavailable. Review mutation outcomes before retrying.' };
  }
  if (results.some(r => r.status === 'insufficient_annotation') || report?.unresolved?.length) {
    const annotations = report.annotationResults?.flatMap(a => a.annotatedMutations || []) || [];
    const noncoding = annotations.filter(a => ['ensembl_vep', 'cache'].includes(a.annotationSource) && !a.proteinChange);
    return { code: 'MISSING_INPUT_FIELDS', message: noncoding.length
      ? `Ensembl returned no protein change for ${noncoding.length} variant(s). This CIViC lookup requires a protein change or verified CIViC variant ID. Check the mutation coordinates and genome build, or upload a MAF with verified HGVSp_Short annotations. Intronic and downstream variants may legitimately have no protein change.`
      : 'Some variants lack the gene or protein annotations required for CIViC lookup. Review mutation outcomes and supply verified annotations; retrying the same input may not resolve this.' };
  }
  return null;
}
