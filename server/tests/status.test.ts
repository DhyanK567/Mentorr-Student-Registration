import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Db } from 'mongodb';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { runStatusChecks, type StatusDeps } from '../scripts/status.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mentorr-status-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const SECRET_USER = 'secretUser42';
const SECRET_PASS = 'ultraSecretPass99';
const SECRET_HOST = 'cluster0.secret99.mongodb.net';
const SECRET_URL = `mongodb+srv://${SECRET_USER}:${SECRET_PASS}@${SECRET_HOST}/mentor`;
const SECRET_TEACHER_NAME = 'Dr. Secret Teacher';
const SECRET_USN = '1RV22CS999';

function createMockDb(opts: {
  hasUsersCol?: boolean;
  hasMentorCol?: boolean;
  mentorColCount?: number;
  verifiedTeacher?: boolean;
  failListCollections?: boolean;
  failFind?: boolean;
}): Db {
  const {
    hasUsersCol = true,
    hasMentorCol = true,
    mentorColCount = 0,
    verifiedTeacher = true,
    failListCollections = false,
    failFind = false,
  } = opts;

  return {
    listCollections: () => ({
      toArray: async () => {
        if (failListCollections) {
          throw new Error('not authorized on mentor to execute command listCollections');
        }
        const cols: Array<{ name: string }> = [];
        if (hasUsersCol) cols.push({ name: 'users' });
        if (hasMentorCol) cols.push({ name: 'mentees' });
        return cols;
      },
    }),
    collection: (name: string) => ({
      collectionName: name,
      find: () => ({
        limit: () => ({
          toArray: async () => {
            if (failFind) {
              throw new Error('not authorized on mentor to execute command find');
            }
            return [{ [DEFAULT_FIELD_MAP.users.idField]: '1', full_name: SECRET_USN }];
          },
        }),
      }),
      findOne: async () => {
        if (name === 'users' && verifiedTeacher) {
          return {
            user_id: '1',
            name: SECRET_TEACHER_NAME,
            department: 'Computer Science & Engineering',
          };
        }
        return null;
      },
      countDocuments: async () => mentorColCount,
    }),
  } as unknown as Db;
}

function makePassingDeps(dir: string, dbOpts: Parameters<typeof createMockDb>[0] = {}): StatusDeps {
  const envPath = path.join(dir, '.env');
  const reportPath = path.join(dir, 'status-report.txt');
  fs.writeFileSync(envPath, `MONGODB_URL=${SECRET_URL}\nDATABASE=mentor\n`, 'utf8');

  const mockDb = createMockDb(dbOpts);

  return {
    envPath,
    reportPath,
    fieldMap: { ...DEFAULT_FIELD_MAP, confirmed: false },
    resolveSrv: async () => [{ name: 'shard-00-00.secret.mongodb.net', port: 27017 }],
    checkTcp: async () => true,
    fetchPublicIp: async () => '203.0.113.10',
    connectDb: async () => ({
      db: mockDb,
      ping: async () => undefined,
      close: async () => undefined,
    }),
    runTests: () => ({ ok: true, summary: '14 passed (59 tests)' }),
  };
}

function assertNoSecrets(text: string): void {
  expect(text).not.toContain(SECRET_USER);
  expect(text).not.toContain(SECRET_PASS);
  expect(text).not.toContain(SECRET_HOST);
  expect(text).not.toContain('mongodb+srv://');
  expect(text).not.toContain(SECRET_TEACHER_NAME);
  expect(text).not.toContain(SECRET_USN);
}

