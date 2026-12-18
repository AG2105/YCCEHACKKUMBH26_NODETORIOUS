import { evaluateModuleReadiness } from '../ingestion/quality/moduleReadiness.js';
import { configuredClonalProfile } from './clonal.adapters.js';

export async function liveModuleReadiness(registry, profile, parameters = {}) {
  const inputs = evaluateModuleReadiness(profile);
  if (parameters.clonalEvolution) inputs.clonalEvolution = evaluateModuleReadiness(configuredClonalProfile(profile, parameters.clonalEvolution)).clonalEvolution;
  if (parameters.resistanceForecast?.drugIds?.length) inputs.resistanceForecast = { status: 'INPUT_READY', missingPrerequisites: [] };
  const rows = await Promise.all(registry.list().filter(m => m.available).map(async mod => {
    const base = inputs[mod.id] ?? { status: 'INPUT_READY', missingPrerequisites: [] };
    if (base.status === 'BLOCKED' || (base.status === 'CONFIGURATION_REQUIRED' && !(mod.id === 'clonalEvolution' && parameters.clonalEvolution))) return [mod.id, base];
    try {
      const checked = await registry.get(mod.id).readiness?.({ profile, readiness: inputs, configuration: parameters[mod.id] ?? {} });
      if (checked && !checked.ready) return [mod.id, { ...base, status: 'BLOCKED', reason: checked.reason, missingPrerequisites: checked.reason === 'MISSING_INPUT_FIELDS' && checked.missingPrerequisites ? checked.missingPrerequisites : [{SERVICE_UNAVAILABLE: 'ML service connection', MISSING_REFERENCE_RESOURCE: 'matching reference dataset', UNSUPPORTED_CONFIGURATION: 'supported input configuration'}[checked.reason] ?? 'required module inputs'] }];
      return [mod.id, { ...base, status: 'INPUT_READY' }];
    } catch {
      return [mod.id, { ...base, status: 'BLOCKED', reason: 'SERVICE_UNAVAILABLE', missingPrerequisites: ['module service or reference connection'] }];
    }
  }));
  return { ...inputs, ...Object.fromEntries(rows) };
}
