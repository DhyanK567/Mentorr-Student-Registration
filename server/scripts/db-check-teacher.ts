import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, type Db } from 'mongodb';
import { loadServerEnv } from '../src/config/env.js';
import {
  buildUsersProjection,
  DEFAULT_FIELD_MAP,
  type FieldMap,
} from '../src/config/fieldMap.js';

const __filename = fileURLToPath(import.meta.url);

function parseIdArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--id' && argv[i + 1]) return argv[i + 1].trim();
    if (argv[i].startsWith('--id=')) return argv[i].slice('--id='.length).trim();
  }
  return '';
}

export async function checkTeacherRecord(
  db: Db,
  teacherId: string,
  mentorIdPattern: RegExp,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<{ status: 'FOUND' | 'NOT FOUND'; presentFields: string[] }> {
  if (!teacherId || !mentorIdPattern.test(teacherId)) {
    return { status: 'NOT FOUND', presentFields: [] };
  }

  const usersCol = db.collection(fieldMap.collections.users);
  const doc = await usersCol.findOne(
    { [fieldMap.users.idField]: teacherId, ...fieldMap.users.teacherFilter },
    { projection: buildUsersProjection(fieldMap) },
  );

  if (!doc) {
    return { status: 'NOT FOUND', presentFields: [] };
  }

  return {
    status: 'FOUND',
    presentFields: Object.keys(doc).sort(),
  };
}

async function main() {
  const teacherId = parseIdArg(process.argv.slice(2));
  if (!teacherId) {
    console.error('Usage: npm run db:check-teacher -- --id <TEACHER_ID>');
    process.exit(1);
  }

  const env = loadServerEnv();
  const client = new MongoClient(env.mongodbUrl, {
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: 8000,
  });

  try {
    await client.connect();
    const db = client.db(env.database);
    const result = await checkTeacherRecord(db, teacherId, env.mentorIdPattern);
    console.log(result.status);
    if (result.presentFields.length > 0) {
      console.log(`Projected fields present: ${result.presentFields.join(', ')}`);
    }
  } finally {
    await client.close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'db:check-teacher failed');
    process.exit(1);
  });
}