describe('status command (mocked, no network)', () => {
  it('returns VERDICT: WORKING when all read-path checks pass and writes status-report.txt without secrets', async () => {
    const dir = makeTempDir();
    const deps = makePassingDeps(dir, { hasUsersCol: true, hasMentorCol: false });
    const report = await runStatusChecks({ mentorId: '1', withTests: true }, deps);

    expect(report.verdict).toBe('WORKING');
    expect(report.steps).toHaveLength(12);
    expect(report.steps.every((s) => s.status === 'PASS')).toBe(true);
    expect(report.steps[9].detail).toContain('verified: yes');
    expect(report.steps[9].detail).toContain('missing');
    expect(report.steps[10].detail).toContain('locked (false)');
    expect(report.tableText).toContain('VERDICT: WORKING');
    assertNoSecrets(report.tableText);

    const saved = fs.readFileSync(path.join(dir, 'status-report.txt'), 'utf8');
    expect(saved).toContain('VERDICT: WORKING');
    assertNoSecrets(saved);
  });

  it('marks step 12 SKIPPED when --with-tests is not passed and step 6 NOT VERIFIED if ipify fails', async () => {
    const dir = makeTempDir();
    const deps = makePassingDeps(dir, { hasMentorCol: true, mentorColCount: 5 });
    deps.fetchPublicIp = async () => {
      throw new Error('offline');
    };

    const report = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
    expect(report.verdict).toBe('WORKING');
    expect(report.steps[5].status).toBe('NOT VERIFIED');
    expect(report.steps[9].detail).toContain('5 documents');
    expect(report.steps[11].status).toBe('SKIPPED');
    assertNoSecrets(report.tableText);
  });

  it('reports FAIL and first failing step for each failure point without leaking secrets', async () => {
    // Step 1 fail: missing .env
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      fs.unlinkSync(path.join(dir, '.env'));
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('server/.env found and parsed');
      expect(r.steps[0].status).toBe('FAIL');
      expect(r.steps[1].status).toBe('SKIPPED');
    }

    // Step 2 fail: missing DATABASE
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      fs.writeFileSync(path.join(dir, '.env'), `MONGODB_URL=${SECRET_URL}\n`, 'utf8');
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('MONGODB_URL & DATABASE present');
      assertNoSecrets(r.tableText);
    }

    // Step 3 fail: wrong DATABASE
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      fs.writeFileSync(path.join(dir, '.env'), `MONGODB_URL=${SECRET_URL}\nDATABASE=wrongdb\n`, 'utf8');
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('URL shape & DATABASE valid');
      assertNoSecrets(r.tableText);
    }

    // Step 4 fail: DNS fails
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      deps.resolveSrv = async () => {
        throw new Error('ESERVFAIL');
      };
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('DNS (SRV) resolution');
      expect(r.steps[4].status).toBe('SKIPPED');
    }

    // Step 5 fail: TCP 0 of 1
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      deps.checkTcp = async () => false;
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('TCP reachability on 27017');
      expect(r.steps[4].detail).toBe('reachable 0 of 1');
      expect(r.steps[6].status).toBe('SKIPPED');
    }

    // Step 7 fail: Driver connect fails
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      deps.connectDb = async () => {
        throw new Error('bad auth : Authentication failed.');
      };
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('Driver connect and ping');
      assertNoSecrets(r.tableText);
    }

    // Step 8 fail: Teacher collection missing
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir, { hasUsersCol: false });
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('Database & teacher collection exist');
    }

    // Step 9 fail: Read permission denied
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir, { failFind: true });
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('Read permission on teacher collection');
    }

    // Step 10 fail: Mentor not verified
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir, { verifiedTeacher: false });
      const r = await runStatusChecks({ mentorId: '1', withTests: false }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('Mentor 1 verified & collection state');
      expect(r.steps[9].detail).toContain('verified: no');
    }

    // Step 12 fail: Automated tests fail
    {
      const dir = makeTempDir();
      const deps = makePassingDeps(dir);
      deps.runTests = () => ({ ok: false, summary: '1 test failed' });
      const r = await runStatusChecks({ mentorId: '1', withTests: true }, deps);
      expect(r.verdict).toBe('NOT WORKING');
      expect(r.firstFailingStep).toBe('Automated tests');
    }
  });
});
