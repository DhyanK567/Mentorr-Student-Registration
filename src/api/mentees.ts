import { extractLeetCodeUsername } from '../config/schemas';
import type {
  AcademicStepData,
  LeetCodeStepData,
  PersonalStepData,
} from '../context/useRegistration';
import { MOCK_SUBMISSION_TRIGGERS } from '../mocks/mockData';
import { ApiError, httpRequest } from './httpClient';

export interface RegisterMenteePayload {
  mentorId: string;
  personal: PersonalStepData;
  academic: AcademicStepData;
  leetcode: LeetCodeStepData;
  consent: true;
  consentAt: string;
}

export interface RegisterMenteeResponse {
  menteeId: string;
  reference: string;
  createdAt: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Submits mentee registration as multipart/form-data (photo File + text fields + consent).
 * Does NOT send LeetCode stats to the server; the server fetches them authoritatively.
 * Uses src/mocks only when VITE_USE_MOCK === "true".
 */
export async function registerMentee(
  payload: RegisterMenteePayload,
): Promise<RegisterMenteeResponse> {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    await delay(1500);

    if (payload.personal.usn.trim().toUpperCase() === MOCK_SUBMISSION_TRIGGERS.DUPLICATE_USN) {
      throw new ApiError('DUPLICATE_USN', 409);
    }

    if (
      payload.personal.fullName.trim().toLowerCase() ===
      MOCK_SUBMISSION_TRIGGERS.SERVER_ERROR_NAME
    ) {
      throw new ApiError('SERVER_ERROR', 500);
    }

    const randomNum = Math.floor(100000 + Math.random() * 900000);
    return {
      menteeId: `MNT-${randomNum}`,
      reference: `CMP-2026-${randomNum}`,
      createdAt: new Date().toISOString(),
    };
  }

  const formData = new FormData();
  if (payload.personal.photoFile) {
    formData.append('photo', payload.personal.photoFile);
  }
  formData.append('mentorId', payload.mentorId);
  formData.append('fullName', payload.personal.fullName.trim());
  formData.append('usn', payload.personal.usn.trim().toUpperCase());
  formData.append('email', payload.personal.email.trim().toLowerCase());
  formData.append('phone', payload.personal.mobile.replace(/\s+/g, ''));
  formData.append('address', payload.personal.address.trim());
  formData.append('department', payload.academic.department);
  formData.append('currentYear', String(payload.academic.year ?? ''));
  formData.append('currentSemester', String(payload.academic.semester ?? ''));
  formData.append('backlogs', String(payload.academic.backlogs).trim());
  formData.append(
    'leetcodeUsername',
    extractLeetCodeUsername(payload.leetcode.username || payload.leetcode.profileInput),
  );
  formData.append('consent', 'true');
  formData.append('consentAt', payload.consentAt);

  return httpRequest<RegisterMenteeResponse>('/api/mentees/register', {
    method: 'POST',
    body: formData,
  });
}
