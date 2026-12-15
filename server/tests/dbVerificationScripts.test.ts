import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { checkTeacherRecord } from '../scripts/db-check-teacher.js';
import { computeDbFingerprint } from '../scripts/db-fingerprint.js';
import { runPrivilegeCheck } from '../scripts/db-privilege-check.js';

describe('Read-only DB verification scripts', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(DEFAULT_FIELD_MAP.databaseName);
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);

    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertOne({
      user_id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
      role: 'teacher',
      email: 'meera@college.edu',
      passwordHash: '$2b$10$hash',
    });
    await db.collection(DEFAULT_FIELD_MAP.collections.mentees).insertOne({
      mentee_id: 'MNT-1',
      mentor_id: 'T001',
      usn: '1RV23CS001',
    });
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  it('db:check-teacher returns FOUND/NOT FOUND and projected field NAMES only (no values)', async () => {
    const found = await checkTeacherRecord(db, 'T001', /^[A-Za-z0-9_-]{1,64}$/);
    expect(found).toEqual({
      status: 'FOUND',
      presentFields: ['department', 'name', 'user_id'],
    });

    const missing = await checkTeacherRecord(db, 'T999', /^[A-Za-z0-9_-]{1,64}$/);
    expect(missing).toEqual({
      status: 'NOT FOUND',
      presentFields: [],
    });
  });

  it('db:privilege-check passes when deleteOne is refused and warns if updateOne is allowed', async () => {
    const strictDb = {
      collection: () => ({
        updateOne: async () => {
          const err = new Error('not authorized') as Error & { code: number };
          err.code = 13;
          throw err;
        },
        deleteOne: async () => {
          const err = new Error('not authorized') as Error & { code: number };
          err.code = 13;
          throw err;
        },
      }),
    } as unknown as Db;

    const strictRes = await runPrivilegeCheck(strictDb);
    expect(strictRes).toEqual({
      passed: true,
      updateRefused: true,
      deleteRefused: true,
      warning: undefined,
    });

    const broadWriteDb = {
      collection: () => ({
        updateOne: async () => ({ acknowledged: true }),
        deleteOne: async () => {
          const err = new Error('not authorized') as Error & { code: number };
          err.code = 13;
          throw err;
        },
      }),
    } as unknown as Db;

    const warnRes = await runPrivilegeCheck(broadWriteDb);
    expect(warnRes.passed).toBe(true);
    expect(warnRes.warning).toContain('WARNING');

    const unsafeDeleteDb = {
      collection: () => ({
        updateOne: async () => ({ acknowledged: true }),
        deleteOne: async () => ({ acknowledged: true }),
      }),
    } as unknown as Db;

    const failRes = await runPrivilegeCheck(unsafeDeleteDb);
    expect(failRes.passed).toBe(false);
  });

  it('db:fingerprint computes teacher count/hash, mentor collections count, and total mentees count', async () => {
    const fp1 = await computeDbFingerprint(db);
    const fp2 = await computeDbFingerprint(db);
    expect(fp1.usersCount).toBe(1);
    expect(fp1.mentorCollectionsCount).toBe(1);
    expect(fp1.totalMenteesCount).toBe(1);
    expect(fp1.usersSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fp1.usersSha256).toBe(fp2.usersSha256);
  });
});
