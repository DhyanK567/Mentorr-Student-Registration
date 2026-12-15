import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { mapInsertDbError, runInsertFirstDocument } from '../scripts/insert-first-document.js';

const testEnv = {
  mongodbUrl: 'mongodb://app_user:secret@localhost:27017/mentor',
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

describe('insert-first-document CLI tool (db:first-doc)', () => {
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
      {
        user_id: 'T001',
        name: 'Dr. Meera Sharma',
        department: 'Computer Science & Engineering',
        role: 'teacher',
      },
      {
        user_id: 42,
        name: 'Prof. Numeric Teacher',
        department: 'Data Science',
        role: 'teacher',
      },
      {
        user_id: 'S001',
        name: 'Student User',
        department: 'Computer Science & Engineering',
        role: 'student',
      },
    ]);

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mentorr-first-doc-'));
  });

  beforeEach(async () => {
    await db.collection('mentees').drop().catch(() => {});
  });

  afterAll(async () => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await client.close();
    await mongod.stop();
  });

  it('dry run inserts nothing and prints only field NAMES (never --doc-file values)', async () => {
    const docFile = path.join(tmpDir, 'valid-dry.json');
    fs.writeFileSync(docFile, JSON.stringify({ note: 'SECRET_CUSTOM_VALUE', mentor_id: 'T001' }));

    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runInsertFirstDocument(['--mentor', 'T001', '--doc-file', docFile], {
      db,
      env: testEnv,
      fieldMap: DEFAULT_FIELD_MAP, // --doc-file works even when confirmed is false
      log: (l) => logs.push(l),
      errorLog: (l) => errors.push(l),
    });

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    const out = logs.join('\n');
    expect(out).toContain('Verified teacher: yes');
    expect(out).toContain('Collection: mentees');
    expect(out).toContain('- note: string');
    expect(out).not.toContain('SECRET_CUSTOM_VALUE');

    const cols = (await db.listCollections({ name: 'mentees' }, { nameOnly: true }).toArray()).map(
      (c) => c.name,
    );
    expect(cols).toEqual([]);
  });

  it('--confirm inserts placeholder into T001 and numeric teacher "42", leaves users untouched, and refuses second run', async () => {
    const usersCountBefore = await db.collection('users').countDocuments();
    const usersHashBefore = await hashCollectionIds(db, 'users');

    const logs: string[] = [];
    const errors: string[] = [];

    // 1. T001 with confirmed fieldMap
    const code1 = await runInsertFirstDocument(['--mentor', 'T001', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: confirmedFieldMap,
      log: (l) => logs.push(l),
      errorLog: (l) => errors.push(l),
    });
    expect(code1).toBe(0);
    expect(logs.join('\n')).toContain('Inserted 1 document into collection mentees');

    const inserted = await db.collection('mentees').findOne({ mentor_id: 'T001' });
    expect(inserted).not.toBeNull();
    expect(inserted?.mentor_id).toBe('T001');
    expect(inserted?.registration_source).toBe('collection-initializer');
    expect(inserted?.placeholder).toBe(true);
    expect(inserted?.usn).toBeUndefined();
    expect(inserted?.email).toBeUndefined();
    expect(inserted?.phone).toBeUndefined();
    expect(inserted?.name).toBeUndefined();

    // 2. Second run on T001 is refused (idempotence)
    const code2 = await runInsertFirstDocument(['--mentor', 'T001', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: confirmedFieldMap,
      log: () => {},
      errorLog: (l) => errors.push(l),
    });
    expect(code2).toBe(1);
    expect(await db.collection('mentees').countDocuments({ mentor_id: 'T001' })).toBe(1);

    // 3. Numeric teacher user_id = 42
    const numericFieldMap: FieldMap = { ...confirmedFieldMap, teacherIdType: 'number' };
    const codeNum = await runInsertFirstDocument(['--mentor', '42', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: numericFieldMap,
      log: () => {},
      errorLog: () => {},
    });
    expect(codeNum).toBe(0);
    expect(await db.collection('mentees').countDocuments({ mentor_id: '42' })).toBe(1);

    // 4. users untouched, and shared "mentees" collection holds both
    expect(await db.collection('users').countDocuments()).toBe(usersCountBefore);
    expect(await hashCollectionIds(db, 'users')).toBe(usersHashBefore);
    const colNames = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
    expect(colNames).toContain('mentees');
  });

  it('refuses invalid IDs, reserved names, unknown teacher, non-teacher, and default doc when confirmed=false', async () => {
    const badIds = ['', 'a b', '../x', 'a.b', '$cmd', 'a'.repeat(65), 'users', 'mentees', 'system.x', 'T999', 'S001'];
    for (const id of badIds) {
      const code = await runInsertFirstDocument(['--mentor', id, '--confirm'], {
        db,
        env: testEnv,
        fieldMap: confirmedFieldMap,
        log: () => {},
        errorLog: () => {},
      });
      expect(code).toBe(1);
    }

    // Default doc refused when confirmed=false
    const errors: string[] = [];
    const unconfirmedCode = await runInsertFirstDocument(['--mentor', 'T001', '--confirm'], {
      db,
      env: testEnv,
      fieldMap: { ...DEFAULT_FIELD_MAP, confirmed: false },
      log: () => {},
      errorLog: (l) => errors.push(l),
    });
    expect(unconfirmedCode).toBe(1);
    expect(errors.join('\n')).toContain('field mapping not confirmed');
  });

  it('validates --doc-file rules (accepts small object; rejects array, $set, dotted, _id, __proto__, >50 fields, >4 depth, >16KB, bad JSON, mismatched mentor_id)', async () => {
    const validFile = path.join(tmpDir, 'ok.json');
    fs.writeFileSync(validFile, JSON.stringify({ mentor_id: 'T001', custom: 'ok' }));
    const okCode = await runInsertFirstDocument(
      ['--mentor', 'T001', '--doc-file', validFile, '--confirm'],
      {
        db,
        env: testEnv,
        fieldMap: DEFAULT_FIELD_MAP,
        log: () => {},
        errorLog: () => {},
      },
    );
    expect(okCode).toBe(0);
    await db.collection('mentees').drop();

    const manyFields: Record<string, number> = {};
    for (let i = 0; i < 51; i += 1) manyFields[`f${i}`] = i;

    const invalidPayloads: Array<[string, string]> = [
      ['array.json', JSON.stringify([{ a: 1 }])],
      ['dollar.json', JSON.stringify({ $set: { a: 1 } })],
      ['dotted.json', JSON.stringify({ 'a.b': 1 })],
      ['id.json', JSON.stringify({ _id: '123' })],
      ['proto.json', '{"__proto__": {"polluted": true}}'],
      ['many.json', JSON.stringify(manyFields)],
      ['deep.json', JSON.stringify({ a: { b: { c: { d: { e: 1 } } } } })],
      ['big.json', JSON.stringify({ big: 'x'.repeat(17 * 1024) })],
      ['badjson.json', '{not valid json'],
      ['wrong-mentor.json', JSON.stringify({ mentor_id: 'T002' })],
    ];

    for (const [name, content] of invalidPayloads) {
      const f = path.join(tmpDir, name);
      fs.writeFileSync(f, content);
      const code = await runInsertFirstDocument(
        ['--mentor', 'T001', '--doc-file', f, '--confirm'],
        {
          db,
          env: testEnv,
          fieldMap: DEFAULT_FIELD_MAP,
          log: () => {},
          errorLog: () => {},
        },
      );
      expect(code).toBe(1);
    }
  });

  it('maps not-authorized and duplicate-key errors cleanly without leaking URL, host, or credentials', () => {
    const authErr = Object.assign(
      new Error('not authorized on mentorcluster.vqkkyyg.mongodb.net by app_user'),
      { code: 13 },
    );
    const authMsg = mapInsertDbError(authErr, 'T001');
    expect(authMsg).toBe(
      'the database user needs insert and createCollection on all collections of the database',
    );
    expect(authMsg).not.toContain('mentorcluster');
    expect(authMsg).not.toContain('app_user');

    const dupErr = Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    const dupMsg = mapInsertDbError(dupErr, 'T001');
    expect(dupMsg).toContain('Duplicate key');
  });

  it('static guard: script uses only insertOne as write call, imports no sandbox, and reads no .env directly', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/insert-first-document.ts');
    const content = fs.readFileSync(scriptPath, 'utf8');

    expect(content).toMatch(/\.insertOne\s*\(/);
    expect(content).not.toMatch(/\.(updateOne|updateMany|deleteOne|deleteMany|bulkWrite|drop)\s*\(/);
    expect(content).not.toMatch(/\b(createCollection|createIndex)\s*\(/);
    expect(content).not.toMatch(/sandbox/i);
    expect(content).not.toMatch(/readFileSync\([^)]*\.env/);
  });
});
