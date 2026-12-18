export const queryKeys = {
  authMe: (scope = 'anon') => ['auth', 'me', scope],
  capabilities: (scope = 'anon') => ['capabilities', scope],
  analysisModules: (scope = 'anon') => ['analysis', 'modules', scope],
  cases: (scope, params = {}) => ['cases', scope, params],
  caseDetail: (scope, caseId) => ['case', scope, caseId],
  caseProfiles: (scope, caseId, params = {}) => ['case', scope, caseId, 'profiles', params],
  profile: (scope, profileId) => ['profile', scope, profileId],
  profileAnalyses: (scope, profileId, params = {}) => ['profile', scope, profileId, 'analyses', params],
  analysisStatus: (scope, analysisId) => ['analysis', scope, analysisId, 'status'],
  analysisSummary: (scope, analysisId) => ['analysis', scope, analysisId, 'summary'],
  analysisClinicalEvidence: (scope, analysisId) => ['analysis', scope, analysisId, 'clinical-evidence'],
  analysisSavedEvidence: (scope, analysisId) => ['analysis', scope, analysisId, 'results', 'clinicalEvidence'],
};
