import { VALIDATION_CONFIG } from '../config/appConfig';
import { extractLeetCodeUsername } from '../config/schemas';
import { MOCK_LEETCODE } from '../mocks/mockData';
import { ApiError, httpRequest } from './httpClient';

export { extractLeetCodeUsername };

export interface LeetCodeProfileResult {
  username: string;
  total: number;
  easy: number;
  medium: number;
  hard: number;
  ranking?: number | null;
  realName?: string | null;
  lastSynced: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Verifies a public LeetCode profile.
 * Validates username against allowlist before encoding into API URL.
 * Uses src/mocks only when VITE_USE_MOCK === "true".
 */
export async function verifyLeetCode(username: string): Promise<LeetCodeProfileResult> {
  const clean = extractLeetCodeUsername(username);
  if (!clean || !VALIDATION_CONFIG.LEETCODE_USERNAME_REGEX.test(clean)) {
    throw new ApiError('NOT_FOUND', 404);
  }

  if (import.meta.env.VITE_USE_MOCK === 'true') {
    await delay(1500);
    if (clean.toLowerCase() === MOCK_LEETCODE.NOT_FOUND_USERNAME) {
      throw new ApiError('NOT_FOUND', 404);
    }

    return {
      username: clean,
      ...MOCK_LEETCODE.SAMPLE_STATS,
      lastSynced: new Date().toISOString(),
    };
  }

  return httpRequest<LeetCodeProfileResult>(`/api/leetcode/${encodeURIComponent(clean)}`);
}
