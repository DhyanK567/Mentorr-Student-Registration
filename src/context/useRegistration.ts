import { createContext, useContext } from 'react';
import type { RegisterMenteeResponse } from '../api/mentees';

export interface PersonalStepData {
  photoFile: File | null;
  photoUrl: string;
  photoName: string;
  fullName: string;
  usn: string;
  email: string;
  mobile: string;
  address: string;
}

export interface AcademicStepData {
  department: string;
  year: number | null;
  semester: number | null;
  backlogs: string;
}

export interface LeetCodeStepData {
  profileInput: string;
  username: string;
  total: number | null;
  easy: number | null;
  medium: number | null;
  hard: number | null;
  ranking?: number | null;
  realName?: string | null;
  lastSynced: string;
  verified: boolean;
}

export interface RegistrationFormState {
  currentStep: number;
  personal: PersonalStepData;
  academic: AcademicStepData;
  leetcode: LeetCodeStepData;
  submissionResult: RegisterMenteeResponse | null;
  serverFieldErrors: Record<string, string>;
}

export interface RegistrationContextValue {
  state: RegistrationFormState;
  setCurrentStep: (step: number) => void;
  updatePersonal: (data: PersonalStepData) => void;
  updateAcademic: (data: AcademicStepData) => void;
  updateLeetcode: (data: LeetCodeStepData) => void;
  setSubmissionResult: (result: RegisterMenteeResponse | null) => void;
  setServerFieldErrors: (fields: Record<string, string>) => void;
  clearServerFieldError: (field: string) => void;
  clearFormData: () => void;
  resetRegistration: () => void;
}

export const RegistrationContext = createContext<RegistrationContextValue | undefined>(undefined);

export function useRegistration() {
  const ctx = useContext(RegistrationContext);
  if (!ctx) {
    throw new Error('useRegistration must be used within a RegistrationProvider');
  }
  return ctx;
}
