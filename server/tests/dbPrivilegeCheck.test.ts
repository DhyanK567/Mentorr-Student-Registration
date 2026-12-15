import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import {
  classifyMongoOperationError,
  EXPECTED_APP_USER,
  inspectConnectionIdentity,
  runDetailedPrivilegeCheck,
} from '../scripts/db-privilege-check.js';

function makeAuthError(): Error & { code: number } {
  const err = new Error('not authorized on mentor to execute command') as Error & { code: number };
  err.code = 13;
  return err;
}

describe('db-privilege-check diagnostics (mocked & MongoMemoryServer)', () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    await client.connect();
    db = client.db(DEFAULT_FIELD_MAP.databaseName);
    await db.createCollection(DEFAULT_FIELD_MAP.collections.users);
    await db.collection(DEFAULT_FIELD_MAP.collections.users).insertOne({
      user_id: '1',
      name: 'Teacher One',
      department: 'Computer Science & Engineering',
      role: 'teacher',
    });
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  it('classifies OPERATION_DENIED vs UNEXPECTED_ERROR accurately', () => {
    expect(classifyMongoOperationError(makeAuthError())).toEqual({
      outcome: 'OPERATION_DENIED',
      errorCode: 13,
      detail: 'Authorization denied (code 13).',
    });

    const atlasAuthErr = new Error(
      'user is not allowed to do action [remove] on [mentor.users]',
    ) as Error & { code: number };
    atlasAuthErr.code = 8000;
    expect(classifyMongoOperationError(atlasAuthErr)).toEqual({
      outcome: 'OPERATION_DENIED',
      errorCode: 8000,
      detail: 'Authorization denied (code 8000).',
    });

    const netErr = new Error('ServerSelectionTimeoutError: timed out');
    expect(classifyMongoOperationError(netErr).outcome).toBe('UNEXPECTED_ERROR');
  });

  it('inspects connectionStatus, verifies mentee_registration_app, and reports roles & privileges without secrets', async () => {
    const mockDb = {
      admin: () => ({
        command: async () => ({
          authInfo: {
            authenticatedUsers: [{ user: EXPECTED_APP_USER, db: 'admin' }],
            authenticatedUserRoles: [{ role: 'menteeRegistrationRole', db: 'admin' }],
            authenticatedUserPrivileges: [
              { resource: { db: 'mentor', collection: 'users' }, actions: ['find'] },
              { resource: { db: 'mentor', collection: 'mentees' }, actions: ['find', 'insert', 'update'] },
            ],
          },
        }),
      }),
    } as unknown as Db;

    const identity = await inspectConnectionIdentity(mockDb);
    expect(identity.available).toBe(true);
    expect(identity.expectedUserMatched).toBe(true);
    expect(identity.authenticatedUsers).toEqual([{ user: 'mentee_registration_app', db: 'admin' }]);
    expect(identity.assignedRoles).toEqual([{ role: 'menteeRegistrationRole', db: 'admin' }]);
    expect(identity.effectivePrivilegesAvailable).toBe(true);
    expect(identity.effectivePrivileges).toEqual([
      { resource: 'mentor.users', actions: ['find'] },
      { resource: 'mentor.mentees', actions: ['find', 'insert', 'update'] },
    ]);
  });

  it('warns when authenticated user is not mentee_registration_app or temp insert is OPERATION_DENIED', async () => {
    const mockDb = {
      admin: () => ({
        command: async () => ({
          authInfo: {
            authenticatedUsers: [{ user: 'other_user', db: 'admin' }],
            authenticatedUserRoles: [{ role: 'menteeRegistrationRole', db: 'admin' }],
          },
        }),
      }),
      collection: (name: string) => {
        if (name === 'users') {
          return {
            updateOne: async () => {
              throw makeAuthError();
            },
            deleteOne: async () => {
              throw makeAuthError();
            },
          };
        }
        return {
          insertOne: async () => {
            throw makeAuthError();
          },
          updateOne: async () => {
            throw makeAuthError();
          },
          deleteOne: async () => {
            throw makeAuthError();
          },
          drop: async () => true,
        };
      },
    } as unknown as Db;

    const res = await runDetailedPrivilegeCheck(mockDb);
    expect(res.passed).toBe(true);
    expect(res.identity.expectedUserMatched).toBe(false);
    expect(res.usersUpdateCheck.outcome).toBe('OPERATION_DENIED');
    expect(res.usersDeleteCheck.outcome).toBe('OPERATION_DENIED');
    expect(res.tempInsertCheck.outcome).toBe('OPERATION_DENIED');
    expect(res.warnings.some((w) => w.includes('mentee_registration_app'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('per-mentor/dynamic collection'))).toBe(true);
  });

  it('distinguishes acknowledged=false and unexpected errors without assuming database-wide write', async () => {
    const mockDb = {
      admin: () => ({
        command: async () => ({
          authInfo: {
            authenticatedUsers: [{ user: EXPECTED_APP_USER, db: 'admin' }],
            authenticatedUserRoles: [{ role: 'menteeRegistrationRole', db: 'admin' }],
          },
        }),
      }),
      collection: () => ({
        updateOne: async () => ({ acknowledged: false, matchedCount: 0, modifiedCount: 0 }),
        deleteOne: async () => {
          throw new Error('socket hang up');
        },
        insertOne: async () => ({ acknowledged: true }),
        drop: async () => true,
      }),
    } as unknown as Db;

    const res = await runDetailedPrivilegeCheck(mockDb);
    expect(res.passed).toBe(false);
    expect(res.usersUpdateCheck.outcome).toBe('UNEXPECTED_ERROR');
    expect(res.usersDeleteCheck.outcome).toBe('UNEXPECTED_ERROR');
    expect(res.tempInsertCheck.outcome).toBe('OPERATION_ALLOWED');
    expect(res.warnings.join('\n')).not.toContain('every collection in the database');
  });

  it('uses an isolated temporary collection, cleans it up, and preserves existing users/teacher docs', async () => {
    const beforeUsers = await db.collection('users').find({}).toArray();
    const res = await runDetailedPrivilegeCheck(db);

    expect(res.tempInsertCheck.outcome).toBe('OPERATION_ALLOWED');
    expect(res.tempUpdateCheck.outcome).toBe('OPERATION_ALLOWED');
    expect(res.tempDeleteCheck.outcome).toBe('OPERATION_ALLOWED');
    expect(res.tempDeleteCheck.deletedCount).toBe(1);
    expect(res.tempCleanupStatus).toContain(`dropped ${res.tempCollectionName}`);

    const cols = await db.listCollections({ name: res.tempCollectionName }, { nameOnly: true }).toArray();
    expect(cols).toHaveLength(0);

    const afterUsers = await db.collection('users').find({}).toArray();
    expect(afterUsers).toEqual(beforeUsers);
  });
});
