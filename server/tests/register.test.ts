import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import sharp from 'sharp';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { ServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { findMenteesByMentorId, getMenteesCollection } from '../src/db/mongo.js';
import { createRegisterRouter } from '../src/routes/register.js';
import { LeetCodeService } from '../src/services/leetcodeService.js';
import { LocalDiskStorage, type StorageAdapter } from '../src/storage/storageAdapter.js';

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

const confirmedFieldMap: FieldMap = {
  ...DEFAULT_FIELD_MAP,
  confirmed: true,
};

async function createJpegWithExif(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 79, g: 70, b: 229 },
    },
  })
    .withMetadata({ exif: { IFD0: { Copyright: 'SECRET_CAMERA_TAG' } } })
    .jpeg()
    .toBuffer();
}

async function createValidPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: { r: 21, g: 128, b: 61, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function hashCollectionIds(db: Db, colName: string): Promise<string> {
  const ids = await db.collection(colName).find({}, { projection: { _id: 1 } }).toArray();
  const sorted = ids.map((d) => String(d._id)).sort().join('\n');
  return crypto.createHash('sha256').update(sorted, 'utf8').digest('hex');
}

describe('Per-mentor collection registration, photo pipeline, and cross-mentor duplicate USN', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;
  let photoDir: string;
  let storage: LocalDiskStorage;
  let validJpeg: Buffer;
  let validPng: Buffer;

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
        user_id: 'T002',
        name: 'Prof. Vikram Rao',
        department: 'Information Science & Engineering',
        role: 'teacher',
      },
    ]);

    photoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mentorr-photos-'));
    storage = new LocalDiskStorage(photoDir);
    validJpeg = await createJpegWithExif();
    validPng = await createValidPng();
  });

  beforeEach(async () => {
    await db.collection('mentees').drop().catch(() => {});
  });

  afterAll(async () => {
    await fs.rm(photoDir, { recursive: true, force: true });
    await client.close();
    await mongod.stop();
  });

  function makeLeetCodeService() {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            matchedUser: {
              username: 'ananya_rao',
              submitStatsGlobal: {
                acSubmissionNum: [
                  { difficulty: 'All', count: 42 },
                  { difficulty: 'Easy', count: 25 },
                  { difficulty: 'Medium', count: 14 },
                  { difficulty: 'Hard', count: 3 },
                ],
              },
            },
          },
        }),
        { status: 200 },
      ),
    );
    return new LeetCodeService({ fetchImpl: fetchMock as typeof fetch });
  }

  function buildApp(options?: { fieldMap?: FieldMap; customStorage?: StorageAdapter }) {
    return createApp({
      env: testEnv,
      db,
      fieldMap: options?.fieldMap ?? confirmedFieldMap,
      mountRoutes: ({ app, registerLimiter }) => {
        app.use(
          '/api/mentees',
          registerLimiter,
          createRegisterRouter({
            db,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: options?.fieldMap ?? confirmedFieldMap,
            leetcodeService: makeLeetCodeService(),
            storage: options?.customStorage ?? storage,
          }),
        );
      },
    });
  }

  function attachValidFields(req: request.Test, overrides?: Record<string, string>) {
    const fields: Record<string, string> = {
      mentorId: 'T001',
      fullName: 'Ananya Rao',
      usn: '1JS24IS042',
      email: '1js24is042@jssateb.ac.in',
      phone: '9876543210',
      address: '24 Lake Road, Bengaluru 560001',
      department: 'Computer Science & Engineering',
      currentYear: '3',
      currentSemester: '5',
      backlogs: '0',
      leetcodeUsername: 'ananya_rao',
      consent: 'true',
      consentAt: '2026-12-13T10:00:00.000Z',
      ...overrides,
    };
    for (const [k, v] of Object.entries(fields)) {
      req.field(k, v);
    }
    return req;
  }

  it('blocks writes when fieldMap.confirmed is false', async () => {
    const app = buildApp({ fieldMap: { ...DEFAULT_FIELD_MAP, confirmed: false } });
    const req = attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      validJpeg,
      'avatar.jpg',
    );
    const res = await req;
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('SERVER_ERROR');
  });

  it('stores all mentees in shared "mentees", retrieves per-mentor via mentor_id, and leaves users untouched', async () => {
    const app = buildApp();
    const usersCountBefore = await db.collection('users').countDocuments();
    const usersHashBefore = await hashCollectionIds(db, 'users');

    // Register under T001
    const res1 = await attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      validJpeg,
      'original-name.jpg',
    );
    expect(res1.status).toBe(201);

    // Register under T002
    const res2 = await attachValidFields(request(app).post('/api/mentees/register'), {
      mentorId: 'T002',
      usn: '1JS24IS043',
      email: '1js24is043@jssateb.ac.in',
    }).attach('photo', validPng, 'avatar.png');
    expect(res2.status).toBe(201);

    const menteesCol = getMenteesCollection(db, confirmedFieldMap);
    expect(await menteesCol.countDocuments()).toBe(2);

    const t001Mentees = await findMenteesByMentorId(db, 'T001', confirmedFieldMap);
    expect(t001Mentees).toHaveLength(1);
    expect(t001Mentees[0].usn).toBe('1JS24IS042');
    expect(t001Mentees[0].mentor_id).toBe('T001');
    expect(t001Mentees[0].registration_source).toBe('qr-registration-app');

    const t002Mentees = await findMenteesByMentorId(db, 'T002', confirmedFieldMap);
    expect(t002Mentees).toHaveLength(1);
    expect(t002Mentees[0].usn).toBe('1JS24IS043');
    expect(t002Mentees[0].mentor_id).toBe('T002');

    // Verify users is untouched and no per-mentor collections ("T001", "T002") exist
    expect(await db.collection('users').countDocuments()).toBe(usersCountBefore);
    expect(await hashCollectionIds(db, 'users')).toBe(usersHashBefore);
    const colNames = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
    expect(colNames).toContain('mentees');
    expect(colNames).not.toContain('T001');
    expect(colNames).not.toContain('T002');
  });

  it('rejects concurrent duplicate USN registrations via unique index (HTTP 409)', async () => {
    const menteesCol = getMenteesCollection(db, confirmedFieldMap);
    await menteesCol.createIndex(
      { usn: 1 },
      { unique: true, collation: { locale: 'en', strength: 2 }, name: 'uniq_mentees_usn_ci' },
    );
    const app = buildApp();

    const [r1, r2] = await Promise.all([
      attachValidFields(request(app).post('/api/mentees/register'), {
        mentorId: 'T001',
        usn: '1JS24IS888',
        email: '1JS24IS888@jssateb.ac.in',
      }).attach('photo', validJpeg, 'a.jpg'),
      attachValidFields(request(app).post('/api/mentees/register'), {
        mentorId: 'T002',
        usn: '1js24is888',
        email: '1js24is888@jssateb.ac.in',
      }).attach('photo', validJpeg, 'b.jpg'),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    expect(await menteesCol.countDocuments({ usn: '1JS24IS888' })).toBe(1);
  });

  it('rejects duplicate USN within same mentor AND across mentors (T001 -> T002)', async () => {
    const app = buildApp();

    const first = await attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      validJpeg,
      'avatar.jpg',
    );
    expect(first.status).toBe(201);

    // Same mentor, different case
    const sameMentorDup = await attachValidFields(request(app).post('/api/mentees/register'), {
      usn: '1js24is042',
      email: '1js24is042@jssateb.ac.in',
    }).attach('photo', validJpeg, 'avatar.jpg');
    expect(sameMentorDup.status).toBe(409);
    expect(sameMentorDup.body.error.code).toBe('DUPLICATE_USN');
    expect(sameMentorDup.body.error.message).toBe('This USN is already registered.');

    // Different mentor (T002), same USN -> caught by cross-mentor duplicate check
    const crossMentorDup = await attachValidFields(request(app).post('/api/mentees/register'), {
      mentorId: 'T002',
      usn: '1js24is042',
      email: '1js24is042@jssateb.ac.in',
    }).attach('photo', validJpeg, 'avatar.jpg');
    expect(crossMentorDup.status).toBe(409);
    expect(crossMentorDup.body.error.code).toBe('DUPLICATE_USN');
    expect(crossMentorDup.body.error.message).toBe('This USN is already registered.');
    expect(crossMentorDup.body.error.fields?.usn).toBe('This USN is already registered.');
  });

  it('returns 404 when mentorId does not belong to a verified teacher', async () => {
    const app = buildApp();
    const res = await attachValidFields(request(app).post('/api/mentees/register'), {
      mentorId: 'T999',
    }).attach('photo', validJpeg, 'avatar.jpg');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects PDF renamed to .jpg, files > 2 MB, extra fields, and invalid field values', async () => {
    const app = buildApp();

    const fakeJpg = Buffer.from('%PDF-1.4 fake pdf content');
    const pdfRes = await attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      fakeJpg,
      'fake.jpg',
    );
    expect(pdfRes.status).toBe(400);
    expect(pdfRes.body.error.fields?.photo).toBeTruthy();

    const tooBig = Buffer.alloc(2 * 1024 * 1024 + 10, 0xff);
    const bigRes = await attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      tooBig,
      'huge.jpg',
    );
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.error.fields?.photo).toBeTruthy();

    const badFields = await attachValidFields(request(app).post('/api/mentees/register'), {
      fullName: 'A',
      usn: '123',
      email: 'not-an-email',
      phone: '1234567890',
      address: 'short',
      department: 'Unknown Dept',
      currentYear: '1',
      currentSemester: '6',
      backlogs: '99',
      consent: 'false',
      extraAdminFlag: 'true',
    }).attach('photo', validJpeg, 'avatar.jpg');

    expect(badFields.status).toBe(400);
    expect(badFields.body.error.code).toBe('VALIDATION_ERROR');
    expect(badFields.body.error.fields).toBeDefined();
  });

  it('cleans up stored photo if database insert fails (including authorization refusal)', async () => {
    const failingDb = {
      databaseName: db.databaseName,
      listCollections: db.listCollections.bind(db),
      collection: (name: string) => {
        const real = db.collection(name);
        if (name !== 'mentees') return real;
        return new Proxy(real, {
          get(target, prop) {
            if (prop === 'insertOne') {
              return async () => {
                const err = new Error('not authorized on mentor to execute command') as Error & {
                  code: number;
                };
                err.code = 13;
                throw err;
              };
            }
            return Reflect.get(target, prop);
          },
        });
      },
    } as unknown as Db;

    const app = createApp({
      env: testEnv,
      db: failingDb,
      fieldMap: confirmedFieldMap,
      mountRoutes: ({ app: expressApp, registerLimiter }) => {
        expressApp.use(
          '/api/mentees',
          registerLimiter,
          createRegisterRouter({
            db: failingDb,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: confirmedFieldMap,
            leetcodeService: makeLeetCodeService(),
            storage,
          }),
        );
      },
    });

    const beforeFiles = await fs.readdir(photoDir);
    const res = await attachValidFields(request(app).post('/api/mentees/register')).attach(
      'photo',
      validJpeg,
      'avatar.jpg',
    );
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('SERVER_ERROR');
    const afterFiles = await fs.readdir(photoDir);
    expect(afterFiles.length).toBe(beforeFiles.length);
  });

  it('accepts and normalizes lowercase and mixed-case USNs with case-insensitive JSSATEB email', async () => {
    const app = buildApp();
    const menteesCol = getMenteesCollection(db, confirmedFieldMap);

    const lowerRes = await attachValidFields(request(app).post('/api/mentees/register'), {
      usn: '1js24is044',
      email: '1js24is044@jssateb.ac.in',
    }).attach('photo', validJpeg, 'lower.jpg');
    expect(lowerRes.status).toBe(201);

    const mixedRes = await attachValidFields(request(app).post('/api/mentees/register'), {
      usn: '1Js24Is045',
      email: '1JS24IS045@JSSATEB.AC.IN',
    }).attach('photo', validJpeg, 'mixed.jpg');
    expect(mixedRes.status).toBe(201);

    const docs = await menteesCol.find({}).toArray();
    expect(docs.map((d) => d.usn).sort()).toEqual(['1JS24IS044', '1JS24IS045']);
    expect(docs.map((d) => d.email).sort()).toEqual([
      '1js24is044@jssateb.ac.in',
      '1js24is045@jssateb.ac.in',
    ]);
  });

  it('rejects invalid USN formats (9 chars, 11 chars, wrong JS chars, special chars) without creating DB docs or photos', async () => {
    const app = buildApp();
    const menteesCol = getMenteesCollection(db, confirmedFieldMap);
    const beforeFiles = await fs.readdir(photoDir);

    const invalidCases = [
      { usn: '1JS24IS04', email: '1js24is04@jssateb.ac.in' },
      { usn: '1JS24IS0432', email: '1js24is0432@jssateb.ac.in' },
      { usn: '1RV24IS043', email: '1rv24is043@jssateb.ac.in' },
      { usn: '1JS24IS@43', email: '1js24is@43@jssateb.ac.in' },
    ];

    for (const c of invalidCases) {
      const res = await attachValidFields(request(app).post('/api/mentees/register'), c).attach(
        'photo',
        validJpeg,
        'avatar.jpg',
      );
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fields?.usn).toBe(
        'Enter a valid 10-character USN (format: XJSXXXXXXX).',
      );
    }

    expect(await menteesCol.countDocuments()).toBe(0);
    expect((await fs.readdir(photoDir)).length).toBe(beforeFiles.length);
  });

  it('rejects Gmail, Yahoo, and mismatched JSSATEB emails without creating DB docs or photos', async () => {
    const app = buildApp();
    const menteesCol = getMenteesCollection(db, confirmedFieldMap);
    const beforeFiles = await fs.readdir(photoDir);

    const invalidEmails = [
      'student@gmail.com',
      'student@yahoo.com',
      '1JS24IS044@jssateb.ac.in',
      'student@jssateb.ac.in',
    ];

    for (const email of invalidEmails) {
      const res = await attachValidFields(request(app).post('/api/mentees/register'), {
        usn: '1JS24IS043',
        email,
      }).attach('photo', validJpeg, 'avatar.jpg');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fields?.email).toBe(
        'Use your JSSATEB college email: 1JS24IS043@jssateb.ac.in.',
      );
    }

    expect(await menteesCol.countDocuments()).toBe(0);
    expect((await fs.readdir(photoDir)).length).toBe(beforeFiles.length);
  });
});
