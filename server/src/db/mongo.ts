import { MongoClient, type Collection, type Db, type Document } from 'mongodb';
import type { ServerEnv } from '../config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../config/fieldMap.js';
import { sanitizeErrorMessage } from '../utils/errors.js';

let sharedClient: MongoClient | null = null;
let sharedDb: Db | null = null;

/**
 * Verifies with listCollections({ nameOnly: true }) that the database name matches
 * fieldMap.databaseName and that the teacher collection already exists.
 * Per-mentor mentee collections are created implicitly on first insert and are NOT required at startup.
 */
export async function verifyRequiredCollections(
  db: Db,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<void> {
  if (db.databaseName !== fieldMap.databaseName) {
    throw new Error(
      `Invalid database name "${db.databaseName}". Expected "${fieldMap.databaseName}".`,
    );
  }

  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const names = new Set(collections.map((c) => c.name));

  const teacherCollection = fieldMap.collections.users;
  if (!names.has(teacherCollection)) {
    throw new Error(
      `Required teacher collection "${teacherCollection}" does not exist in database "${fieldMap.databaseName}". Refusing to start without creating collections.`,
    );
  }
}

/**
 * Connects the single shared MongoClient (maxPoolSize: 10, serverSelectionTimeoutMS: 8000)
 * and verifies that the configured teacher collection exists.
 */
export async function connectMongo(
  env: Pick<ServerEnv, 'mongodbUrl' | 'database'>,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<Db> {
  if (env.database !== fieldMap.databaseName) {
    throw new Error(
      `DATABASE must be "${fieldMap.databaseName}", got "${env.database}".`,
    );
  }

  if (sharedClient && sharedDb) {
    return sharedDb;
  }

  const client = new MongoClient(env.mongodbUrl, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8000,
  });

  try {
    await client.connect();
    const db = client.db(env.database);
    await verifyRequiredCollections(db, fieldMap);
    sharedClient = client;
    sharedDb = db;
    return db;
  } catch (err) {
    await client.close().catch(() => {});
    throw new Error(sanitizeErrorMessage(err, 'MongoDB connection failed.'));
  }
}

export function getDb(): Db {
  if (!sharedDb) {
    throw new Error('MongoDB is not connected. Call connectMongo() at startup first.');
  }
  return sharedDb;
}

export function getMenteesCollection(
  db: Db,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Collection<Document> {
  return db.collection(fieldMap.collections.mentees);
}

/**
 * Repository query helper for future authenticated teacher dashboard endpoints.
 * Expects verifiedTeacherId from an authenticated teacher session/token, never raw client input.
 */
export async function findMenteesByMentorId(
  db: Db,
  verifiedTeacherId: string,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<Document[]> {
  return getMenteesCollection(db, fieldMap)
    .find({ [fieldMap.mentees.mentorId]: verifiedTeacherId })
    .toArray();
}

export async function closeMongo(): Promise<void> {
  if (sharedClient) {
    const client = sharedClient;
    sharedClient = null;
    sharedDb = null;
    await client.close();
  }
}
