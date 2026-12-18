import { createContext, useContext } from 'react';

export const ViewModeContext = createContext({
  viewMode: 'clinician',
  isPatientMode: false,
  canSwitchMode: false,
  userRole: null,
  setViewMode: () => {},
  toggleViewMode: () => {},
});

export function resolveEffectiveViewMode(user, fallbackMode = 'clinician') {
  if (user?.role === 'patient') {
    return { viewMode: 'patient', isPatientMode: true, canSwitchMode: false, userRole: 'patient' };
  }
  if (user?.role === 'doctor') {
    return { viewMode: 'clinician', isPatientMode: false, canSwitchMode: false, userRole: 'doctor' };
  }
  const mode = fallbackMode === 'patient' ? 'patient' : 'clinician';
  return { viewMode: mode, isPatientMode: mode === 'patient', canSwitchMode: true, userRole: null };
}

export function useViewMode() {
  return useContext(ViewModeContext);
}
