const reasons = {
  MODULE_UNAVAILABLE: 'The worker that claimed this analysis did not have the clinical-evidence module loaded. Start an up-to-date worker from this project, then run a new evaluation.',
  UNSUPPORTED_CONFIGURATION: 'The worker and API have incompatible module versions or resource limits. Restart both from the same checkout, then run a new evaluation.',
  DEPENDENCY_FAILURE: 'An upstream analysis module did not complete. Review its status before running again.',
  MISSING_INPUT_FIELDS: 'Required mutation annotations are missing. Review the mutation outcomes or annotation source.',
  MISSING_REFERENCE_RESOURCE: 'A required reference resource is unavailable. Check the configured reference data.',
  SERVICE_UNAVAILABLE: 'A required service was unavailable. Review the detailed report and try a new evaluation after connectivity is restored.',
  TIMEOUT: 'The worker timed out while evaluating this profile. Review provider availability before trying again.',
};
export function analysisFailure(job) {
  const failed = (job.modules || job.slots || []).find(m => ['FAILED', 'SKIPPED'].includes(m.status));
  const code = failed?.skipReason || failed?.errors?.[0]?.code || job.errors?.[0]?.code;
  return {
    code: code || (job.requiresRecovery ? 'RECOVERY_REQUIRED' : 'MODULE_FAILED'),
    message: reasons[code] || (job.requiresRecovery
      ? 'This analysis lost its worker lease and requires operator recovery. Start a new evaluation only after the old worker is stopped.'
      : 'The module failed before a detailed report was available. Review the analysis module diagnostics.'),
  };
}
