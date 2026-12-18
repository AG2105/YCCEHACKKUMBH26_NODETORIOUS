import { useCallback, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { resolveEffectiveViewMode, ViewModeContext } from './useViewMode';

const STORAGE_KEY = 'helix.viewMode';

function readInitialMode() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    return saved === 'patient' ? 'patient' : 'clinician';
  } catch {
    return 'clinician';
  }
}

export function ViewModeProvider({ children }) {
  const { user } = useAuth();
  const [fallbackMode, setFallbackMode] = useState(readInitialMode);

  const resolved = resolveEffectiveViewMode(user, fallbackMode);

  const setViewMode = useCallback(
    next => {
      if (!resolved.canSwitchMode) return;
      const normalized = next === 'patient' ? 'patient' : 'clinician';
      setFallbackMode(normalized);
      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, normalized);
      } catch {
        // Ignore storage failures
      }
    },
    [resolved.canSwitchMode],
  );

  const toggleViewMode = useCallback(() => {
    if (!resolved.canSwitchMode) return;
    setViewMode(resolved.viewMode === 'patient' ? 'clinician' : 'patient');
  }, [resolved.canSwitchMode, resolved.viewMode, setViewMode]);

  return (
    <ViewModeContext.Provider
      value={{
        viewMode: resolved.viewMode,
        isPatientMode: resolved.isPatientMode,
        canSwitchMode: resolved.canSwitchMode,
        userRole: resolved.userRole,
        setViewMode,
        toggleViewMode,
      }}
    >
      {children}
    </ViewModeContext.Provider>
  );
}
