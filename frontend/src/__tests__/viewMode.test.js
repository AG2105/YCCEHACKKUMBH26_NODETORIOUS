import { describe, it, expect } from 'vitest';
import { resolveEffectiveViewMode, ViewModeContext } from '../features/viewMode/useViewMode';

describe('ViewModeContext defaults and role locking', () => {
  it('defaults to clinician (Doctor / Research) mode', () => {
    expect(ViewModeContext._currentValue.viewMode).toBe('clinician');
    expect(ViewModeContext._currentValue.isPatientMode).toBe(false);
  });

  it('locks patient accounts to patient mode and doctor accounts to clinician mode', () => {
    const patient = resolveEffectiveViewMode({ role: 'patient' }, 'clinician');
    expect(patient).toEqual({ viewMode: 'patient', isPatientMode: true, canSwitchMode: false, userRole: 'patient' });

    const doctor = resolveEffectiveViewMode({ role: 'doctor' }, 'patient');
    expect(doctor).toEqual({ viewMode: 'clinician', isPatientMode: false, canSwitchMode: false, userRole: 'doctor' });
  });
});
