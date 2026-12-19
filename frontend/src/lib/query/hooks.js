import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import {
  AuthMeSchema,
  CapabilitiesSchema,
  CasesListSchema,
  ResearchCaseSchema,
  ProfilesListSchema,
  MutationProfileSchema,
  ProfileUploadResponseSchema,
  ModuleDescriptorSchema,
  AnalysisRunSchema,
  AnalysesListSchema,
  AnalysisSummarySchema,
  IngestionInspectSchema,
  IngestionNormalizeSchema,
  ProfileQualitySchema,
  ProfileReadinessSchema,
  ProfileProvenanceSchema,
  MutationsListSchema,
  CopyNumberSegmentsListSchema,
  ModuleResultEnvelopeSchema,
  GenomeBrowserResponseSchema,
  ProteinsResponseSchema,
  AssistantContextResponseSchema,
  AssistantHistoryResponseSchema,
  AssistantChatResponseSchema,
} from '../../contracts/api';
import { queryKeys } from './keys';
import { useAuth } from '../../features/auth/useAuth';
import { buildAutoAnalysisPayload } from '../../features/ingestion/ingestionUtils';
import { z } from 'zod';

const ModulesListSchema = z.array(ModuleDescriptorSchema);
export const CASE_RESEARCH_MODULES = ['tumorResearch', 'clonalEvolution', 'resistanceForecast', 'clinicalEvidence'];

function caseResearchOptions(scope, profileId) {
  return {
    queryKey: ['case-research', scope, profileId],
    queryFn: async () => {
      let body = { modules: CASE_RESEARCH_MODULES, parameters: { tumorResearch: { network: true } } };
      try {
        const [profile, mutRes, segRes] = await Promise.all([
          api(`/profiles/${profileId}`),
          api(`/profiles/${profileId}/mutations?page=1&limit=100`),
          api(`/profiles/${profileId}/copy-number-segments?page=1&limit=100`).catch(() => ({ items: [] })),
        ]);
        const mutations = Array.isArray(mutRes?.items) ? [...mutRes.items] : [];
        const totalMuts = mutRes?.pagination?.total ?? mutations.length;
        for (let page = 2; mutations.length < totalMuts && page <= 10; page += 1) {
          const next = await api(`/profiles/${profileId}/mutations?page=${page}&limit=100`);
          if (!next?.items?.length) break;
          mutations.push(...next.items);
        }
        const segments = Array.isArray(segRes?.items) ? [...segRes.items] : [];
        const totalSegs = segRes?.pagination?.total ?? segments.length;
        for (let page = 2; segments.length < totalSegs && page <= 10; page += 1) {
          const next = await api(`/profiles/${profileId}/copy-number-segments?page=${page}&limit=100`).catch(() => ({ items: [] }));
          if (!next?.items?.length) break;
          segments.push(...next.items);
        }
        if (profile?.sampleMetadata?.length && mutations.length) {
          const auto = buildAutoAnalysisPayload({
            ...profile,
            mutations,
            copyNumberSegments: segments,
          });
          body = { modules: CASE_RESEARCH_MODULES, parameters: auto.parameters };
        }
      } catch {
        // Fall back to baseline case research modules when profile metadata cannot be pre-fetched.
      }
      return api(`/profiles/${profileId}/analyses`, {
        method: 'POST',
        body,
        schema: AnalysisRunSchema,
      });
    },
    staleTime: Infinity,
  };
}

export function useCaseResearchQuery(profileId, enabled) {
  const scope = useUserScope();
  return useQuery({ ...caseResearchOptions(scope, profileId), enabled: Boolean(enabled && profileId && scope !== 'anon') });
}

export function useUserScope() {
  const { user } = useAuth();
  return user?.userId || user?.id || user?.email || 'anon';
}

export function useCapabilitiesQuery() {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.capabilities(scope),
    queryFn: ({ signal }) => api('/capabilities', { signal, schema: CapabilitiesSchema }),
    enabled: Boolean(user),
    staleTime: 60_000,
    retry: false,
  });
}

export function useAnalysisModulesQuery() {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisModules(scope),
    queryFn: ({ signal }) => api('/analysis/modules', { signal, schema: ModulesListSchema }),
    enabled: Boolean(user),
    staleTime: 60_000,
    retry: false,
  });
}

