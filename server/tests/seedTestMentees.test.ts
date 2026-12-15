import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP, assertFieldMappingConfirmed, type FieldMap } from '../src/config/fieldMap.js';
import { runLeetCodeRefreshJob } from '../src/jobs/refreshLeetCode.js';
import { LeetCodeService } from '../src/services/leetcodeService.js';
import { registerBodySchema } from '../src/validation/registerSchema.js';
import { runSeedCleanup } from '../scripts/seed-cleanup.js';
import { buildGeneratedSeedDocs, runSeedTestMentees } from '../scripts/seed-test-mentees.js';

const testEnv = {
  mongodbUrl: 'mongodb://app_user:secretpass@mentorcluster.example.net:27017/mentor',
  database: DEFAULT_FIELD_MAP.databaseName,
  mentorIdPattern: /^[A-Za-z0-9_-]{1,64}$/,
};

const confirmedFieldMap: FieldMap = {
  ...DEFAULT_FIELD_MAP,
  confirmed: true,
};

async function hashCollectionIds(db: Db, colName: string): Promise<string> {
  const ids = await db.collection(colName).find({}, { projection: { _id: 1 } }).toArray();
  const sorted = ids.map((d) => String(d._id)).sort().join('\n');
  return crypto.createHash('sha256').update(sorted, 'utf8').digest('hex');
}

