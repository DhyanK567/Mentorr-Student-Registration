import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import {
  runProvisionTeachers,
  validateAndNormalizeTeachers,
} from '../scripts/provision-teachers.js';

describe('Admin-only teacher provisioning (db:provision-teachers)', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;
  let tmpDir: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(DEFAULT_FIELD_MAP.databaseName);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mentorr-provision-'));
  });

  beforeEach(async () => {
    await db.collection(DEFAULT_FIELD_MAP.collections.users).drop().catch(() => {});
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);
    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertOne({
      user_id: '1',
      name: 'Test Teacher',
      department: 'Computer Science & Engineering',
      role: 'teacher',
    });
  });

  afterAll(async () => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await client.close();
    await mongod.stop();
  });

  it('validates permitted fields, forces role="teacher", and rejects secrets/extra/invalid fields', () => {
    const valid = validateAndNormalizeTeachers([
      {
        user_id: 'T001',
        name: 'Dr. Meera Sharma',
        department: 'Computer Science & Engineering',
        role: 'admin',
      },
      {
        user_id: 'T002',
        name: 'Prof. Arjun Rao',
        department: 'Data Science',
      },
    ]);
    expect(valid).toEqual([
      {
        user_id: 'T001',
        name: 'Dr. Meera Sharma',
        department: 'Computer Science & Engineering',
        role: 'teacher',
      },
      {
        user_id: 'T002',
        name: 'Prof. Arjun Rao',
        department: 'Data Science',
        role: 'teacher',
      },
    ]);

    // Forbidden secret fields
    for (const secretKey of ['password', 'passwordHash', 'token', 'secret']) {
      expect(() =>
        validateAndNormalizeTeachers([
          {
            user_id: 'T003',
            name: 'Valid Name',
            department: 'Data Science',
            [secretKey]: 'abc',
          },
        ]),
      ).toThrow(/forbidden secret\/auth field/i);
    }

    // Extra unpermitted field
    expect(() =>
      validateAndNormalizeTeachers([
        {
          user_id: 'T003',
          name: 'Valid Name',
          department: 'Data Science',
          extraField: 'nope',
        },
      ]),
    ).toThrow(/unpermitted field/i);

    // Invalid user_id, short name, short department, duplicate in file
    expect(() =>
      validateAndNormalizeTeachers([
        { user_id: 'bad id!', name: 'Valid Name', department: 'Data Science' },
      ]),
    ).toThrow(/user_id/);
    expect(() =>
      validateAndNormalizeTeachers([
        { user_id: 'T003', name: 'A', department: 'Data Science' },
      ]),
    ).toThrow(/name/);
    expect(() =>
      validateAndNormalizeTeachers([
        { user_id: 'T003', name: 'Valid Name', department: 'X' },
      ]),
    ).toThrow(/department/);
    expect(() =>
      validateAndNormalizeTeachers([
        { user_id: 'T003', name: 'One', department: 'Data Science' },
        { user_id: 'T003', name: 'Two', department: 'Data Science' },
      ]),
    ).toThrow(/Duplicate user_id/);

    // Numeric teacherIdType validation
    const numericMap: FieldMap = { ...DEFAULT_FIELD_MAP, teacherIdType: 'number' };
    expect(() =>
      validateAndNormalizeTeachers(
        [{ user_id: 'T003', name: 'Valid Name', department: 'Data Science' }],
        numericMap,
      ),
    ).toThrow(/integer/);
    expect(
      validateAndNormalizeTeachers(
        [{ user_id: 42, name: 'Numeric Teacher', department: 'Data Science' }],
        numericMap,
      )[0].user_id,
    ).toBe(42);
  });

  it('requires MONGODB_ADMIN_URI when no injected db is provided', async () => {
    const file = path.join(tmpDir, 'valid.json');
    fs.writeFileSync(
      file,
      JSON.stringify([
        { user_id: 'T001', name: 'Dr. Meera Sharma', department: 'Computer Science & Engineering' },
      ]),
    );

    const prev = process.env.MONGODB_ADMIN_URI;
    delete process.env.MONGODB_ADMIN_URI;
    const errs: string[] = [];
    const code = await runProvisionTeachers(['--file', file], {
      adminUri: '',
      log: () => {},
      errorLog: (l) => errs.push(l),
    });
    process.env.MONGODB_ADMIN_URI = prev;

    expect(code).toBe(1);
    expect(errs.join('\n')).toContain('MONGODB_ADMIN_URI');
  });

  it('supports dry-run and --confirm, creates unique index on user_id, and never overwrites Test Teacher ("1")', async () => {
    const file = path.join(tmpDir, 'batch.json');
    fs.writeFileSync(
      file,
      JSON.stringify([
        { user_id: 'T001', name: 'Dr. Meera Sharma', department: 'Computer Science & Engineering' },
        { user_id: 'T002', name: 'Prof. Arjun Rao', department: 'Information Science & Engineering' },
      ]),
    );

    // Dry run inserts nothing and creates no custom index
    const dryLogs: string[] = [];
    const dryCode = await runProvisionTeachers(['--file', file], {
      db,
      adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
      log: (l) => dryLogs.push(l),
      errorLog: () => {},
    });
    expect(dryCode).toBe(0);
    expect(dryLogs.join('\n')).toContain('Records validated: 2');
    expect(await db.collection('users').countDocuments()).toBe(1);

    // Confirm inserts T001 and T002, creates uniq_users_user_id, preserves user_id: "1"
    const confirmLogs: string[] = [];
    const confirmCode = await runProvisionTeachers(['--file', file, '--confirm'], {
      db,
      adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
      log: (l) => confirmLogs.push(l),
      errorLog: () => {},
    });
    expect(confirmCode).toBe(0);
    expect(confirmLogs.join('\n')).toContain('Provisioned 2 teacher record(s)');
    expect(await db.collection('users').countDocuments()).toBe(3);

    const testTeacher = await db.collection('users').findOne({ user_id: '1' });
    expect(testTeacher?.name).toBe('Test Teacher');
    expect(testTeacher?.role).toBe('teacher');

    const indexes = await db.collection('users').indexes();
    const userIdIdx = indexes.find((i) => i.name === 'uniq_users_user_id');
    expect(userIdIdx).toBeDefined();
    expect(userIdIdx?.unique).toBe(true);

    // Re-running or attempting to overwrite existing "1" is refused
    const dupFile = path.join(tmpDir, 'dup-existing.json');
    fs.writeFileSync(
      dupFile,
      JSON.stringify([
        { user_id: '1', name: 'Overwrite Attempt', department: 'Data Science' },
      ]),
    );
    const dupErrs: string[] = [];
    const dupCode = await runProvisionTeachers(['--file', dupFile, '--confirm'], {
      db,
      adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
      log: () => {},
      errorLog: (l) => dupErrs.push(l),
    });
    expect(dupCode).toBe(1);
    expect(dupErrs.join('\n')).toContain('already exist');
    expect((await db.collection('users').findOne({ user_id: '1' }))?.name).toBe('Test Teacher');
  });

  it('handles unauthorized error safely (code 13 / 8000)', async () => {
    const file = path.join(tmpDir, 'auth.json');
    fs.writeFileSync(
      file,
      JSON.stringify([
        { user_id: 'T010', name: 'Dr. Auth Test', department: 'Computer Science & Engineering' },
      ]),
    );

    const unauthDb = {
      listCollections: () => ({ toArray: async () => [{ name: 'users' }] }),
      collection: () => ({
        find: () => ({ toArray: async () => [] }),
        createIndex: async () => {
          const err = new Error('user is not allowed to do action [createIndex] on [mentor.users]') as Error & {
            code: number;
          };
          err.code = 8000;
          throw err;
        },
      }),
    } as unknown as Db;

    const errs: string[] = [];
    const code = await runProvisionTeachers(['--file', file, '--confirm'], {
      db: unauthDb,
      adminUri: 'mongodb://app:pass@localhost:27017/mentor',
      log: () => {},
      errorLog: (l) => errs.push(l),
    });
    expect(code).toBe(2);
    expect(errs.join('\n')).toContain('Authorization denied');
  });

  it('static guard: provision-teachers uses insertMany only and never reads .env directly', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/provision-teachers.ts'),
      'utf8',
    );
    expect(src).toMatch(/\.insertMany\s*\(/);
    expect(src).not.toMatch(/\.(updateOne|updateMany|replaceOne|deleteOne|deleteMany|drop)\s*\(/);
    expect(src).not.toMatch(/readFileSync\([^)]*\.env/);
  });
});
