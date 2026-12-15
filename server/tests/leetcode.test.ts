import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { ServerEnv } from '../src/config/env.js';
import { createLeetCodeRouter } from '../src/routes/leetcode.js';
import { LEETCODE_GRAPHQL_URL, LeetCodeService } from '../src/services/leetcodeService.js';

const testEnv: ServerEnv = {
  port: 4000,
  mongodbUrl: 'mongodb://user:pass@localhost:27017/mentor',
  database: 'mentor',
  mongodbDnsServers: [],
  corsOrigins: ['http://localhost:5173'],
  trustProxy: false,
  mentorIdPattern: /^[A-Za-z0-9_-]{1,64}$/,
  leetcodeCacheTtlMinutes: 360,
  storageDriver: 'local',
  enableCron: false,
};

function makeApp(service: LeetCodeService) {
  return createApp({
    env: testEnv,
    mountRoutes: ({ app, leetcodeLimiter }) => {
      app.use('/api/leetcode', leetcodeLimiter, createLeetCodeRouter(service));
    },
  });
}

function makeProfileResponse(opts: {
  username: string;
  easy: number;
  medium: number;
  hard: number;
  all?: number;
  ranking?: number | null;
  realName?: string | null;
  omitProfile?: boolean;
}) {
  const allCount = opts.all ?? opts.easy + opts.medium + opts.hard;
  return new Response(
    JSON.stringify({
      data: {
        matchedUser: {
          username: opts.username,
          ...(opts.omitProfile
            ? { profile: null }
            : { profile: { realName: opts.realName ?? null, ranking: opts.ranking ?? null } }),
          submitStatsGlobal: {
            acSubmissionNum: [
              { difficulty: 'All', count: allCount },
              { difficulty: 'Easy', count: opts.easy },
              { difficulty: 'Medium', count: opts.medium },
              { difficulty: 'Hard', count: opts.hard },
            ],
          },
        },
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('LeetCodeService and GET /api/leetcode/:username', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('calls fixed LeetCode GraphQL host, returns canonical username/stats/ranking, and caches case-insensitively', async () => {
    const fetchMock = vi.fn(async () =>
      makeProfileResponse({
        username: 'ananya_rao',
        easy: 25,
        medium: 14,
        hard: 3,
        ranking: 12345,
        realName: 'Ananya Rao',
      }),
    );

    const service = new LeetCodeService({ ttlMinutes: 360, fetchImpl: fetchMock as typeof fetch });
    const app = makeApp(service);

    const first = await request(app).get('/api/leetcode/ANANYA_RAO');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      username: 'ananya_rao',
      total: 42,
      easy: 25,
      medium: 14,
      hard: 3,
      ranking: 12345,
      realName: 'Ananya Rao',
    });
    expect(typeof first.body.lastSynced).toBe('string');

    // Second call hits in-memory cache
    const second = await request(app).get('/api/leetcode/ananya_rao');
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(LEETCODE_GRAPHQL_URL);
  });

  it('returns 404 NOT_FOUND when matchedUser is null or username is invalid', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: { matchedUser: null } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const service = new LeetCodeService({ fetchImpl: fetchMock as typeof fetch });
    const app = makeApp(service);

    const missing = await request(app).get('/api/leetcode/notfound_user');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const invalid = await request(app).get('/api/leetcode/bad..user');
    expect(invalid.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects returned username mismatch, missing difficulty counts, inconsistent total, and GraphQL errors', async () => {
    const mismatchService = new LeetCodeService({
      fetchImpl: vi.fn(async () =>
        makeProfileResponse({ username: 'different_user', easy: 1, medium: 2, hard: 3 }),
      ) as typeof fetch,
    });
    await expect(mismatchService.getProfile('requested_user')).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_ERROR',
    });

    const missingDiffService = new LeetCodeService({
      fetchImpl: vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: {
              matchedUser: {
                username: 'partial_user',
                submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'All', count: 10 }] },
              },
            },
          }),
          { status: 200 },
        ),
      ) as typeof fetch,
    });
    await expect(missingDiffService.getProfile('partial_user')).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_ERROR',
    });

    const badTotalService = new LeetCodeService({
      fetchImpl: vi.fn(async () =>
        makeProfileResponse({ username: 'bad_total', easy: 1, medium: 2, hard: 3, all: 99 }),
      ) as typeof fetch,
    });
    await expect(badTotalService.getProfile('bad_total')).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_ERROR',
    });

    const gqlErrorService = new LeetCodeService({
      fetchImpl: vi.fn(async () =>
        new Response(JSON.stringify({ errors: [{ message: 'Internal GraphQL failure' }] }), {
          status: 200,
        }),
      ) as typeof fetch,
    });
    await expect(gqlErrorService.getProfile('gql_err_user')).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_ERROR',
    });
  });

  it('handles null profile/ranking cleanly without failing', async () => {
    const service = new LeetCodeService({
      fetchImpl: vi.fn(async () =>
        makeProfileResponse({
          username: 'no_profile_meta',
          easy: 5,
          medium: 3,
          hard: 2,
          omitProfile: true,
        }),
      ) as typeof fetch,
    });

    const stats = await service.getProfile('no_profile_meta');
    expect(stats.total).toBe(10);
    expect(stats.ranking).toBeNull();
    expect(stats.realName).toBeNull();
  });

  it('returns 503 SERVER_ERROR on HTTP 429/500 and network timeout', async () => {
    const rateLimitedService = new LeetCodeService({
      fetchImpl: vi.fn(async () => new Response('Rate limited', { status: 429 })) as typeof fetch,
    });
    const app = makeApp(rateLimitedService);
    const res = await request(app).get('/api/leetcode/some_user');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVER_ERROR');

    const timeoutService = new LeetCodeService({
      fetchImpl: vi.fn(async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      }) as typeof fetch,
    });
    await expect(timeoutService.getProfile('slow_user')).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_ERROR',
    });
  });

  it('isolates cache between different usernames and respects cache TTL expiry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'));

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { variables?: { username?: string } };
      const u = body.variables?.username ?? '';
      if (u === 'user_one') {
        return makeProfileResponse({ username: 'user_one', easy: 10, medium: 5, hard: 1 });
      }
      return makeProfileResponse({ username: 'user_two', easy: 20, medium: 10, hard: 2 });
    });

    const service = new LeetCodeService({ ttlMinutes: 10, fetchImpl: fetchMock as typeof fetch });
    const u1 = await service.getProfile('user_one');
    const u2 = await service.getProfile('user_two');
    expect(u1.username).toBe('user_one');
    expect(u1.total).toBe(16);
    expect(u2.username).toBe('user_two');
    expect(u2.total).toBe(32);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Advance past 10-minute TTL -> triggers fresh fetch for user_one
    vi.advanceTimersByTime(11 * 60 * 1000);
    await service.getProfile('user_one');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('deduplicates concurrent requests for the same username', async () => {
    let resolveFetch!: (val: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const service = new LeetCodeService({ fetchImpl: fetchMock as typeof fetch });
    const p1 = service.getProfile('concurrent_user');
    const p2 = service.getProfile('concurrent_user');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch(makeProfileResponse({ username: 'concurrent_user', easy: 6, medium: 3, hard: 1 }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.total).toBe(10);
    expect(r2.total).toBe(10);
  });
});
