import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, type Db } from 'mongodb';
import { loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { getMenteesCollection } from '../src/db/mongo.js';
import { listVerifiedTeacherIds } from '../src/services/mentorService.js';

const __filename = fileURLToPath(import.meta.url);

export interface DbFingerprint {
  usersCount: number;
  usersSha256: string;
  mentorCollectionsCount: number;
  totalMenteesCount: number;
}

export async function computeDbFingerprint(
  db: Db,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<DbFingerprint> {
  const usersCol = db.collection(fieldMap.collections.users);

  const [usersCount, userIds, teacherIds, cols] = await Promise.all([
    usersCol.countDocuments(),
    usersCol.find({}, { projection: { _id: 1 } }).toArray(),
    listVerifiedTeacherIds(db, fieldMap),
    db.listCollections({}, { nameOnly: true }).toArray(),
  ]);

  const sortedUserIds = userIds
    .map((d) => `${fieldMap.collections.users}:${String(d._id)}`)
    .sort();

  const usersSha256 = crypto
    .createHash('sha256')
    .update(sortedUserIds.join('\n'), 'utf8')
    .digest('hex');

  const existingSet = new Set(cols.map((c) => c.name));
  const menteesColName = fieldMap.collections.mentees;
  const totalMenteesCount = existingSet.has(menteesColName)
    ? await getMenteesCollection(db, fieldMap).countDocuments()
    : 0;

  return {
    usersCount,
    usersSha256,
    mentorCollectionsCount: existingSet.has(menteesColName) ? 1 : 0,
    totalMenteesCount,
  };
}

async function main() {
  const env = loadServerEnv();
  const client = new MongoClient(env.mongodbUrl, {
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: 8000,
  });

  try {
    await client.connect();
    const db = client.db(env.database);
    const fp = await computeDbFingerprint(db);
    console.log(`${DEFAULT_FIELD_MAP.collections.users}: ${fp.usersCount}`);
    console.log(`${DEFAULT_FIELD_MAP.collections.users}_sha256: ${fp.usersSha256}`);
    console.log(`mentor_collections: ${fp.mentorCollectionsCount}`);
    console.log(`total_mentees: ${fp.totalMenteesCount}`);
  } finally {
    await client.close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'db:fingerprint failed');
    process.exit(1);
  });
}
