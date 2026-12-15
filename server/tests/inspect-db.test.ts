import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { formatFriendlyDbError, inspectDatabase } from '../scripts/inspect-db.js';

describe('Phase 0 read-only inspect-db script', () => {
  let mongod: MongoMemoryServer;
  let url: string;
  let reportPath: string;

  const fakeTeachers = [
    {
      _id: new ObjectId(),
      user_id: 'T101',
      name: 'Dr. Aarav Kulkarni',
      email: 'aarav.kulkarni@college.edu',
      phone: '9876543210',
      passwordHash: '$2b$10$FakeBcryptHashValue1234567890abcdef',
      role: 'teacher',
      department: 'Computer Science & Engineering',
    },
    {
      _id: new ObjectId(),
      user_id: 'T102',
      name: 'Prof. Sneha Nair',
      email: 'sneha.nair@college.edu',
      phone: '9876543211',
      passwordHash: '$2b$10$AnotherFakeHashValue0987654321zyxwvu',
      role: 'teacher',
      department: 'Information Science & Engineering',
    },
  ];

  const fakeMentee = {
    _id: new ObjectId(),
    full_name: 'Rohan Deshmukh',
    usn: '1RV23CS001',
    email: 'rohan.d@student.edu',
    phone: '9123456780',
    mentor_id: 'T101',
    department: 'Computer Science & Engineering',
    current_year: 3,
    current_semester: 5,
    status: 'active',
  };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    url = mongod.getUri();
    const client = new MongoClient(url);
    await client.connect();
    const db = client.db(DEFAULT_FIELD_MAP.databaseName);
    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertMany(fakeTeachers);
    await db.collection('T101').insertOne(fakeMentee);
    await db.collection('legacy_misc').insertOne({ ok: true });
    await client.close();

    reportPath = path.join(os.tmpdir(), `phase0-report-test-${Date.now()}.txt`);
  });

  afterAll(async () => {
    if (fs.existsSync(reportPath)) {
      fs.unlinkSync(reportPath);
    }
    await mongod.stop();
  });

  it('prints teacher schema, per-mentor collection counts, and zero PII/ObjectIds/secret patterns', async () => {
    const output = await inspectDatabase({
      url,
      database: DEFAULT_FIELD_MAP.databaseName,
      reportPath,
    });

    expect(fs.existsSync(reportPath)).toBe(true);
    expect(fs.readFileSync(reportPath, 'utf8')).toBe(output);
    expect(output).toContain('Date: ');
    expect(output.trimEnd().endsWith('No document values were printed.')).toBe(true);

    // Allowlisted low-cardinality field distinct values appear
    expect(output).toMatch(/- role: string .*distinct \(1\): \[teacher\]/);

    // Per-mentor collection count & non-teacher collection name appear
    expect(output).toContain('- T101: 1 document(s)');
    expect(output).toContain('- legacy_misc');

    // Secret-like field prints only field name and type
    const passwordLine = output
      .split('\n')
      .find((l) => l.includes('- passwordHash:'));
    expect(passwordLine).toBe('  - passwordHash: string');

    // No fake personal values or ObjectIds appear anywhere in the output
    for (const teacher of fakeTeachers) {
      expect(output).not.toContain(teacher._id.toHexString());
      expect(output).not.toContain(teacher.name);
      expect(output).not.toContain(teacher.email);
      expect(output).not.toContain(teacher.phone);
      expect(output).not.toContain(teacher.passwordHash);
    }
    expect(output).not.toContain(fakeMentee._id.toHexString());
    expect(output).not.toContain(fakeMentee.full_name);
    expect(output).not.toContain(fakeMentee.usn);
    expect(output).not.toMatch(/\b[0-9a-f]{24}\b/i);
  });

  it('produces friendly diagnostics without leaking URL, host, or credentials', () => {
    const srvMsg = formatFriendlyDbError(
      new Error('querySrv ECONNREFUSED _mongodb._tcp.mentorcluster.vqkkyyg.mongodb.net'),
      { command: 'connect', collection: 'mentor' },
    );
    expect(srvMsg).toContain('MONGODB_DNS_SERVERS');
    expect(srvMsg).not.toContain('mentorcluster.vqkkyyg.mongodb.net');
  });
});
