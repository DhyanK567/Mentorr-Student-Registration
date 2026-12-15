import { isValidMentorId } from '../config/appConfig';
import { MOCK_MENTORS } from '../mocks/mockData';
import { ApiError, httpRequest } from './httpClient';

export interface Mentor {
  id: string;
  name: string;
  department: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetches and verifies a mentor by ID from a QR enrollment link.
 * Validates ID format first; uses src/mocks only when VITE_USE_MOCK === "true".
 */
export async function getMentor(id: string): Promise<Mentor> {
  const normalized = id.trim();
  if (!isValidMentorId(normalized)) {
    throw new ApiError('NOT_FOUND', 404);
  }

  if (import.meta.env.VITE_USE_MOCK === 'true') {
    await delay(1200);
    const found = MOCK_MENTORS[normalized];
    if (found) {
      return { ...found };
    }
    throw new ApiError('NOT_FOUND', 404);
  }

  return httpRequest<Mentor>(`/api/mentors/${encodeURIComponent(normalized)}`);
}