export function useCasesQuery({ page = 1, limit = 10, status = 'ACTIVE', cancerType = '', sort = '-createdAt' } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  const params = { page, limit, status, ...(cancerType ? { cancerType } : {}), sort };
  const qs = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    status,
    sort,
  });
  if (cancerType.trim()) qs.set('cancerType', cancerType.trim());

  return useQuery({
    queryKey: queryKeys.cases(scope, params),
    queryFn: ({ signal }) =>
      api(`/cases?${qs.toString()}`, {
        signal,
        schema: CasesListSchema,
      }),
    enabled: Boolean(user),
  });
}

export function useCaseQuery(caseId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.caseDetail(scope, caseId),
    queryFn: ({ signal }) => api(`/cases/${caseId}`, { signal, schema: ResearchCaseSchema }),
    enabled: Boolean(user && caseId),
  });
}

export function useCaseProfilesQuery(caseId, { page = 1, limit = 100 } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.caseProfiles(scope, caseId, { page, limit }),
    queryFn: ({ signal }) =>
      api(`/cases/${caseId}/profiles?page=${page}&limit=${limit}`, {
        signal,
        schema: ProfilesListSchema,
      }),
    enabled: Boolean(user && caseId),
  });
}

export function useProfileQuery(profileId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profile(scope, profileId),
    queryFn: ({ signal }) => api(`/profiles/${profileId}`, { signal, schema: MutationProfileSchema }),
    enabled: Boolean(user && profileId),
  });
}

export function useProfileMutationsQuery(profileId, filters = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  return useQuery({
    queryKey: queryKeys.profileMutations(scope, profileId, filters),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/mutations?${qs.toString()}`, {
        signal,
        schema: MutationsListSchema,
      }),
    enabled: Boolean(user && profileId),
  });
}

export function useProfileSegmentsQuery(profileId, { page = 1, limit = 25 } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileSegments(scope, profileId, { page, limit }),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/copy-number-segments?page=${page}&limit=${limit}`, {
        signal,
        schema: CopyNumberSegmentsListSchema,
      }),
    enabled: Boolean(user && profileId),
    retry: false,
  });
}

export function useProfileQualityQuery(profileId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileQuality(scope, profileId),
    queryFn: ({ signal }) => api(`/profiles/${profileId}/quality`, { signal, schema: ProfileQualitySchema }),
    enabled: Boolean(user && profileId),
    retry: false,
  });
}

export function useProfileGenomeBrowserQuery(profileId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileGenomeBrowser(scope, profileId),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/genome-browser`, { signal, schema: GenomeBrowserResponseSchema }),
    enabled: Boolean(user && profileId),
    staleTime: Infinity,
    retry: false,
  });
}

export function useProfileProteinsQuery(profileId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileProteins(scope, profileId),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/proteins`, { signal, schema: ProteinsResponseSchema }),
    enabled: Boolean(user && profileId),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useProfileReadinessQuery(profileId, parameters = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: [...queryKeys.profileReadiness(scope, profileId), parameters],
    queryFn: ({ signal }) => api(`/profiles/${profileId}/readiness`, { signal, schema: ProfileReadinessSchema,
      ...(Object.keys(parameters).length ? { method: 'POST', body: { parameters } } : {}),
    }),
    enabled: Boolean(user && profileId),
    retry: false,
    staleTime: 5_000,
    refetchInterval: 15_000,
  });
}

export function useProfileProvenanceQuery(profileId, { page = 1, limit = 5 } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileProvenance(scope, profileId, { page, limit }),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/provenance?page=${page}&limit=${limit}`, {
        signal,
        schema: ProfileProvenanceSchema,
      }),
    enabled: Boolean(user && profileId),
    retry: false,
  });
}

export function useProfileAnalysesQuery(profileId, { page = 1, limit = 20 } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.profileAnalyses(scope, profileId, { page, limit }),
    queryFn: ({ signal }) =>
      api(`/profiles/${profileId}/analyses?page=${page}&limit=${limit}`, {
        signal,
        schema: AnalysesListSchema,
      }),
    enabled: Boolean(user && profileId),
  });
}

export function useAnalysisStatusQuery(analysisId, { poll = false } = {}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisStatus(scope, analysisId),
    queryFn: async ({ signal }) => {
      const run = await api(`/analyses/${analysisId}/status`, { signal, schema: AnalysisRunSchema });
      if (run.profileId) qc.setQueriesData({ queryKey: ['profile', scope, run.profileId, 'analyses'] }, previous => previous?.items ? { ...previous, items: previous.items.map(item => item.analysisId === run.analysisId ? { ...item, ...run } : item) } : previous);
      return run;
    },
    enabled: Boolean(user && analysisId),
    refetchInterval: query => {
      if (!poll) return false;
      const status = query.state.data?.status;
      return status === 'QUEUED' || status === 'RUNNING' ? (typeof poll === 'number' ? poll : 2500) : false;
    },
  });
}

export function useAnalysisModuleResultQuery(analysisId, moduleId, { enabled = true } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisModuleResult(scope, analysisId, moduleId),
    queryFn: ({ signal }) =>
      api(`/analyses/${analysisId}/results/${moduleId}`, {
        signal,
        schema: ModuleResultEnvelopeSchema,
      }),
    enabled: Boolean(user && analysisId && moduleId && enabled),
    staleTime: Infinity,
    retry: false,
  });
}

export function useAnalysisSummaryQuery(analysisId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisSummary(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/summary`, { signal, schema: AnalysisSummarySchema }),
    enabled: Boolean(user && analysisId),
    retry: false,
  });
}

