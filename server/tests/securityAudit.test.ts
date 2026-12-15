import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Db } from 'mongodb';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import type { ServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { connectMongo } from '../src/db/mongo.js';
import { createLeetCodeRouter } from '../src/routes/leetcode.js';
import { createMentorsRouter } from '../src/routes/mentors.js';
import { createRegisterRouter } from '../src/routes/register.js';
import { LeetCodeService } from '../src/services/leetcodeService.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';
import { sanitizeErrorMessage } from '../src/utils/errors.js';
import { createLogger } from '../src/utils/logger.js';

describe('Security audit regression suite', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;
  let photoDir: string;
  let validJpeg: Buffer;

  const confirmedFieldMap: FieldMap = {
    ...DEFAULT_FIELD_MAP,
    confirmed: true,
  };

  const testEnv: ServerEnv = {
    port: 4000,
    mongodbUrl: 'mongodb://user:supersecret@localhost:27017/mentor',
    database: 'mentor',
    mongodbDnsServers: [],
    corsOrigins: ['http://localhost:5173'],
    trustProxy: false,
    mentorIdPattern: /^[A-Za-z0-9_-]{1,64}$/,
    leetcodeCacheTtlMinutes: 360,
    storageDriver: 'local',
    enableCron: false,
  };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(confirmedFieldMap.databaseName);
    photoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mentorr-sec-photos-'));
    validJpeg = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 40, b: 80 } },
    })
      .jpeg()
      .toBuffer();
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
    await fs.rm(photoDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await db.collection('users').deleteMany({});
    await db.collection('mentees').deleteMany({});
    await db.collection('users').insertOne({
      user_id: '1',
      name: 'Test Teacher',
      department: 'Computer Science & Engineering',
      role: 'teacher',
    });
  });

  function buildSecuredApp() {
    const storage = new LocalDiskStorage(photoDir);
    const leetcodeService = new LeetCodeService({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: {
              matchedUser: {
                username: 'ananya_rao',
                profile: { realName: 'Ananya Rao', ranking: 1000 },
                submitStatsGlobal: {
                  acSubmissionNum: [
                    { difficulty: 'All', count: 10 },
                    { difficulty: 'Easy', count: 5 },
                    { difficulty: 'Medium', count: 4 },
                    { difficulty: 'Hard', count: 1 },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    });

    return createApp({
      env: testEnv,
      db,
      fieldMap: confirmedFieldMap,
      mountRoutes: ({ app, mentorsLimiter, leetcodeLimiter, registerLimiter }) => {
        app.use(
          '/api/mentors',
          mentorsLimiter,
          createMentorsRouter({
            db,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: confirmedFieldMap,
          }),
        );
        app.use('/api/leetcode', leetcodeLimiter, createLeetCodeRouter(leetcodeService));
        app.use(
          '/api/mentees',
          registerLimiter,
          createRegisterRouter({
            db,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: confirmedFieldMap,
            leetcodeService,
            storage,
          }),
        );
      },
    });
  }

  it('rejects MongoDB / NoSQL injection payloads safely across mentors, leetcode, and register', async () => {
    const app = buildSecuredApp();

    const mentorInj = await request(app).get('/api/mentors/%7B%22%24ne%22%3Anull%7D');
    expect(mentorInj.status).toBe(404);

    const lcInj = await request(app).get('/api/leetcode/%7B%22%24gt%22%3A%22%22%7D');
    expect(lcInj.status).toBe(404);

    const regInj = await request(app)
      .post('/api/mentees/register')
      .field('mentorId', '{"$ne":null}')
      .field('fullName', 'Ananya Rao')
      .field('usn', '{"$ne":""}')
      .field('email', '1js24is043@jssateb.ac.in')
      .field('phone', '9876543210')
      .field('address', '24 Lake Road, Bengaluru 560001')
      .field('department', 'Computer Science & Engineering')
      .field('currentYear', '3')
      .field('currentSemester', '5')
      .field('backlogs', '0')
      .field('leetcodeUsername', 'ananya_rao')
      .field('consent', 'true')
      .field('consentAt', '2026-12-15T10:00:00.000Z')
      .attach('photo', validJpeg, 'avatar.jpg');
    expect(regInj.status).toBe(400);
    expect(regInj.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects non-image executable/script disguised as PNG and leaves no file in storage', async () => {
    const app = buildSecuredApp();
    const before = await fs.readdir(photoDir);

    const fakePng = Buffer.from('MZ\x90\x00\x03\x00\x00\x00<?php echo "pwn"; ?>');
    const res = await request(app)
      .post('/api/mentees/register')
      .field('mentorId', '1')
      .field('fullName', 'Ananya Rao')
      .field('usn', '1JS24IS043')
      .field('email', '1js24is043@jssateb.ac.in')
      .field('phone', '9876543210')
      .field('address', '24 Lake Road, Bengaluru 560001')
      .field('department', 'Computer Science & Engineering')
      .field('currentYear', '3')
      .field('currentSemester', '5')
      .field('backlogs', '0')
      .field('leetcodeUsername', 'ananya_rao')
      .field('consent', 'true')
      .field('consentAt', '2026-12-15T10:00:00.000Z')
      .attach('photo', fakePng, 'payload.png');

    expect(res.status).toBe(400);
    expect(res.body.error.fields?.photo).toBe('Only valid JPG and PNG images are allowed.');
    expect((await fs.readdir(photoDir)).length).toBe(before.length);
  });

  it('rejects unauthenticated/non-existent protected student endpoints with 404', async () => {
    const app = buildSecuredApp();
    const getList = await request(app).get('/api/mentees');
    expect(getList.status).toBe(404);
    const delStudent = await request(app).delete('/api/mentees/1');
    expect(delStudent.status).toBe(404);
  });

  it('redacts MongoDB connection credentials on connection failure and in pino logs', async () => {
    const sampleUri = ['mongodb+srv://', 'appuser', ':topsecret99@cluster.mongodb.net/mentor'].join('');
    const sanitized = sanitizeErrorMessage(
      new Error(`Failed to connect to ${sampleUri}`),
    );
    expect(sanitized).not.toContain('topsecret99');
    expect(sanitized).not.toContain('appuser');
    expect(sanitized).toContain('[REDACTED_URI]');

    await expect(
      connectMongo(
        {
          mongodbUrl: 'mongodb://baduser:badsecret@127.0.0.1:1/mentor?serverSelectionTimeoutMS=200',
          database: 'mentor',
        },
        confirmedFieldMap,
      ),
    ).rejects.toSatisfy((err: Error) => !err.message.includes('badsecret') && !err.message.includes('baduser'));

    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const logger = createLogger(stream);
    logger.info(
      {
        MONGODB_URL: ['mongodb+srv://', 'u', ':secretpass@cluster/mentor'].join(''),
        accessKeyId: 'AKIA12345',
        secretAccessKey: 'S3SECRET999',
      },
      'config log',
    );
    process.env.NODE_ENV = prevEnv;
    const logged = chunks.join('');
    expect(logged).not.toContain('secretpass');
    expect(logged).not.toContain('AKIA12345');
    expect(logged).not.toContain('S3SECRET999');
  });
});