describe('Seed test data & cleanup tools (db:seed and db:seed-cleanup)', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;
  let tmpDir: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(DEFAULT_FIELD_MAP.databaseName);
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);
    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertMany([
      { user_id: 'T001', name: 'Dr. Meera Sharma', department: 'Computer Science & Engineering', role: 'teacher' },
      { user_id: 42, name: 'Prof. Numeric Teacher', department: 'Data Science', role: 'teacher' },
      { user_id: 'S001', name: 'Student User', department: 'Computer Science & Engineering', role: 'student' },
    ]);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mentorr-seed-test-'));
  });

  beforeEach(async () => {
    await db.collection('mentees').drop().catch(() => {});
  });

  afterAll(async () => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await client.close();
    await mongod.stop();
  });

  it('dry run inserts nothing and prints only field NAMES (never --docs-file values)', async () => {
    const docsFile = path.join(tmpDir, 'dry.json');
    fs.writeFileSync(docsFile, JSON.stringify([{ mentor_id: 'T001', custom: 'SECRET_VAL_123' }]));

    const logs: string[] = [];
    const code = await runSeedTestMentees(['--mentor', 'T001', '--docs-file', docsFile], {
      db,
      env: testEnv,
      fieldMap: DEFAULT_FIELD_MAP,
      log: (l) => logs.push(l),
      errorLog: () => {},
    });

    expect(code).toBe(0);
    const out = logs.join('\n');
    expect(out).toContain('Verified teacher: yes');
    expect(out).toContain('Collection: mentees');
    expect(out).toContain('- custom: string');
    expect(out).not.toContain('SECRET_VAL_123');
    expect(out).not.toContain('secretpass');
    expect(out).not.toContain('mentorcluster');
    expect((await db.listCollections({ name: 'mentees' }, { nameOnly: true }).toArray())).toHaveLength(0);
  });

  it('--confirm inserts N records into T001 and numeric "42", refuses second run, and enforces --allow-nonempty', async () => {
    const usersCountBefore = await db.collection('users').countDocuments();
    const usersHashBefore = await hashCollectionIds(db, 'users');

    const code1 = await runSeedTestMentees(['--mentor', 'T001', '--count', '3', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: confirmedFieldMap,
      log: () => {},
      errorLog: () => {},
    });
    expect(code1).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: 'T001' })).toBe(3);

    // Second run refused because marked records already exist
    const code2 = await runSeedTestMentees(['--mentor', 'T001', '--allow-nonempty', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: confirmedFieldMap,
      log: () => {},
      errorLog: () => {},
    });
    expect(code2).toBe(1);

    // Non-empty collection without marked records refused unless --allow-nonempty
    await db.collection('mentees').insertOne({ mentor_id: '42', full_name: 'Real Student', usn: '1RV23CS999' });
    const refusedNonempty = await runSeedTestMentees(['--mentor', '42', '--confirm'], {
      db,
      env: { ...testEnv },
      fieldMap: { ...confirmedFieldMap, teacherIdType: 'number' },
      log: () => {},
      errorLog: () => {},
    });
    expect(refusedNonempty).toBe(1);

    const allowedNonempty = await runSeedTestMentees(
      ['--mentor', '42', '--count', '2', '--allow-nonempty', '--confirm'],
      {
        db,
        env: testEnv,
        fieldMap: { ...confirmedFieldMap, teacherIdType: 'number' },
        log: () => {},
        errorLog: () => {},
      },
    );
    expect(allowedNonempty).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: '42' })).toBe(3);

    // users untouched & shared "mentees" collection holds both
    expect(await db.collection('users').countDocuments()).toBe(usersCountBefore);
    expect(await hashCollectionIds(db, 'users')).toBe(usersHashBefore);
    const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
    expect(cols).toContain('mentees');
  });

  it('generated records pass registerSchema validation and satisfy all placeholder/marker invariants', () => {
    const docs = buildGeneratedSeedDocs(5, 'T001', confirmedFieldMap);
    const m = confirmedFieldMap.mentees;
    const seenUsns = new Set<string>();

    for (const doc of docs) {
      expect(doc[m.registrationSource]).toBe('seed-test-data');
      expect(doc.is_test).toBe(true);
      expect(String(doc[m.email])).toMatch(/@jssateb\.ac\.in$/);
      expect(seenUsns.has(String(doc[m.usn]))).toBe(false);
      seenUsns.add(String(doc[m.usn]));

      const stats = doc[m.leetcodeStats] as { total: number; easy: number; medium: number; hard: number };
      expect(stats.total).toBe(stats.easy + stats.medium + stats.hard);

      const apiCheck = registerBodySchema.safeParse({
        mentorId: String(doc[m.mentorId]),
        fullName: String(doc[m.fullName]),
        usn: String(doc[m.usn]),
        email: String(doc[m.email]),
        phone: String(doc[m.phone]),
        address: String(doc[m.address]),
        department: String(doc[m.department]),
        currentYear: String(doc[m.currentYear]),
        currentSemester: String(doc[m.currentSemester]),
        backlogs: String(doc[m.backlogs]),
        leetcodeUsername: String(doc[m.leetcodeUsername]),
        consent: 'true',
        consentAt: String(doc[m.clientConsentAt]),
      });
      expect(apiCheck.success).toBe(true);
    }
  });

  it('refuses invalid IDs, reserved names, unknown/non-teacher, invalid --count, and unconfirmed generated mode', async () => {
    const badIds = ['', 'a b', '../x', 'a.b', '$cmd', 'a'.repeat(65), 'users', 'mentees', 'system.x', 'T999', 'S001'];
    for (const id of badIds) {
      expect(
        await runSeedTestMentees(['--mentor', id, '--confirm'], {
          db,
          env: testEnv,
          fieldMap: confirmedFieldMap,
          log: () => {},
          errorLog: () => {},
        }),
      ).toBe(1);
    }

    for (const badCount of ['0', '21']) {
      expect(
        await runSeedTestMentees(['--mentor', 'T001', '--count', badCount, '--confirm'], {
          db,
          env: testEnv,
          fieldMap: confirmedFieldMap,
          log: () => {},
          errorLog: () => {},
        }),
      ).toBe(1);
    }

    expect(
      await runSeedTestMentees(['--mentor', 'T001', '--confirm'], {
        db,
        env: testEnv,
        fieldMap: { ...DEFAULT_FIELD_MAP, confirmed: false },
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);
  });

  it('validates --docs-file rules and forces markers onto every object', async () => {
    const okFile = path.join(tmpDir, 'ok.json');
    fs.writeFileSync(okFile, JSON.stringify([{ mentor_id: 'T001', registration_source: 'spoofed' }]));
    const okCode = await runSeedTestMentees(['--mentor', 'T001', '--docs-file', okFile, '--confirm'], {
      db,
      env: testEnv,
      fieldMap: DEFAULT_FIELD_MAP,
      log: () => {},
      errorLog: () => {},
    });
    expect(okCode).toBe(0);
    const stored = await db.collection('mentees').findOne({});
    expect(stored?.registration_source).toBe('seed-test-data');
    expect(stored?.is_test).toBe(true);
    await db.collection('mentees').drop();

    const manyFields: Record<string, number> = {};
    for (let i = 0; i < 51; i += 1) manyFields[`f${i}`] = i;

    const badPayloads: Array<[string, string]> = [
      ['object.json', JSON.stringify({ a: 1 })],
      ['21items.json', JSON.stringify(Array.from({ length: 21 }, () => ({ a: 1 })))],
      ['dollar.json', JSON.stringify([{ $set: { a: 1 } }])],
      ['dotted.json', JSON.stringify([{ 'a.b': 1 }])],
      ['id.json', JSON.stringify([{ _id: '123' }])],
      ['proto.json', '[{"__proto__": {"x": 1}}]'],
      ['many.json', JSON.stringify([manyFields])],
      ['deep.json', JSON.stringify([{ a: { b: { c: { d: { e: 1 } } } } }])],
      ['big.json', JSON.stringify([{ big: 'x'.repeat(17 * 1024) }])],
      ['badjson.json', '{bad'],
      ['wrongmentor.json', JSON.stringify([{ mentor_id: 'T002' }])],
    ];

    for (const [name, content] of badPayloads) {
      const f = path.join(tmpDir, name);
      fs.writeFileSync(f, content);
      expect(
        await runSeedTestMentees(['--mentor', 'T001', '--docs-file', f, '--confirm'], {
          db,
          env: testEnv,
          fieldMap: DEFAULT_FIELD_MAP,
          log: () => {},
          errorLog: () => {},
        }),
      ).toBe(1);
    }
  });

  it('LeetCode refresh job ignores seeded records, and db:seed-cleanup deletes ONLY marked records', async () => {
    const staleDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await db.collection('mentees').insertMany([
      {
        mentor_id: 'T001',
        usn: 'REAL001',
        registration_source: 'qr-registration-app',
        leetcode_username: 'real_student',
        leetcode_stats: { total: 10, easy: 5, medium: 4, hard: 1, last_synced: new Date() },
      },
      {
        mentor_id: 'T001',
        usn: 'SEED001',
        registration_source: 'seed-test-data',
        is_test: true,
        leetcode_username: 'test_user_01',
        leetcode_stats: { total: 1, easy: 1, medium: 0, hard: 0, last_synced: staleDate },
      },
    ]);

    const fetchMock = vi.fn();
    const lcService = new LeetCodeService({ fetchImpl: fetchMock as unknown as typeof fetch });
    const refreshRes = await runLeetCodeRefreshJob({
      db,
      leetcodeService: lcService,
      fieldMap: confirmedFieldMap,
      delayMs: 0,
    });
    expect(refreshRes).toEqual({ processed: 0, updated: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();

    // Cleanup requires MONGODB_ADMIN_URI when no injected db
    const prevAdmin = process.env.MONGODB_ADMIN_URI;
    delete process.env.MONGODB_ADMIN_URI;
    expect(
      await runSeedCleanup(['--mentor', 'T001'], {
        adminUri: '',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);
    process.env.MONGODB_ADMIN_URI = prevAdmin;

    // Cleanup dry run leaves both records
    expect(
      await runSeedCleanup(['--mentor', 'T001'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: 'T001' })).toBe(2);

    // Cleanup --confirm deletes ONLY SEED001
    expect(
      await runSeedCleanup(['--mentor', 'T001', '--confirm'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: 'T001' })).toBe(1);
    expect((await db.collection('mentees').findOne({ mentor_id: 'T001' }))?.usn).toBe('REAL001');

    // Second cleanup (0 matches), reserved name, missing collection, >50 matches all refused
    expect(
      await runSeedCleanup(['--mentor', 'T001', '--confirm'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);
    expect(
      await runSeedCleanup(['--mentor', 'users', '--confirm'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);
    expect(
      await runSeedCleanup(['--mentor', 'T002', '--confirm'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);

    await db.collection('mentees').insertMany(
      Array.from({ length: 51 }, (_, i) => ({
        mentor_id: 'T001',
        usn: `BULK${i}`,
        registration_source: 'seed-test-data',
        is_test: true,
      })),
    );
    expect(
      await runSeedCleanup(['--mentor', 'T001', '--confirm'], {
        db,
        adminUri: 'mongodb://admin:pass@localhost:27017/mentor',
        database: 'mentor',
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);
  });

  it('static guards: db:seed uses only insertMany, db:seed-cleanup uses only deleteMany, neither reads .env or imports sandbox', () => {
    const seedSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/seed-test-mentees.ts'),
      'utf8',
    );
    expect(seedSrc).toMatch(/\.insertMany\s*\(/);
    expect(seedSrc).not.toMatch(/\.(insertOne|updateOne|updateMany|deleteOne|deleteMany|bulkWrite|drop)\s*\(/);
    expect(seedSrc).not.toMatch(/\b(createCollection|createIndex)\s*\(/);
    expect(seedSrc).not.toMatch(/sandbox/i);
    expect(seedSrc).not.toMatch(/readFileSync\([^)]*\.env/);

    const cleanupSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/seed-cleanup.ts'),
      'utf8',
    );
    expect(cleanupSrc).toMatch(/\.deleteMany\s*\(/);
    expect(cleanupSrc).not.toMatch(/\.(insertOne|insertMany|updateOne|updateMany|deleteOne|bulkWrite|drop)\s*\(/);
    expect(cleanupSrc).not.toMatch(/\b(createCollection|createIndex)\s*\(/);
    expect(cleanupSrc).not.toMatch(/sandbox/i);
    expect(cleanupSrc).not.toMatch(/readFileSync\([^)]*\.env/);
  });

  it('--provisional works on missing and empty collections, adds all 3 markers, and enforces safety refusals', async () => {
    // 1. Missing collection with unconfirmed DEFAULT_FIELD_MAP -> succeeds and adds 3 markers
    const logs: string[] = [];
    const codeMissing = await runSeedTestMentees(
      ['--mentor', 'T001', '--count', '2', '--provisional', '--confirm'],
      {
        db,
        env: testEnv,
        fieldMap: DEFAULT_FIELD_MAP,
        log: (l) => logs.push(l),
        errorLog: () => {},
      },
    );
    expect(codeMissing).toBe(0);
    expect(logs.join('\n')).toContain('NOT verified against the teacher application');
    const docsMissing = await db.collection('mentees').find({ mentor_id: 'T001' }).toArray();
    expect(docsMissing).toHaveLength(2);
    for (const d of docsMissing) {
      expect(d.registration_source).toBe('seed-test-data');
      expect(d.is_test).toBe(true);
      expect(d.field_names_unverified).toBe(true);
    }

    // 2. Refused on non-empty collection
    await db.collection('mentees').drop();
    await db.collection('mentees').insertOne({ mentor_id: 'T001', usn: 'REAL_EXISTING' });
    const errNonempty: string[] = [];
    expect(
      await runSeedTestMentees(['--mentor', 'T001', '--count', '2', '--provisional', '--confirm'], {
        db,
        env: testEnv,
        fieldMap: DEFAULT_FIELD_MAP,
        log: () => {},
        errorLog: (l) => errNonempty.push(l),
      }),
    ).toBe(1);
    expect(errNonempty.join('\n')).toContain('missing or empty');

    // 3. Works on an existing EMPTY collection
    await db.collection('mentees').deleteMany({});
    expect(await db.collection('mentees').countDocuments()).toBe(0);
    const codeEmpty = await runSeedTestMentees(
      ['--mentor', 'T001', '--count', '1', '--provisional', '--confirm'],
      {
        db,
        env: testEnv,
        fieldMap: DEFAULT_FIELD_MAP,
        log: () => {},
        errorLog: () => {},
      },
    );
    expect(codeEmpty).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: 'T001' })).toBe(1);

    // 4. Refused with --allow-nonempty and with --docs-file
    const docsFile = path.join(tmpDir, 'prov.json');
    fs.writeFileSync(docsFile, JSON.stringify([{ mentor_id: 'T001' }]));
    expect(
      await runSeedTestMentees(
        ['--mentor', 'T001', '--provisional', '--allow-nonempty', '--confirm'],
        { db, env: testEnv, fieldMap: DEFAULT_FIELD_MAP, log: () => {}, errorLog: () => {} },
      ),
    ).toBe(1);
    expect(
      await runSeedTestMentees(
        ['--mentor', 'T001', '--provisional', '--docs-file', docsFile, '--confirm'],
        { db, env: testEnv, fieldMap: DEFAULT_FIELD_MAP, log: () => {}, errorLog: () => {} },
      ),
    ).toBe(1);

    // 5. Still performs verified-teacher check (S001 is student, not teacher)
    expect(
      await runSeedTestMentees(['--mentor', 'S001', '--provisional', '--confirm'], {
        db,
        env: testEnv,
        fieldMap: DEFAULT_FIELD_MAP,
        log: () => {},
        errorLog: () => {},
      }),
    ).toBe(1);

    // 6. Real registrations stay locked when confirmed is false
    const unconfirmedMap = { ...DEFAULT_FIELD_MAP, confirmed: false };
    expect(unconfirmedMap.confirmed).toBe(false);
    expect(() => assertFieldMappingConfirmed(unconfirmedMap)).toThrow(/not confirmed/);
  });
});
