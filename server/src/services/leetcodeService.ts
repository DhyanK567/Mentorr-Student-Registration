import { AppError } from '../utils/errors.js';

export const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';
export const LEETCODE_USERNAME_REGEX = /^[A-Za-z0-9_.-]{1,40}$/;
const LEETCODE_TIMEOUT_MS = 8000;
const MAX_CACHE_ENTRIES = 1000;

export interface LeetCodeStats {
  username: string;
  total: number;
  easy: number;
  medium: number;
  hard: number;
  ranking?: number | null;
  realName?: string | null;
  lastSynced: string;
}

interface CacheEntry {
  value: LeetCodeStats;
  expiresAt: number;
}

interface LeetCodeGraphQLResponse {
  data?: {
    matchedUser?: {
      username?: string;
      profile?: {
        realName?: string | null;
        ranking?: number | null;
      } | null;
      submitStatsGlobal?: {
        acSubmissionNum?: Array<{
          difficulty?: string;
          count?: number;
        }>;
      } | null;
    } | null;
  };
  errors?: Array<{ message?: string }>;
}

const LEETCODE_QUERY = `
  query userProfileStats($username: String!) {
    matchedUser(username: $username) {
      username
      profile {
        realName
        ranking
      }
      submitStatsGlobal {
        acSubmissionNum {
          difficulty
          count
        }
      }
    }
  }
`;

export type FetchLike = typeof fetch;

function isNonNegativeInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 0;
}

export class LeetCodeService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<LeetCodeStats>>();
  private readonly ttlMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options?: { ttlMinutes?: number; fetchImpl?: FetchLike }) {
    this.ttlMs = (options?.ttlMinutes ?? 360) * 60 * 1000;
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async getProfile(rawUsername: unknown): Promise<LeetCodeStats> {
    if (typeof rawUsername !== 'string') {
      throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
    }

    const username = rawUsername.trim();
    if (!LEETCODE_USERNAME_REGEX.test(username) || username.includes('..')) {
      throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
    }

    const cacheKey = username.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    if (cached) {
      this.cache.delete(cacheKey);
    }

    const existingPromise = this.inFlight.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.fetchFromLeetCode(username)
      .then((result) => {
        this.setCache(cacheKey, result);
        return result;
      })
      .finally(() => {
        this.inFlight.delete(cacheKey);
      });

    this.inFlight.set(cacheKey, promise);
    return promise;
  }

  private setCache(key: string, value: LeetCodeStats): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  private async fetchFromLeetCode(username: string): Promise<LeetCodeStats> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LEETCODE_TIMEOUT_MS);

    try {
      const response = await this.fetchImpl(LEETCODE_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: LEETCODE_QUERY,
          variables: { username },
        }),
        redirect: 'error',
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AppError(
          'SERVER_ERROR',
          503,
          'Could not verify LeetCode profile right now. Please try again in a moment.',
        );
      }

      const json = (await response.json()) as LeetCodeGraphQLResponse;

      if (Array.isArray(json?.errors) && json.errors.length > 0) {
        const msg = json.errors.map((e) => e?.message ?? '').join(' ');
        if (/not exist|not found/i.test(msg)) {
          throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
        }
        throw new AppError(
          'SERVER_ERROR',
          503,
          'Could not verify LeetCode profile right now. Please try again in a moment.',
        );
      }

      const matched = json?.data?.matchedUser;
      const acList = matched?.submitStatsGlobal?.acSubmissionNum;

      if (!matched || !Array.isArray(acList)) {
        throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
      }

      const canonicalUsername = typeof matched.username === 'string' ? matched.username.trim() : '';
      if (!canonicalUsername || canonicalUsername.toLowerCase() !== username.toLowerCase()) {
        throw new AppError(
          'SERVER_ERROR',
          503,
          'LeetCode returned an unexpected profile response. Please try again.',
        );
      }

      const counts = new Map<string, number>();
      for (const item of acList) {
        if (typeof item.difficulty === 'string' && isNonNegativeInt(item.count)) {
          counts.set(item.difficulty, item.count);
        }
      }

      const easy = counts.get('Easy');
      const medium = counts.get('Medium');
      const hard = counts.get('Hard');

      if (easy === undefined || medium === undefined || hard === undefined) {
        throw new AppError(
          'SERVER_ERROR',
          503,
          'LeetCode returned incomplete difficulty statistics. Please try again.',
        );
      }

      const computedTotal = easy + medium + hard;
      const reportedAll = counts.get('All');
      if (reportedAll !== undefined && reportedAll !== computedTotal) {
        throw new AppError(
          'SERVER_ERROR',
          503,
          'LeetCode returned inconsistent solved counts. Please try again.',
        );
      }

      const rawRanking = matched.profile?.ranking;
      const ranking =
        typeof rawRanking === 'number' && Number.isInteger(rawRanking) && rawRanking > 0
          ? rawRanking
          : null;
      const rawRealName = matched.profile?.realName;
      const realName =
        typeof rawRealName === 'string' && rawRealName.trim().length > 0
          ? rawRealName.trim()
          : null;

      return {
        username: canonicalUsername,
        total: computedTotal,
        easy,
        medium,
        hard,
        ranking,
        realName,
        lastSynced: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(
        'SERVER_ERROR',
        503,
        'Could not verify LeetCode profile right now. Please try again in a moment.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
