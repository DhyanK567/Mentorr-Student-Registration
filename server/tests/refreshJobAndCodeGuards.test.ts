import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { runLeetCodeRefreshJob } from '../src/jobs/refreshLeetCode.js';
import { LeetCodeService } from '../src/services/leetcodeService.js';

const confirmedFieldMap: FieldMap = {
  ...DEFAULT_FIELD_MAP,
  confirmed: true,
};

describe('LeetCode refresh job across per-mentor collections & static security guards', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(DEFAULT_FIELD_MAP.databaseName);
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);
    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertMany([
      { user_id: 'T001', name: 'Teacher One', department: 'CSE', role: 'teacher' },
      { user_id: 'T002', name: 'Teacher Two', department: 'ISE', role: 'teacher' },
    ]);
  });

  beforeEach(async () => {
    await db.collection('mentees').drop().catch(() => {});
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  it('refuses to run refresh job while fieldMap.confirmed is false', async () => {
    const service = new LeetCodeService();
    await expect(
      runLeetCodeRefreshJob({
        db,
        leetcodeService: service,
        fieldMap: { ...DEFAULT_FIELD_MAP, confirmed: false },
        delayMs: 0,
      }),
    ).rejects.toThrow(/field mapping not confirmed/);
  });

  it('updates ONLY marked mentees across mentor collections and ONLY leetcode_stats + updated_at', async () => {
    const staleDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const freshDate = new Date();

    await db.collection('mentees').insertMany([
      {
        mentee_id: 'MNT-MARKED1',
        mentor_id: 'T001',
        full_name: 'Marked Stale',
        usn: '1RV23CS101',
        leetcode_username: 'ananya_rao',
        leetcode_stats: { total: 10, easy: 5, medium: 4, hard: 1, last_synced: staleDate },
        registration_source: 'qr-registration-app',
        updated_at: staleDate,
      },
      {
        mentee_id: 'MNT-UNMARKED',
        mentor_id: 'T001',
        full_name: 'Legacy Unmarked',
        usn: '1RV23CS102',
        leetcode_username: 'legacy_user',
        leetcode_stats: { total: 5, easy: 5, medium: 0, hard: 0, last_synced: staleDate },
        updated_at: staleDate,
      },
      {
        mentee_id: 'MNT-FRESH',
        mentor_id: 'T002',
        full_name: 'Marked Fresh',
        usn: '1RV23CS103',
        leetcode_username: 'fresh_user',
        leetcode_stats: { total: 20, easy: 10, medium: 8, hard: 2, last_synced: freshDate },
        registration_source: 'qr-registration-app',
        updated_at: freshDate,
      },
    ]);

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            matchedUser: {
              username: 'ananya_rao',
              submitStatsGlobal: {
                acSubmissionNum: [
                  { difficulty: 'All', count: 99 },
                  { difficulty: 'Easy', count: 50 },
                  { difficulty: 'Medium', count: 40 },
                  { difficulty: 'Hard', count: 9 },
                ],
              },
            },
          },
        }),
        { status: 200 },
      ),
    );

    const service = new LeetCodeService({ fetchImpl: fetchMock as typeof fetch });
    const result = await runLeetCodeRefreshJob({
      db,
      leetcodeService: service,
      fieldMap: confirmedFieldMap,
      delayMs: 0,
    });

    expect(result).toEqual({ processed: 1, updated: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const marked = await db.collection('mentees').findOne({ mentee_id: 'MNT-MARKED1' });
    expect(marked?.leetcode_stats.total).toBe(99);
    expect(marked?.full_name).toBe('Marked Stale');
    expect(marked?.usn).toBe('1RV23CS101');

    const unmarked = await db.collection('mentees').findOne({ mentee_id: 'MNT-UNMARKED' });
    expect(unmarked?.leetcode_stats.total).toBe(5);

    const usersDocs = await db.collection('users').find({}).toArray();
    expect(usersDocs).toHaveLength(2);
    expect(usersDocs.every((u) => u.leetcode_stats === undefined)).toBe(true);
  });

  it('static guard: no createCollection/createIndex/drop/delete, no dynamic db.collection, and no .env writes', () => {
    const serverRoot = process.cwd();
    const srcRoot = path.resolve(serverRoot, 'src');

    function collectTsFiles(dir: string, skipSandbox = false): string[] {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (skipSandbox && entry.name === 'sandbox') continue;
          if (entry.name === 'node_modules' || entry.name === 'dist') continue;
          out.push(...collectTsFiles(full, skipSandbox));
        } else if (entry.name.endsWith('.ts')) {
          out.push(full);
        }
      }
      return out;
    }

    // 1. Running server/src (excluding sandbox) never calls createCollection, createIndex, drop, delete, or users writes
    const runningSrcFiles = collectTsFiles(srcRoot, true);

    for (const file of runningSrcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/\bcreateCollection\s*\(/);
      expect(content).not.toMatch(/\bcreateIndex\s*\(/);
      expect(content).not.toMatch(/\.drop\s*\(/);
      expect(content).not.toMatch(/\.(deleteOne|deleteMany)\s*\(/);
      expect(content).not.toMatch(/usersCol\.(insert|update|delete)/);

      // 2. db.collection(...) in src/ only targets fieldMap.collections.users or fieldMap.collections.mentees
      const calls = Array.from(content.matchAll(/\bdb\.collection\s*\(([^)]+)\)/g));
      for (const match of calls) {
        const arg = match[1].trim();
        expect(arg).toMatch(/fieldMap\.collections\.(users|mentees)/);
      }
    }

    // 3. No code in src/ or scripts/ writes, copies, or deletes any .env file
    const allSrcAndScripts = [
      ...collectTsFiles(srcRoot, false),
      ...collectTsFiles(path.resolve(serverRoot, 'scripts'), false),
    ];
    for (const file of allSrcAndScripts) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/(writeFile|copyFile|unlink|rm)\w*\([^)]*\.env/);
    }
  });
});
