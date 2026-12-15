import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import request from 'supertest';
import { createSandboxServer, type SandboxInstance } from '../src/sandbox/startSandbox.js';

describe('Local sandbox mode safety, shared mentees seeding, and stubs', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSandbox = process.env.SANDBOX;
  let sandbox: SandboxInstance | null = null;
  let photoDir = '';

  beforeAll(async () => {
    photoDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mentorr-sandbox-photos-'));
  });

  afterEach(async () => {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.SANDBOX = originalSandbox;
  });

  afterAll(async () => {
    if (sandbox) {
      await sandbox.close();
    }
    if (photoDir) {
      await fs.promises.rm(photoDir, { recursive: true, force: true });
    }
  });

  it('refuses to start when NODE_ENV=production', async () => {
    process.env.NODE_ENV = 'production';
    await expect(createSandboxServer({ photoDir })).rejects.toThrow(
      /Refusing to start sandbox mode when NODE_ENV=production/,
    );
  });

  it('real server entry and non-sandbox src files never import the sandbox module', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'sandbox') continue;
          walk(full);
        } else if (entry.name.endsWith('.ts')) {
          files.push(full);
        }
      }
    }
    walk(srcRoot);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/sandbox/i);
    }
  });

  it('starts without server/.env, seeds shared mentees with 0JS00XX000, and inserts T002 into mentees', async () => {
    process.env.NODE_ENV = 'test';
    sandbox = await createSandboxServer({ photoDir });

    const mentorRes = await request(sandbox.app).get('/api/mentors/T001');
    expect(mentorRes.status).toBe(200);
    expect(mentorRes.body).toEqual({
      id: 'T001',
      name: 'Dr. Sandbox Teacher',
      department: 'Computer Science & Engineering',
    });

    const nonTeacherRes = await request(sandbox.app).get('/api/mentors/S001');
    expect(nonTeacherRes.status).toBe(404);

    const lcOk = await request(sandbox.app).get('/api/leetcode/ananya_rao');
    expect(lcOk.status).toBe(200);
    expect(lcOk.body.total).toBe(42);

    const lcNotFound = await request(sandbox.app).get('/api/leetcode/notfound');
    expect(lcNotFound.status).toBe(404);

    const lcFlaky = await request(sandbox.app).get('/api/leetcode/flaky');
    expect(lcFlaky.status).toBe(503);

    // Duplicate USN 0JS00XX000 in T001 returns 409
    const jpeg = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 10, b: 10 } },
    })
      .jpeg()
      .toBuffer();

    const dupRes = await request(sandbox.app)
      .post('/api/mentees/register')
      .field('mentorId', 'T001')
      .field('fullName', 'Duplicate Check')
      .field('usn', '0JS00XX000')
      .field('email', '0js00xx000@jssateb.ac.in')
      .field('phone', '9876543210')
      .field('address', '10 Main Street, Bengaluru')
      .field('department', 'Computer Science & Engineering')
      .field('currentYear', '3')
      .field('currentSemester', '5')
      .field('backlogs', '0')
      .field('leetcodeUsername', 'ananya_rao')
      .field('consent', 'true')
      .field('consentAt', '2026-12-14T10:00:00.000Z')
      .attach('photo', jpeg, 'avatar.jpg');
    expect(dupRes.status).toBe(409);

    // New registration under T002 implicitly creates collection "T002"
    const t2Res = await request(sandbox.app)
      .post('/api/mentees/register')
      .field('mentorId', 'T002')
      .field('fullName', 'New Mentee')
      .field('usn', '1JS24IS777')
      .field('email', '1js24is777@jssateb.ac.in')
      .field('phone', '9876543210')
      .field('address', '10 Main Street, Bengaluru')
      .field('department', 'Information Science & Engineering')
      .field('currentYear', '2')
      .field('currentSemester', '3')
      .field('backlogs', '0')
      .field('leetcodeUsername', 'ananya_rao')
      .field('consent', 'true')
      .field('consentAt', '2026-12-14T10:00:00.000Z')
      .attach('photo', jpeg, 'avatar.jpg');
    expect(t2Res.status).toBe(201);
  });
});
