import { useCallback, useState, type ReactNode } from 'react';
import type { RegisterMenteeResponse } from '../api/mentees';
import {
  RegistrationContext,
  type AcademicStepData,
  type LeetCodeStepData,
  type PersonalStepData,
  type RegistrationFormState,
} from './useRegistration';

const INITIAL_STATE: RegistrationFormState = {
  currentStep: 0,
  personal: {
    photoFile: null,
    photoUrl: '',
    photoName: '',
    fullName: '',
    usn: '',
    email: '',
    mobile: '',
    address: '',
  },
  academic: {
    department: '',
    year: null,
    semester: null,
    backlogs: '',
  },
  leetcode: {
    profileInput: '',
    username: '',
    total: null,
    easy: null,
    medium: null,
    hard: null,
    lastSynced: '',
    verified: false,
  },
  submissionResult: null,
  serverFieldErrors: {},
};

function revokeIfBlobUrl(url: string) {
  if (url && url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function RegistrationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RegistrationFormState>(INITIAL_STATE);

  const setCurrentStep = useCallback((step: number) => {
    setState((prev) => ({ ...prev, currentStep: step }));
  }, []);

  const updatePersonal = useCallback((data: PersonalStepData) => {
    setState((prev) => {
      if (prev.personal.photoUrl && prev.personal.photoUrl !== data.photoUrl) {
        revokeIfBlobUrl(prev.personal.photoUrl);
      }
      return { ...prev, personal: data };
    });
  }, []);

  const updateAcademic = useCallback((data: AcademicStepData) => {
    setState((prev) => ({ ...prev, academic: data }));
  }, []);

  const updateLeetcode = useCallback((data: LeetCodeStepData) => {
    setState((prev) => ({ ...prev, leetcode: data }));
  }, []);

  const setSubmissionResult = useCallback((result: RegisterMenteeResponse | null) => {
    setState((prev) => ({ ...prev, submissionResult: result }));
  }, []);

  const setServerFieldErrors = useCallback((fields: Record<string, string>) => {
    setState((prev) => ({ ...prev, serverFieldErrors: fields }));
  }, []);

  const clearServerFieldError = useCallback((field: string) => {
    setState((prev) => {
      if (!(field in prev.serverFieldErrors)) return prev;
      const next = { ...prev.serverFieldErrors };
      delete next[field];
      return { ...prev, serverFieldErrors: next };
    });
  }, []);

  const clearFormData = useCallback(() => {
    setState((prev) => {
      revokeIfBlobUrl(prev.personal.photoUrl);
      return {
        ...INITIAL_STATE,
        submissionResult: prev.submissionResult,
      };
    });
  }, []);

  const resetRegistration = useCallback(() => {
    setState((prev) => {
      revokeIfBlobUrl(prev.personal.photoUrl);
      return INITIAL_STATE;
    });
  }, []);

  return (
    <RegistrationContext.Provider
      value={{
        state,
        setCurrentStep,
        updatePersonal,
        updateAcademic,
        updateLeetcode,
        setSubmissionResult,
        setServerFieldErrors,
        clearServerFieldError,
        clearFormData,
        resetRegistration,
      }}
    >
      {children}
    </RegistrationContext.Provider>
  );
}
