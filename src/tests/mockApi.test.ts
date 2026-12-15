import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMentor } from '../api/mentors';
import { verifyLeetCode } from '../api/leetcode';
import { registerMentee, type RegisterMenteePayload } from '../api/mentees';
import { ApiError } from '../api/httpClient';

const basePayload: RegisterMenteePayload = {
  mentorId: 'T001',
  personal: {
    photoFile: new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'avatar.png', {
      type: 'image/png',
    }),
    photoUrl: 'blob:test',
    photoName: 'avatar.png',
    fullName: 'Ananya Rao',
    usn: '1RV23CS042',
    email: 'ananya@college.edu',
    mobile: '9876543210',
    address: '24 Lake Road, Bengaluru',
  },
  academic: {
    department: 'Computer Science & Engineering',
    year: 3,
    semester: 5,
    backlogs: '0',
  },
  leetcode: {
    profileInput: 'ananya_rao',
    username: 'ananya_rao',
    total: 42,
    easy: 25,
    medium: 14,
    hard: 3,
    lastSynced: '2026-12-10T00:00:00.000Z',
    verified: true,
  },
  consent: true,
  consentAt: '2026-12-10T12:00:00.000Z',
};

describe('Mock API layer (VITE_USE_MOCK=true)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('getMentor returns Dr. Meera Sharma for T001 and rejects invalid/path-injection IDs', async () => {
    vi.useFakeTimers();

    const validPromise = getMentor('T001');
    await vi.advanceTimersByTimeAsync(1200);
    await expect(validPromise).resolves.toEqual({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });

    const xyzPromise = getMentor('XYZ');
    const xyzAssert = expect(xyzPromise).rejects.toThrow('NOT_FOUND');
    await vi.advanceTimersByTimeAsync(1200);
    await xyzAssert;

    await expect(getMentor('../admin')).rejects.toThrow('NOT_FOUND');
    await expect(getMentor('a/b?x=1')).rejects.toThrow('NOT_FOUND');
  });

  it('verifyLeetCode returns sample stats and rejects notfound / path injection', async () => {
    vi.useFakeTimers();

    const okPromise = verifyLeetCode('ananya_rao');
    await vi.advanceTimersByTimeAsync(1500);
    const result = await okPromise;
    expect(result.username).toBe('ananya_rao');
    expect(result.total).toBe(42);

    const failPromise = verifyLeetCode('notfound');
    const failAssert = expect(failPromise).rejects.toThrow('NOT_FOUND');
    await vi.advanceTimersByTimeAsync(1500);
    await failAssert;

    await expect(verifyLeetCode('../admin')).rejects.toThrow('NOT_FOUND');
    await expect(verifyLeetCode('a/b?x=1')).rejects.toThrow('NOT_FOUND');
  });

  it('registerMentee handles success, DUPLICATE_USN, and SERVER_ERROR', async () => {
    vi.useFakeTimers();

    const okPromise = registerMentee(basePayload);
    await vi.advanceTimersByTimeAsync(1500);
    const okRes = await okPromise;
    expect(okRes.menteeId).toMatch(/^MNT-\d{6}$/);
    expect(okRes.reference).toMatch(/^CMP-2026-\d{6}$/);

    const dupPromise = registerMentee({
      ...basePayload,
      personal: { ...basePayload.personal, usn: '1RV00XX000' },
    });
    const dupAssert = expect(dupPromise).rejects.toThrow('DUPLICATE_USN');
    await vi.advanceTimersByTimeAsync(1500);
    await dupAssert;

    const srvPromise = registerMentee({
      ...basePayload,
      personal: { ...basePayload.personal, fullName: 'servererror' },
    });
    const srvAssert = expect(srvPromise).rejects.toThrow('SERVER_ERROR');
    await vi.advanceTimersByTimeAsync(1500);
    await srvAssert;
  });
});

describe('Real HTTP API layer (VITE_USE_MOCK=false)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('maps HTTP status codes and parses structured server error fields', async () => {
    const statusToCode: Array<[number, string]> = [
      [404, 'NOT_FOUND'],
      [409, 'DUPLICATE_USN'],
      [400, 'VALIDATION_ERROR'],
      [422, 'VALIDATION_ERROR'],
      [429, 'RATE_LIMITED'],
      [500, 'SERVER_ERROR'],
    ];

    for (const [status, expectedCode] of statusToCode) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({}), { status }),
      );
      await expect(getMentor('T001')).rejects.toMatchObject({
        name: expectedCode,
        code: expectedCode,
      });
    }

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Internal SQL stack trace should never surface',
            fields: { usn: 'USN format rejected by server', photo: 'Photo corrupted' },
          },
        }),
        { status: 422 },
      ),
    );
    await expect(registerMentee(basePayload)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { usn: 'USN format rejected by server', photo: 'Photo corrupted' },
    });
  });

  it('registerMentee sends multipart/form-data with consent fields and without LeetCode stats', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (url, init) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          menteeId: 'MNT-111111',
          reference: 'CMP-2026-111111',
          createdAt: '2026-12-10T00:00:00.000Z',
        }),
        { status: 201 },
      );
    });

    await registerMentee(basePayload);
    expect(capturedUrl).toMatch(/\/api\/mentees\/register$/);
    expect(capturedInit?.method).toBe('POST');
    expect(capturedInit?.body).toBeInstanceOf(FormData);
    const fd = capturedInit?.body as FormData;
    expect(fd.get('photo')).toBeInstanceOf(File);
    expect(fd.get('mentorId')).toBe('T001');
    expect(fd.get('usn')).toBe('1RV23CS042');
    expect(fd.get('leetcodeUsername')).toBe('ananya_rao');
    expect(fd.get('consent')).toBe('true');
    expect(fd.get('consentAt')).toBe('2026-12-10T12:00:00.000Z');
    expect(fd.get('total')).toBeNull();
  });

  it('maps AbortError to TIMEOUT', async () => {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

    await expect(getMentor('T001')).rejects.toBeInstanceOf(ApiError);
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);
    await expect(getMentor('T001')).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});
