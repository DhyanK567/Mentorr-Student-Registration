import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { ServerEnv } from '../src/config/env.js';
import { buildUsersProjection, DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { createMentorsRouter } from '../src/routes/mentors.js';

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

describe('Step 3: GET /api/mentors/:id and users projection', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db('mentor');
    await db.createCollection('users');
    await db.createCollection('mentees');

    await db.collection('users').insertMany([
      {
        user_id: 'T001',
        name: 'Dr. Meera Sharma',
        department: 'Computer Science & Engineering',
        role: 'teacher',
        email: 'meera.sharma@college.edu',
        phone: '9876543210',
        passwordHash: '$2b$10$secretHashShouldNeverBeReturned',
      },
      {
        user_id: 'S001',
        name: 'Student User',
        department: 'Computer Science & Engineering',
        role: 'student',
        email: 'student@college.edu',
      },
    ]);
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  function buildTestApp() {
    return createApp({
      env: testEnv,
      db,
      fieldMap: DEFAULT_FIELD_MAP,
      mountRoutes: ({ app, mentorsLimiter }) => {
        app.use(
          '/api/mentors',
          mentorsLimiter,
          createMentorsRouter({
            db,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: DEFAULT_FIELD_MAP,
          }),
        );
      },
    });
  }

  it('users projection includes ONLY idField, nameField, departmentField and excludes _id/PII', () => {
    const projection = buildUsersProjection(DEFAULT_FIELD_MAP);
    expect(projection).toEqual({
      _id: 0,
      user_id: 1,
      name: 1,
      department: 1,
    });
    expect(Object.keys(projection)).not.toContain('passwordHash');
    expect(Object.keys(projection)).not.toContain('email');
    expect(Object.keys(projection)).not.toContain('phone');
  });

  it('returns only { id, name, department } for a valid teacher', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/api/mentors/T001');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    expect(res.body.email).toBeUndefined();
    expect(res.body.phone).toBeUndefined();
    expect(res.body.passwordHash).toBeUndefined();
  });

  it('returns the same 404 NOT_FOUND for unknown id, non-teacher, malformed id, and injection attempts', async () => {
    const app = buildTestApp();

    const unknown = await request(app).get('/api/mentors/T999');
    const nonTeacher = await request(app).get('/api/mentors/S001');
    const malformed = await request(app).get('/api/mentors/bad%20id%21');
    const injection = await request(app).get('/api/mentors/%7B%22%24ne%22%3A%22%22%7D');

    for (const res of [unknown, nonTeacher, malformed, injection]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Mentor not found.',
        },
      });
    }
  });

  it('supports numeric user_id when fieldMap.teacherIdType is "number"', async () => {
    await db.collection('users').insertOne({
      user_id: 42,
      name: 'Prof. Numeric Id',
      department: 'Data Science',
      role: 'teacher',
    });

    const numericFieldMap = { ...DEFAULT_FIELD_MAP, teacherIdType: 'number' as const };
    const app = createApp({
      env: testEnv,
      db,
      fieldMap: numericFieldMap,
      mountRoutes: ({ app: expressApp, mentorsLimiter }) => {
        expressApp.use(
          '/api/mentors',
          mentorsLimiter,
          createMentorsRouter({
            db,
            mentorIdPattern: testEnv.mentorIdPattern,
            fieldMap: numericFieldMap,
          }),
        );
      },
    });

    const ok = await request(app).get('/api/mentors/42');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      id: '42',
      name: 'Prof. Numeric Id',
      department: 'Data Science',
    });

    const nonNumeric = await request(app).get('/api/mentors/T001');
    expect(nonNumeric.status).toBe(404);
  });
});
