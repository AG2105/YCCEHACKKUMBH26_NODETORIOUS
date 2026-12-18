export const MODULE_ROUTE_META = {
  signatures: {
    moduleId: 'signatures',
    label: 'Mutational Signatures',
    implementedInFrontend: false,
    phase: 'FE-05',
  },
  pathways: {
    moduleId: 'pathways',
    label: 'Pathway Intelligence',
    implementedInFrontend: false,
    phase: 'FE-05',
  },
  evolution: {
    moduleId: 'clonalEvolution',
    label: 'Tumour Evolution',
    implementedInFrontend: false,
    phase: 'FE-05',
  },
  resistance: {
    moduleId: 'resistanceForecast',
    label: 'Resistance Radar',
    implementedInFrontend: false,
    phase: 'FE-05',
  },
  simulator: {
    moduleId: 'simulation',
    label: 'Simulation Laboratory',
    implementedInFrontend: false,
    phase: 'FE-06',
  },
  'knowledge-graph': {
    moduleId: 'knowledgeGraph',
    label: 'Knowledge Graph',
    implementedInFrontend: false,
    phase: 'FE-06',
  },
  evidence: {
    moduleId: 'clinicalEvidence',
    label: 'Clinical Evidence',
    implementedInFrontend: true,
    phase: 'FE-01',
  },
  report: {
    moduleId: null,
    label: 'Research Report',
    implementedInFrontend: false,
    phase: 'FE-06',
  },
  predictions: {
    moduleId: 'prediction',
    label: 'Predictive ML',
    implementedInFrontend: false,
    phase: 'Deferred',
  },
  cohorts: {
    moduleId: 'cohortComparison',
    label: 'Cohort Comparison',
    implementedInFrontend: true,
    phase: 'Integrated',
  },
  counterfactuals: {
    moduleId: 'counterfactuals',
    label: 'Counterfactual Analysis',
    implementedInFrontend: false,
    phase: 'Deferred',
  },
  trials: {
    moduleId: 'clinicalTrials',
    label: 'Clinical Trials',
    implementedInFrontend: false,
    phase: 'Deferred',
  },
  literature: {
    moduleId: 'literature',
    label: 'Scientific Literature',
    implementedInFrontend: false,
    phase: 'Deferred',
  },
};

/**
 * Resolves the capability state for a module or route key from /api/v1/capabilities.
 * Distinguishes: 'available' | 'disabled' | 'unregistered' | 'unavailable' | 'unknown'.
 */
export function resolveModuleCapability(moduleOrRouteKey, { capabilities, isError, isLoading } = {}) {
  const meta = MODULE_ROUTE_META[moduleOrRouteKey];
  const moduleId = meta ? meta.moduleId : moduleOrRouteKey;

  if (isLoading) {
    return { state: 'loading', reason: 'Checking backend capabilities…', module: null };
  }
  if (isError || !capabilities) {
    return {
      state: 'unknown',
      reason: 'Backend capability status could not be verified.',
      module: null,
    };
  }

  if (!moduleId) {
    // Consolidated report is a core backend endpoint, not a registry module.
    return { state: 'available', reason: 'Consolidated JSON report supported.', module: null };
  }

  const descriptor = capabilities.modules?.find(m => m.id === moduleId) || null;
  const unavailableReason = capabilities.unavailable?.[moduleId];

  if (descriptor?.available) {
    return { state: 'available', reason: descriptor.description || 'Available', module: descriptor };
  }

  if (moduleId === 'signatures' && descriptor && !descriptor.available) {
    return {
      state: 'disabled',
      reason: capabilities.signatureGate || 'Signature inference is gated until reference FASTA and COSMIC matrix are enabled.',
      module: descriptor,
    };
  }

  if (descriptor && !descriptor.available) {
    return {
      state: 'unregistered',
      reason: unavailableReason || 'Module is not registered on the backend worker.',
      module: descriptor,
    };
  }

  if (unavailableReason) {
    return {
      state: 'unavailable',
      reason: unavailableReason,
      module: null,
    };
  }

  return {
    state: 'unavailable',
    reason: 'Module is not available in this backend environment.',
    module: null,
  };
}
