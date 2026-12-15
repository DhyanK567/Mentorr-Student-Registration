import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkMongoUriShape,
  isDisallowedDbName,
  loadServerEnv,
} from '../src/config/env.js';
import { mapDoctorAuthError, mapDoctorDriverError } from '../scripts/db-doctor.js';

function makeTestUri(scheme: string, creds: string, host: string, pathAndQuery: string): string {
  return `${scheme}://${creds}@${host}${pathAndQuery}`;
}

describe('URL shape checker, env loader, and db-doctor error mappers (no network)', () => {
  it('accepts valid mongodb+srv and mongodb URLs with /mentor or omitted db path', () => {
    expect(
      checkMongoUriShape(
        makeTestUri('mongodb+srv', 'app_user:encodedPass123', 'cluster0.example.mongodb.net', '/mentor?retryWrites=true&w=majority'),
      ),
    ).toEqual({
      ok: true,
      scheme: 'mongodb+srv',
      hosts: ['cluster0.example.mongodb.net'],
      errors: [],
    });

    expect(
      checkMongoUriShape(
        makeTestUri('mongodb+srv', 'app_user:encodedPass123', 'cluster0.example.mongodb.net', '/?retryWrites=true&w=majority'),
      ),
    ).toEqual({
      ok: true,
      scheme: 'mongodb+srv',
      hosts: ['cluster0.example.mongodb.net'],
      errors: [],
    });

    expect(
      checkMongoUriShape(makeTestUri('mongodb', 'app_user:pass123', 'host1:27017,host2:27017', '/mentor')),
    ).toEqual({
      ok: true,
      scheme: 'mongodb',
      hosts: ['host1:27017', 'host2:27017'],
      errors: [],
    });
  });

  it('rejects angle brackets, spaces, quotes, wrong scheme, wrong db path, and unencoded @ in password', () => {
    const brackets = checkMongoUriShape(
      makeTestUri('mongodb+srv', 'user:<db_password>', 'cluster0.example.mongodb.net', '/mentor'),
    );
    expect(brackets.ok).toBe(false);
    expect(brackets.errors.some((e) => e.includes('angle brackets'))).toBe(true);

    const extraAt = checkMongoUriShape(
      makeTestUri('mongodb+srv', 'user:p@ssword', 'cluster0.example.mongodb.net', '/mentor'),
    );
    expect(extraAt.ok).toBe(false);
    expect(extraAt.errors.some((e) => e.includes('URL-encode'))).toBe(true);

    const wrongDb = checkMongoUriShape(
      makeTestUri('mongodb+srv', 'user:pass', 'cluster0.example.mongodb.net', '/otherdb'),
    );
    expect(wrongDb.ok).toBe(false);
    expect(wrongDb.errors.some((e) => e.includes('/mentor'))).toBe(true);

    const quoted = checkMongoUriShape(
      `"${makeTestUri('mongodb+srv', 'user:pass', 'cluster0.example.mongodb.net', '/mentor')}"`,
    );
    expect(quoted.ok).toBe(false);
    expect(quoted.errors.some((e) => e.includes('quotes'))).toBe(true);
  });

  it('maps driver and authorization errors cleanly without leaking secrets', () => {
    const authErr = mapDoctorDriverError(new Error('bad auth : Authentication failed.'));
    expect(authErr).toContain('menteeRegistrationRole');

    const timeoutErr = mapDoctorDriverError(new Error('ServerSelectionTimeoutError: timed out'));
    expect(timeoutErr).toContain('IP allowlist');

    const cmdAuthErr = mapDoctorAuthError(
      new Error('not authorized on mentor to execute command'),
      'find',
      'users',
    );
    expect(cmdAuthErr).toContain('"find"');
    expect(cmdAuthErr).toContain('"users"');
  });

  it('rejects denylisted DATABASE names, fieldMap mismatch, and prints rename hint for old env names', () => {
    for (const bad of ['admin', 'local', 'config', 'sample_mflix', 'sample_data']) {
      expect(isDisallowedDbName(bad)).toBe(true);
    }
    expect(isDisallowedDbName('mentor')).toBe(false);

    const tmpEnv = path.join(os.tmpdir(), `mentorr-test-env-${Date.now()}`);
    try {
      // Old names present while new names missing -> NAME-only rename hint, no secret values
      fs.writeFileSync(
        tmpEnv,
        `MONGODB_URI=${makeTestUri('mongodb+srv', 'u:secretpass', 'cluster0.example.mongodb.net', '/mentor')}\nMONGODB_DB=mentor\n`,
        'utf8',
      );
      let renameMsg = '';
      try {
        loadServerEnv(tmpEnv, 'mentor');
      } catch (err) {
        renameMsg = err instanceof Error ? err.message : '';
      }
      expect(renameMsg).toContain('MONGODB_URL');
      expect(renameMsg).toContain('DATABASE');
      expect(renameMsg).toContain('rename MONGODB_URI to MONGODB_URL and MONGODB_DB to DATABASE in server/.env');
      expect(renameMsg).not.toContain('secretpass');

      // Denylisted sample_ database
      fs.writeFileSync(
        tmpEnv,
        `MONGODB_URL=${makeTestUri('mongodb+srv', 'u:p', 'cluster0.example.mongodb.net', '/sample_test')}\nDATABASE=sample_test\n`,
        'utf8',
      );
      expect(() => loadServerEnv(tmpEnv, 'sample_test')).toThrow(/sample_/);

      // Mismatch with fieldMap.databaseName
      fs.writeFileSync(
        tmpEnv,
        `MONGODB_URL=${makeTestUri('mongodb+srv', 'u:p', 'cluster0.example.mongodb.net', '/otherdb')}\nDATABASE=otherdb\n`,
        'utf8',
      );
      expect(() => loadServerEnv(tmpEnv, 'mentor')).toThrow(/fieldMap\.databaseName/);
    } finally {
      if (fs.existsSync(tmpEnv)) fs.unlinkSync(tmpEnv);
    }
  });
});
