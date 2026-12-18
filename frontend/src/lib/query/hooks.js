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
} from '../../contracts/api';
import { queryKeys } from './keys';
import { useAuth } from '../../features/auth/useAuth';
import { z } from 'zod';

const ModulesListSchema = z.array(ModuleDescriptorSchema);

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

export function useCasesQuery({ page = 1, limit = 8, status = 'ACTIVE' } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  const params = { page, limit, status };
  return useQuery({
    queryKey: queryKeys.cases(scope, params),
    queryFn: ({ signal }) =>
      api(`/cases?page=${page}&limit=${limit}&status=${encodeURIComponent(status)}`, {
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

export function useAnalysisStatusQuery(analysisId, { poll = true } = {}) {
  const { user } = useAuth();
  const scope = useUserScope();
  return useQuery({
    queryKey: queryKeys.analysisStatus(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/status`, { signal, schema: AnalysisRunSchema }),
    enabled: Boolean(user && analysisId),
    refetchInterval: query => {
      if (!poll) return false;
      const status = query.state.data?.status;
      return status === 'QUEUED' || status === 'RUNNING' ? 2500 : false;
    },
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

export function useUploadProfileMutation(caseId) {
  const qc = useQueryClient();
  const scope = useUserScope();
  return useMutation({
    mutationFn: ({ file, genomeBuild, selectedSample }) => {
      const form = new FormData();
      form.append('file', file);
      form.append('options', JSON.stringify({ genomeBuild, ...(selectedSample ? { selectedSample } : {}) }));
      return api(`/cases/${caseId}/profiles`, {
        method: 'POST',
        body: form,
        schema: ProfileUploadResponseSchema,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.caseProfiles(scope, caseId) });
      qc.invalidateQueries({ queryKey: queryKeys.caseDetail(scope, caseId) });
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

export { AuthMeSchema };
