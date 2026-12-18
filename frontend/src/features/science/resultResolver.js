/**
 * Resolves the UI state for a scientific module result page.
 * Distinguishes global capability state, run slot state, and fetched artifact validity.
 */
export function resolveModuleResultState({ moduleId, analysis, capability, resultQuery }) {
  const slots = analysis?.slots || analysis?.modules || [];
  const slot = slots.find(s => s.moduleId === moduleId);
  if (slot?.status !== 'COMPLETED' && capability && ['disabled', 'unregistered', 'unavailable'].includes(capability.state)) {
    return { kind: capability.state, reason: capability.reason };
  }

  if (!slot || slot.status === 'NOT_REQUESTED') {
    if (!slot && analysis?.status === 'QUEUED') return { kind: 'queued', reason: 'Analysis is queued.' };
    if (!slot && analysis?.status === 'RUNNING') return { kind: 'running', reason: 'Analysis is running.' };
    return { kind: 'not_requested', reason: `Module "${moduleId}" was not requested in this analysis run.` };
  }

  if (slot.status === 'PENDING' || slot.status === 'QUEUED') {
    return { kind: 'queued', reason: 'Module execution is queued.' };
  }
  if (slot.status === 'RUNNING') {
    return { kind: 'running', reason: 'Module execution is in progress.' };
  }
  if (slot.status === 'CANCELLED') {
    return { kind: 'cancelled', reason: 'Module execution was cancelled.' };
  }
  if (slot.status === 'FAILED' || slot.status === 'SKIPPED') {
    if (slot.status === 'SKIPPED' && ['MISSING_INPUT_FIELDS', 'MISSING_REFERENCE_RESOURCE', 'UNSUPPORTED_CONFIGURATION', 'DEPENDENCY_FAILURE', 'INSUFFICIENT_DATA_QUALITY'].includes(slot.skipReason)) {
      const reasons = {
        MISSING_INPUT_FIELDS: 'Required profile inputs or run parameters are missing.',
        MISSING_REFERENCE_RESOURCE: 'A matching reference dataset is required.',
        UNSUPPORTED_CONFIGURATION: 'The current input configuration is not supported by this module.',
        DEPENDENCY_FAILURE: 'An upstream module did not complete. Configure its required inputs before rerunning.',
        INSUFFICIENT_DATA_QUALITY: 'Resolve the reported data-quality issues before rerunning.',
      };
      return { kind: 'prerequisites', reason: reasons[slot.skipReason], moduleId, slot };
    }
    const errMsg = slot.errors?.[0]?.message || slot.skipReason || 'Module did not produce a result.';
    return { kind: 'failed', reason: errMsg, slot };
  }

  if (resultQuery?.isLoading) {
    return { kind: 'loading', reason: 'Loading validated module artifact…' };
  }
  if (resultQuery?.isError) {
    if (resultQuery.error?.code === 'CONTRACT_MISMATCH') {
      return { kind: 'invalid_contract', reason: resultQuery.error.message, error: resultQuery.error };
    }
    return { kind: 'unavailable', reason: resultQuery.error?.message || 'Result artifact unavailable.', error: resultQuery.error };
  }

  const envelope = resultQuery?.data;
  const data = envelope?.result?.data;
  if (!envelope || data === null || data === undefined) {
    return { kind: 'unavailable', reason: 'No result payload was returned.' };
  }

  const warnings = envelope.result?.warnings || [];
  return {
    kind: warnings.length > 0 ? 'partially_available' : 'completed',
    envelope,
    data,
    warnings,
    provenance: envelope.result?.provenance || null,
    reusedFrom: envelope.reusedFrom || null,
  };
}
