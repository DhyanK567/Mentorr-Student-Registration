import { useState, type ReactNode } from 'react';
import type { Mentor } from '../api/mentors';
import { MentorContext } from './useMentor';

export function MentorProvider({ children }: { children: ReactNode }) {
  const [confirmedMentor, setConfirmedMentor] = useState<Mentor | null>(null);

  return (
    <MentorContext.Provider value={{ confirmedMentor, setConfirmedMentor }}>
      {children}
    </MentorContext.Provider>
  );
}
