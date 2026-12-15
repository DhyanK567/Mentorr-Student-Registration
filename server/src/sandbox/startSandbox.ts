import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type express from 'express';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { SERVER_ROOT, type ServerEnv } from '../config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../config/fieldMap.js';
import { getMenteesCollection } from '../db/mongo.js';
import { createLeetCodeRouter } from '../routes/leetcode.js';
import { createMentorsRouter } from '../routes/mentors.js';
import { createRegisterRouter } from '../routes/register.js';
import {
  LEETCODE_USERNAME_REGEX,
  LeetCodeService,
  type LeetCodeStats,
} from '../services/leetcodeService.js';
import { LocalDiskStorage } from '../storage/storageAdapter.js';
import { AppError } from '../utils/errors.js';
import { createLogger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class SandboxLeetCodeService extends LeetCodeService {
  override async getProfile(rawUsername: unknown): Promise<LeetCodeStats> {
    if (process.env.SANDBOX !== 'true') {
      throw new AppError('SERVER_ERROR', 503, 'Sandbox LeetCode stub requires SANDBOX=true.');
    }

    if (typeof rawUsername !== 'string') {
      throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
    }

    const username = rawUsername.trim();
    if (!LEETCODE_USERNAME_REGEX.test(username) || username.includes('..')) {
      throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
    }

    const lower = username.toLowerCase();
    if (lower === 'notfound') {
      throw new AppError('NOT_FOUND', 404, 'LeetCode profile not found.');
    }
    if (lower === 'flaky') {
      throw new AppError(
        'SERVER_ERROR',
        503,
        'Could not verify LeetCode profile right now. Please try again in a moment.',
      );
    }
    if (lower === 'slowuser') {
      await sleep(3000);
    }

    return {
      username,
      total: 42,
      easy: 25,
      medium: 14,
      hard: 3,
      lastSynced: new Date().toISOString(),
    };
  }
}

export interface SandboxInstance {
  app: express.Express;
  close: () => Promise<void>;
}

export async function createSandboxServer(options?: {
  port?: number;
  photoDir?: string;
}): Promise<SandboxInstance> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to start sandbox mode when NODE_ENV=production.');
  }

  process.env.SANDBOX = 'true';

  const mongod = await MongoMemoryServer.create();
  const memUrl = mongod.getUri();
  const client = new MongoClient(memUrl);
  await client.connect();

  const sandboxFieldMap: FieldMap = {
    ...DEFAULT_FIELD_MAP,
    confirmed: true,
  };

  const db = client.db(sandboxFieldMap.databaseName);
  const usersCol = db.collection(sandboxFieldMap.collections.users);

  const u = sandboxFieldMap.users;
  const m = sandboxFieldMap.mentees;

  // Seed two fake teachers and one fake non-teacher
  await usersCol.insertMany([
    {
      [u.idField]: 'T001',
      [u.nameField]: 'Dr. Sandbox Teacher',
      [u.departmentField]: 'Computer Science & Engineering',
      ...u.teacherFilter,
    },
    {
      [u.idField]: 'T002',
      [u.nameField]: 'Prof. Sandbox Mentor',
      [u.departmentField]: 'Information Science & Engineering',
      ...u.teacherFilter,
    },
    {
      [u.idField]: 'S001',
      [u.nameField]: 'Sandbox Student',
      [u.departmentField]: 'Computer Science & Engineering',
      role: 'student',
    },
  ]);

  // Seed shared "mentees" collection with one sample mentee for T001
  const menteesCol = getMenteesCollection(db, sandboxFieldMap);
  await menteesCol.createIndex(
    { [m.usn]: 1 },
    {
      unique: true,
      collation: { locale: 'en', strength: 2 },
      name: 'uniq_mentees_usn_ci',
    },
  );

  const now = new Date();
  await menteesCol.insertOne({
    [m.menteeId]: 'MNT-SANDBOX1',
    [m.fullName]: 'Existing Sandbox Mentee',
    [m.usn]: '0JS00XX000',
    [m.email]: '0js00xx000@jssateb.ac.in',
    [m.phone]: '9876543210',
    [m.profilePhoto]: 'photos/sandbox-seed.jpg',
    [m.address]: '123 Sandbox Lane, Bengaluru 560001',
    [m.department]: 'Computer Science & Engineering',
    [m.currentYear]: 3,
    [m.currentSemester]: 5,
    [m.backlogs]: 0,
    [m.leetcodeUsername]: 'sandbox_seed',
    [m.leetcodeStats]: { total: 10, easy: 6, medium: 3, hard: 1, last_synced: now },
    [m.mentorId]: 'T001',
    [m.status]: m.registeredStatusValue,
    [m.consent]: true,
    [m.consentAt]: now,
    [m.clientConsentAt]: now.toISOString(),
    [m.createdAt]: now,
    [m.updatedAt]: now,
    [m.registrationSource]: m.registrationSourceValue,
    [m.reference]: 'MR-SANDBOX0',
  });

  const sandboxEnv: ServerEnv = {
    port: options?.port ?? 4000,
    mongodbUrl: memUrl,
    database: sandboxFieldMap.databaseName,
    mongodbDnsServers: [],
    corsOrigins: ['http://localhost:5173'],
    trustProxy: false,
    mentorIdPattern: /^[A-Za-z0-9_-]{1,64}$/,
    leetcodeCacheTtlMinutes: 360,
    storageDriver: 'local',
    enableCron: false,
  };

  const photoDir =
    options?.photoDir ?? path.resolve(SERVER_ROOT, 'storage/sandbox-photos');
  const storage = new LocalDiskStorage(photoDir);
  const leetcodeService = new SandboxLeetCodeService({ ttlMinutes: 360 });
  const logger = createLogger();

  const app = createApp({
    env: sandboxEnv,
    db,
    fieldMap: sandboxFieldMap,
    logger,
    mountRoutes: ({ app: expressApp, mentorsLimiter, leetcodeLimiter, registerLimiter }) => {
      expressApp.use(
        '/api/mentors',
        mentorsLimiter,
        createMentorsRouter({
          db,
          mentorIdPattern: sandboxEnv.mentorIdPattern,
          fieldMap: sandboxFieldMap,
        }),
      );
      expressApp.use(
        '/api/leetcode',
        leetcodeLimiter,
        createLeetCodeRouter(leetcodeService),
      );
      expressApp.use(
        '/api/mentees',
        registerLimiter,
        createRegisterRouter({
          db,
          mentorIdPattern: sandboxEnv.mentorIdPattern,
          fieldMap: sandboxFieldMap,
          leetcodeService,
          storage,
        }),
      );
    },
  });

  return {
    app,
    close: async () => {
      await client.close();
      await mongod.stop();
    },
  };
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('ERROR: Refusing to start sandbox mode when NODE_ENV=production.');
    process.exit(1);
  }

  const sandbox = await createSandboxServer({ port: 4000 });
  const server = sandbox.app.listen(4000, () => {
    console.log('');
    console.log('===============================================================');
    console.log('  SANDBOX MODE: in-memory fake data, nothing is saved');
    console.log('  Listening on http://localhost:4000 (CORS: http://localhost:5173)');
    console.log('  Seeded teachers: T001 (Dr. Sandbox Teacher), T002');
    console.log('  Seeded shared "mentees" collection with duplicate USN: 1RV00XX000 (T001)');
    console.log('  LeetCode stubs: notfound (404), slowuser (3s), flaky (503)');
    console.log('===============================================================');
    console.log('');
  });

  const shutdown = async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await sandbox.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'Sandbox startup failed.');
    process.exit(1);
  });
}
