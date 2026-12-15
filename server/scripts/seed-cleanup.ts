import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, type Db } from 'mongodb';
import { loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { getMenteesCollection } from '../src/db/mongo.js';
import { formatFriendlyDbError } from './inspect-db.js';
import { isValidSeedMentorId, SEED_REGISTRATION_SOURCE } from './seed-test-mentees.js';

const __filename = fileURLToPath(import.meta.url);
const MAX_CLEANUP_DELETE = 50;

export interface CleanupCliArgs {
  mentorId?: string;
  confirm: boolean;
}

export function parseCleanupArgs(argv: string[]): CleanupCliArgs {
  const args: CleanupCliArgs = { confirm: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mentor' && argv[i + 1]) {
      if (args.mentorId !== undefined) throw new Error('Specify only one --mentor <user_id>.');
      args.mentorId = argv[++i];
    } else if (arg.startsWith('--mentor=')) {
      if (args.mentorId !== undefined) throw new Error('Specify only one --mentor <user_id>.');
      args.mentorId = arg.slice('--mentor='.length);
    } else if (arg === '--confirm') {
      args.confirm = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return args;
}

export async function runSeedCleanup(
  argv: string[],
  deps?: {
    db?: Db;
    adminUri?: string;
    database?: string;
    mentorIdPattern?: RegExp;
    fieldMap?: FieldMap;
    log?: (line: string) => void;
    errorLog?: (line: string) => void;
  },
): Promise<number> {
  const fieldMap = deps?.fieldMap ?? DEFAULT_FIELD_MAP;
  const log = deps?.log ?? ((line: string) => console.log(line));
  const errorLog = deps?.errorLog ?? ((line: string) => console.error(line));
  const mentorIdPattern = deps?.mentorIdPattern ?? /^[A-Za-z0-9_-]{1,64}$/;

  let args: CleanupCliArgs;
  try {
    args = parseCleanupArgs(argv);
  } catch (err) {
    errorLog(err instanceof Error ? err.message : 'Invalid arguments.');
    return 1;
  }

  if (!args.mentorId) {
    errorLog('--mentor <user_id> is required.');
    return 1;
  }

  const mentorId = args.mentorId.trim();
  if (!isValidSeedMentorId(mentorId, mentorIdPattern, fieldMap)) {
    errorLog('Invalid or reserved mentor ID.');
    return 1;
  }

  const adminUri = (deps?.adminUri ?? process.env.MONGODB_ADMIN_URI ?? '').trim();
  if (!adminUri && !deps?.db) {
    errorLog('ERROR: MONGODB_ADMIN_URI is not set in the shell environment.');
    errorLog('Set it in PowerShell using Read-Host so it is not saved in command history:');
    errorLog('  $env:MONGODB_ADMIN_URI = Read-Host "Enter MONGODB_ADMIN_URI"');
    return 1;
  }

  let databaseName = deps?.database;
  if (!databaseName) {
    try {
      const env = loadServerEnv();
      databaseName = env.database;
    } catch (err) {
      errorLog(err instanceof Error ? err.message : 'Missing DATABASE in server/.env.');
      return 1;
    }
  }

  let db = deps?.db;
  let client: MongoClient | null = null;
  if (!db) {
    client = new MongoClient(adminUri, { serverSelectionTimeoutMS: 8000 });
    try {
      await client.connect();
      db = client.db(databaseName);
    } catch (err) {
      await client.close().catch(() => {});
      errorLog(formatFriendlyDbError(err, { command: 'connect', collection: databaseName }));
      return 2;
    }
  }

  try {
    const col = getMenteesCollection(db, fieldMap);
    const collectionName = col.collectionName;

    const cols = await db
      .listCollections({ name: collectionName }, { nameOnly: true })
      .toArray();
    if (cols.length === 0) {
      errorLog(`Collection "${collectionName}" does not exist.`);
      return 1;
    }

    const filter = {
      [fieldMap.mentees.mentorId]: mentorId,
      [fieldMap.mentees.registrationSource]: SEED_REGISTRATION_SOURCE,
      is_test: true,
    };

    const [totalCount, matchCount] = await Promise.all([
      col.countDocuments(),
      col.countDocuments(filter),
    ]);

    if (matchCount === 0) {
      errorLog(`No seeded test documents found in collection "${collectionName}".`);
      return 1;
    }
    if (matchCount > MAX_CLEANUP_DELETE) {
      errorLog(
        `Refusing cleanup: ${matchCount} documents match in "${collectionName}" (exceeds safety limit of ${MAX_CLEANUP_DELETE}).`,
      );
      return 1;
    }

    if (!args.confirm) {
      log(`Collection: ${collectionName}`);
      log(`Total documents in collection: ${totalCount}`);
      log(`Matching seeded documents to delete: ${matchCount}`);
      log(`Confirm with: npm run db:seed-cleanup -- --mentor ${mentorId} --confirm`);
      return 0;
    }

    const result = await col.deleteMany(filter, { writeConcern: { w: 'majority' } });
    log(`Deleted ${result.deletedCount} seeded document(s) from collection ${collectionName}.`);
    return 0;
  } catch (err) {
    errorLog(formatFriendlyDbError(err, { command: 'deleteMany', collection: mentorId }));
    return 2;
  } finally {
    if (client) {
      await client.close().catch(() => {});
    }
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  runSeedCleanup(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
