import { createContext, useContext } from 'react';
import type { Mentor } from '../api/mentors';

export interface MentorContextValue {
  confirmedMentor: Mentor | null;
  setConfirmedMentor: (mentor: Mentor | null) => void;
}

export const MentorContext = createContext<MentorContextValue | undefined>(undefined);

export function useMentor() {
  const ctx = useContext(MentorContext);
  if (!ctx) {
    throw new Error('useMentor must be used within a MentorProvider');
  }
  return ctx;
}