export function useAnalysisKnowledgeGraphQuery(analysisId, { enabled = true } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisKnowledgeGraph(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/knowledge-graph`, { signal }),
    enabled: Boolean(user && analysisId && enabled),
    staleTime: Infinity,
    retry: false,
  });
}

export function useAnalysisSimulationsQuery(analysisId, { enabled = true } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisSimulations(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/simulations`, { signal }),
    enabled: Boolean(user && analysisId && enabled),
    retry: false,
  });
}

export function useCreateSimulationMutation(analysisId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: configuration =>
      api(`/analyses/${analysisId}/simulations`, {
        method: 'POST',
        body: { configuration },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.analysisSimulations(scope, analysisId) });
    },
  });
}

export function useAnalysisReportQuery(analysisId, { enabled = true } = {}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisReport(scope, analysisId),
    queryFn: async ({ signal }) => {
      const payload = await api(`/analyses/${analysisId}/report`, { signal });
      if (['COMPLETED','PARTIALLY_COMPLETED','FAILED','CANCELLED'].includes(payload.runStatus)) {
        const key = queryKeys.analysisStatus(scope, analysisId);
        await qc.cancelQueries({ queryKey: key, exact: true });
        qc.setQueryData(key, previous => previous ? { ...previous, status: payload.runStatus, progress: 100 } : previous);
      }
      return payload;
    },
    enabled: Boolean(user && analysisId && enabled),
    retry: false,
  });
}

export function useCreateCaseMutation() {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: payload => api('/cases', { method: 'POST', body: payload, schema: ResearchCaseSchema }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cases', scope] });
    },
  });
}

export function useUpdateCaseMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: payload => api(`/cases/${caseId}`, { method: 'PATCH', body: payload, schema: ResearchCaseSchema }),
    onSuccess: updated => {
      qc.setQueryData(queryKeys.caseDetail(scope, caseId), prev => ({ ...(prev || {}), ...updated }));
      qc.invalidateQueries({ queryKey: queryKeys.caseDetail(scope, caseId) });
      qc.invalidateQueries({ queryKey: ['cases', scope] });
    },
  });
}

export function useArchiveCaseMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: () => api(`/cases/${caseId}`, { method: 'DELETE', schema: ResearchCaseSchema }),
    onSuccess: archived => {
      qc.setQueryData(queryKeys.caseDetail(scope, caseId), prev => ({ ...(prev || {}), ...archived }));
      qc.invalidateQueries({ queryKey: queryKeys.caseDetail(scope, caseId) });
      qc.invalidateQueries({ queryKey: ['cases', scope] });
    },
  });
}

function buildIngestionForm({ file, copyNumberFile, options }) {
  const form = new FormData();
  form.append('file', file);
  if (copyNumberFile) form.append('copyNumber', copyNumberFile);
  if (options && Object.keys(options).length > 0) {
    form.append('options', JSON.stringify(options));
  }
  return form;
}

export function useInspectFileMutation() {
  return useMutation({
    mutationFn: ({ file, options, signal }) =>
      api('/ingestion/inspect', {
        method: 'POST',
        body: buildIngestionForm({ file, options }),
        signal,
        schema: IngestionInspectSchema,
      }),
  });
}

export function useNormalizeFileMutation() {
  return useMutation({
    mutationFn: ({ file, copyNumberFile, options, signal }) =>
      api('/ingestion/normalize', {
        method: 'POST',
        body: buildIngestionForm({ file, copyNumberFile, options }),
        signal,
        schema: IngestionNormalizeSchema,
      }),
  });
}

export function useUploadProfileMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: ({ file, copyNumberFile, options, genomeBuild, selectedSample }) => {
      const resolvedOptions =
        options ||
        (genomeBuild || selectedSample
          ? { ...(genomeBuild ? { genomeBuild } : {}), ...(selectedSample ? { selectedSample } : {}) }
          : {});
      return api(`/cases/${caseId}/profiles`, {
        method: 'POST',
        body: buildIngestionForm({ file, copyNumberFile, options: resolvedOptions }),
        schema: ProfileUploadResponseSchema,
      });
    },
    onSuccess: ({ profile }) => {
      qc.invalidateQueries({ queryKey: queryKeys.caseProfiles(scope, caseId) });
      qc.invalidateQueries({ queryKey: queryKeys.caseDetail(scope, caseId) });
      qc.invalidateQueries({ queryKey: ['cases', scope] });
      void qc.prefetchQuery(caseResearchOptions(scope, profile.profileId));
    },
  });
}

export function useLaunchClinicalAnalysisMutation(profileId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: () =>
      api(`/profiles/${profileId}/analyses`, {
        method: 'POST',
        body: { modules: ['clinicalEvidence'], independentRerun: true },
        schema: AnalysisRunSchema,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['profile', scope, profileId, 'analyses'] });
    },
  });
}

export function useLaunchAnalysisMutation(profileId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: ({ payload, idempotencyKey }) =>
      api(`/profiles/${profileId}/analyses`, {
        method: 'POST',
        body: payload,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        schema: AnalysisRunSchema,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['profile', scope, profileId, 'analyses'] });
    },
  });
}

export function useRetryAnalysisMutation(analysisId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: ({ idempotencyKey } = {}) =>
      api(`/analyses/${analysisId}/retry`, {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        schema: AnalysisRunSchema,
      }),
    onSuccess: data => {
      qc.invalidateQueries({ queryKey: queryKeys.analysisStatus(scope, analysisId) });
      if (data?.analysisId) {
        qc.setQueryData(queryKeys.analysisStatus(scope, data.analysisId), data);
      }
    },
  });
}

export function useCancelAnalysisMutation(analysisId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: () => api(`/analyses/${analysisId}/cancel`, { method: 'POST', schema: AnalysisRunSchema }),
    onSuccess: data => {
      qc.setQueryData(queryKeys.analysisStatus(scope, analysisId), data);
      qc.invalidateQueries({ queryKey: queryKeys.analysisStatus(scope, analysisId) });
    },
  });
}

export function useRunCounterfactualMutation(analysisId) {
  return useMutation({
    mutationFn: payload =>
      api(`/analyses/${analysisId}/counterfactual`, {
        method: 'POST',
        body: payload || {},
      }),
  });
}

export function useAssistantContextQuery(caseId, analysisId = null) {
  const { user } = useAuth();
  const scope = useUserScope();
  const qs = analysisId ? `?analysisId=${encodeURIComponent(analysisId)}` : '';
  return useQuery({
    queryKey: queryKeys.assistantContext(scope, caseId, analysisId),
    queryFn: ({ signal }) =>
      api(`/assistant/cases/${caseId}/context${qs}`, {
        signal,
        schema: AssistantContextResponseSchema,
      }),
    enabled: Boolean(user && caseId),
    retry: false,
  });
}

export function useAssistantHistoryQuery(caseId) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.assistantHistory(scope, caseId),
    queryFn: ({ signal }) =>
      api(`/assistant/cases/${caseId}/history`, {
        signal,
        schema: AssistantHistoryResponseSchema,
      }),
    enabled: Boolean(user && caseId),
    retry: false,
  });
}

export function useAssistantChatMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: ({ message, analysisId = null }) =>
      api(`/assistant/cases/${caseId}/chat`, {
        method: 'POST',
        body: { message, ...(analysisId ? { analysisId } : {}) },
        schema: AssistantChatResponseSchema,
      }),
    onSuccess: data => {
      qc.setQueryData(queryKeys.assistantHistory(scope, caseId), prev => ({
        caseId,
        messages: [...(prev?.messages || []), data.userMessage, data.assistantMessage],
      }));
      qc.invalidateQueries({ queryKey: queryKeys.assistantContext(scope, caseId, data.contextSummary?.analysisId || null) });
    },
  });
}

export function useClearAssistantHistoryMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: () =>
      api(`/assistant/cases/${caseId}/history`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.setQueryData(queryKeys.assistantHistory(scope, caseId), { caseId, messages: [] });
    },
  });
}

export { AuthMeSchema };

export function useLaunchMed03AnalysisMutation(profileId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: () => api(`/profiles/${profileId}/analyze`, { method: 'POST', body: {}, schema: AnalysisRunSchema }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', scope, profileId, 'analyses'] }),
  });
}
