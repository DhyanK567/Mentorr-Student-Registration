import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from 'mongodb';
import { loadServerEnv, type ServerEnv } from '../src/config/env.js';
import {
  ALLOWED_DEPARTMENTS,
  DEFAULT_FIELD_MAP,
  type FieldMap,
} from '../src/config/fieldMap.js';
import { closeMongo, connectMongo, getMenteesCollection } from '../src/db/mongo.js';
import { findVerifiedMentor } from '../src/services/mentorService.js';
import { formatFriendlyDbError } from './inspect-db.js';

const __filename = fileURLToPath(import.meta.url);

export const SEED_REGISTRATION_SOURCE = 'seed-test-data';
const DEFAULT_SEED_COUNT = 5;
const MAX_SEED_COUNT = 20;
const MAX_DOC_BYTES = 16 * 1024;
const MAX_TOP_LEVEL_FIELDS = 50;
const MAX_NESTING_DEPTH = 4;
const RESERVED_MENTOR_IDS = new Set(['users', 'mentees', 'admin', 'local', 'config']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface SeedCliArgs {
  mentorId?: string;
  count: number;
  docsFile?: string;
  allowNonempty: boolean;
  provisional: boolean;
  confirm: boolean;
}

export function parseSeedArgs(argv: string[]): SeedCliArgs {
  const args: SeedCliArgs = {
    count: DEFAULT_SEED_COUNT,
    allowNonempty: false,
    provisional: false,
    confirm: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mentor' && argv[i + 1]) {
      if (args.mentorId !== undefined) throw new Error('Specify only one --mentor <user_id>.');
      args.mentorId = argv[++i];
    } else if (arg.startsWith('--mentor=')) {
      if (args.mentorId !== undefined) throw new Error('Specify only one --mentor <user_id>.');
      args.mentorId = arg.slice('--mentor='.length);
    } else if (arg === '--count' && argv[i + 1]) {
      const raw = argv[++i];
      if (!/^\d+$/.test(raw)) throw new Error('--count must be an integer between 1 and 20.');
      args.count = Number(raw);
    } else if (arg.startsWith('--count=')) {
      const raw = arg.slice('--count='.length);
      if (!/^\d+$/.test(raw)) throw new Error('--count must be an integer between 1 and 20.');
      args.count = Number(raw);
    } else if (arg === '--docs-file' && argv[i + 1]) {
      args.docsFile = argv[++i];
    } else if (arg.startsWith('--docs-file=')) {
      args.docsFile = arg.slice('--docs-file='.length);
    } else if (arg === '--allow-nonempty') {
      args.allowNonempty = true;
    } else if (arg === '--provisional') {
      args.provisional = true;
    } else if (arg === '--confirm') {
      args.confirm = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return args;
}

export function isValidSeedMentorId(
  mentorId: string,
  pattern: RegExp,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): boolean {
  const lower = mentorId.toLowerCase();
  return (
    Boolean(mentorId) &&
    !mentorId.includes(',') &&
    pattern.test(mentorId) &&
    !RESERVED_MENTOR_IDS.has(lower) &&
    lower !== fieldMap.collections.users.toLowerCase() &&
    lower !== fieldMap.collections.mentees.toLowerCase() &&
    !lower.startsWith('system.') &&
    !mentorId.includes('$') &&
    !mentorId.includes('.') &&
    !mentorId.includes('\0')
  );
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateJsonNode(node: unknown, depth: number): void {
  if (depth > MAX_NESTING_DEPTH) {
    throw new Error(`--docs-file nesting depth exceeds maximum of ${MAX_NESTING_DEPTH} levels.`);
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      if (isPlainObject(item) || Array.isArray(item)) {
        validateJsonNode(item, depth + 1);
      }
    }
    return;
  }
  if (isPlainObject(node)) {
    for (const key of Object.getOwnPropertyNames(node)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`--docs-file contains forbidden key "${key}".`);
      }
      if (key === '_id') {
        throw new Error('--docs-file must not contain "_id".');
      }
      if (key.startsWith('$')) {
        throw new Error(`--docs-file contains key starting with "$": "${key}".`);
      }
      if (key.includes('.')) {
        throw new Error(`--docs-file contains dotted key: "${key}".`);
      }
      const child = node[key];
      if (isPlainObject(child) || Array.isArray(child)) {
        validateJsonNode(child, depth + 1);
      }
    }
  }
}

export function loadAndValidateDocsFile(
  filePath: string,
  verifiedTeacherId: string,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Record<string, unknown>[] {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`--docs-file not found: ${filePath}`);
  }

  const rawText = fs.readFileSync(resolved, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('--docs-file is not valid JSON.');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('--docs-file must contain a JSON array of 1 to 20 objects.');
  }
  if (parsed.length < 1 || parsed.length > MAX_SEED_COUNT) {
    throw new Error(`--docs-file must contain between 1 and ${MAX_SEED_COUNT} objects.`);
  }

  const mentorIdField = fieldMap.mentees.mentorId;
  const regSourceField = fieldMap.mentees.registrationSource;

  return parsed.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new Error(`--docs-file item at index ${idx} must be a JSON object.`);
    }
    if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_DOC_BYTES) {
      throw new Error(`--docs-file item at index ${idx} exceeds 16 KB.`);
    }
    if (Object.getOwnPropertyNames(item).length > MAX_TOP_LEVEL_FIELDS) {
      throw new Error(
        `--docs-file item at index ${idx} exceeds ${MAX_TOP_LEVEL_FIELDS} top-level fields.`,
      );
    }
    validateJsonNode(item, 1);

    if (Object.prototype.hasOwnProperty.call(item, mentorIdField)) {
      if (String(item[mentorIdField]) !== verifiedTeacherId) {
        throw new Error(
          `--docs-file item at index ${idx} has "${mentorIdField}" not matching the verified teacher user_id.`,
        );
      }
    }

    return {
      ...item,
      [regSourceField]: SEED_REGISTRATION_SOURCE,
      is_test: true,
    };
  });
}

export function buildGeneratedSeedDocs(
  count: number,
  verifiedTeacherId: string,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Record<string, unknown>[] {
  const m = fieldMap.mentees;
  const now = new Date();
  const docs: Record<string, unknown>[] = [];

  for (let i = 0; i < count; i += 1) {
    const num = i + 1;
    const nn = String(num).padStart(2, '0');
    const alphaCode = `${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
    const dept = ALLOWED_DEPARTMENTS[i % ALLOWED_DEPARTMENTS.length];
    const mappedDept = fieldMap.departmentMap[dept] ?? dept;
    const year = (i % 4) + 1;
    const semester = (year - 1) * 2 + (i % 2 === 0 ? 1 : 2);
    const backlogs = i % 4;
    const easy = 10 + i * 2;
    const medium = 5 + i;
    const hard = 1 + (i % 3);
    const total = easy + medium + hard;

    const testUsn = `0JS00TS${String(num).padStart(3, '0')}`;
    docs.push({
      [m.menteeId]: `MNT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      [m.fullName]: `Test Student ${alphaCode}`,
      [m.usn]: testUsn,
      [m.email]: `${testUsn.toLowerCase()}@jssateb.ac.in`,
      [m.phone]: `90000000${nn}`,
      [m.profilePhoto]: 'test-data/placeholder.png',
      [m.address]: `${nn} Test Street, Test City, Test State 000000`,
      [m.department]: mappedDept,
      [m.currentYear]: year,
      [m.currentSemester]: semester,
      [m.backlogs]: backlogs,
      [m.leetcodeUsername]: `test_user_${nn}`,
      [m.leetcodeStats]: {
        total,
        easy,
        medium,
        hard,
        last_synced: now,
      },
      [m.mentorId]: String(verifiedTeacherId),
      [m.status]: m.registeredStatusValue,
      [m.consent]: true,
      [m.consentAt]: now,
      [m.clientConsentAt]: now.toISOString(),
      [m.createdAt]: now,
      [m.updatedAt]: now,
      [m.registrationSource]: SEED_REGISTRATION_SOURCE,
      is_test: true,
      [m.reference]: `MR-TEST${String(num).padStart(4, '0')}`,
    });
  }

  return docs;
}

export function mapSeedDbError(err: unknown, collectionName: string, totalRequested: number): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;

  if (/not authorized/i.test(msg) || code === 13) {
    return 'the database user needs insert and createCollection on all collections of the database';
  }

  if (code === 11000 || /duplicate key/i.test(msg)) {
    const insertedCount =
      typeof err === 'object' &&
      err !== null &&
      'result' in err &&
      typeof (err as { result?: { insertedCount?: number } }).result?.insertedCount === 'number'
        ? (err as { result: { insertedCount: number } }).result.insertedCount
        : 0;
    const failedCount = Math.max(1, totalRequested - insertedCount);
    return `Duplicate key error: ${insertedCount} inserted, ${failedCount} record(s) not inserted.`;
  }

  return formatFriendlyDbError(err, {
    command: 'insertMany',
    collection: collectionName,
  });
}

function describeFieldType(val: unknown): string {
  if (val === null) return 'null';
  if (val instanceof Date) return 'Date';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

export async function runSeedTestMentees(
  argv: string[],
  deps?: {
    db?: Db;
    env?: Pick<ServerEnv, 'mongodbUrl' | 'database' | 'mentorIdPattern'>;
    fieldMap?: FieldMap;
    log?: (line: string) => void;
    errorLog?: (line: string) => void;
  },
): Promise<number> {
  const fieldMap = deps?.fieldMap ?? DEFAULT_FIELD_MAP;
  const log = deps?.log ?? ((line: string) => console.log(line));
  const errorLog = deps?.errorLog ?? ((line: string) => console.error(line));

  let args: SeedCliArgs;
  try {
    args = parseSeedArgs(argv);
  } catch (err) {
    errorLog(err instanceof Error ? err.message : 'Invalid arguments.');
    return 1;
  }

  if (!args.mentorId) {
    errorLog('--mentor <user_id> is required.');
    return 1;
  }

  if (args.provisional && args.allowNonempty) {
    errorLog('--provisional cannot be combined with --allow-nonempty.');
    return 1;
  }

  if (args.provisional && args.docsFile) {
    errorLog('--provisional cannot be combined with --docs-file.');
    return 1;
  }

  const mentorId = args.mentorId.trim();

  let env = deps?.env;
  if (!env) {
    try {
      env = loadServerEnv();
    } catch (err) {
      errorLog(err instanceof Error ? err.message : 'Failed to load server/.env');
      return 1;
    }
  }

  // Check 1: mentor ID format & reserved names
  if (!isValidSeedMentorId(mentorId, env.mentorIdPattern, fieldMap)) {
    errorLog('Invalid or reserved mentor ID.');
    return 1;
  }

  // Check 3 (input check before/after lookup): --count must be 1..20
  if (!Number.isInteger(args.count) || args.count < 1 || args.count > MAX_SEED_COUNT) {
    errorLog(`--count must be an integer between 1 and ${MAX_SEED_COUNT}.`);
    return 1;
  }

  let db = deps?.db;
  let managedConnection = false;
  if (!db) {
    try {
      db = await connectMongo(env, fieldMap);
      managedConnection = true;
    } catch (err) {
      errorLog(formatFriendlyDbError(err, { command: 'connect', collection: fieldMap.databaseName }));
      return 2;
    }
  }

  try {
    // Check 2: verified teacher lookup + shared mentees collection
    let verifiedTeacher;
    try {
      verifiedTeacher = await findVerifiedMentor(db, mentorId, env.mentorIdPattern, fieldMap);
    } catch {
      errorLog('Verified teacher: no (teacher not found in users collection).');
      return 1;
    }

    const mentorCol = getMenteesCollection(db, fieldMap);
    const collectionName = mentorCol.collectionName;

    // Check 4: collection state (scoped to verifiedTeacher.id in shared mentees)
    const existingCols = await db
      .listCollections({ name: collectionName }, { nameOnly: true })
      .toArray();
    const collectionExists = existingCols.length > 0;
    let existingCount = 0;

    if (collectionExists) {
      const markedDoc = await mentorCol
        .find(
          {
            [fieldMap.mentees.mentorId]: verifiedTeacher.id,
            [fieldMap.mentees.registrationSource]: SEED_REGISTRATION_SOURCE,
          },
          { projection: { _id: 1 } },
        )
        .limit(1)
        .toArray();
      if (markedDoc.length > 0) {
        errorLog(
          `Collection "${collectionName}" already contains seeded test records (${SEED_REGISTRATION_SOURCE}) for mentor "${verifiedTeacher.id}". Run db:seed-cleanup first.`,
        );
        return 1;
      }

      existingCount = await mentorCol.countDocuments({
        [fieldMap.mentees.mentorId]: verifiedTeacher.id,
      });
      if (existingCount > 0) {
        if (args.provisional) {
          errorLog(
            `--provisional is allowed only when collection "${collectionName}" is missing or empty (${existingCount} document(s) found).`,
          );
          return 1;
        }
        if (!args.allowNonempty) {
          errorLog(
            `Collection "${collectionName}" is not empty (${existingCount} document(s)). Pass --allow-nonempty to seed alongside existing documents.`,
          );
          return 1;
        }
        log(
          `WARNING: Collection "${collectionName}" is not empty; real mentees may be present and seeded fake records will appear on that teacher's dashboard.`,
        );
      }
    }

    // Check 5: document source
    let docsToInsert: Record<string, unknown>[];
    if (args.docsFile) {
      try {
        docsToInsert = loadAndValidateDocsFile(args.docsFile, verifiedTeacher.id, fieldMap);
        log(`Added markers (${fieldMap.mentees.registrationSource}="${SEED_REGISTRATION_SOURCE}", is_test=true) to ${docsToInsert.length} document(s).`);
      } catch (err) {
        errorLog(err instanceof Error ? err.message : 'Invalid --docs-file.');
        return 1;
      }
    } else {
      if (!fieldMap.confirmed && !args.provisional) {
        errorLog(
          'field mapping not confirmed; run db:inspect, then set confirmed to true (or pass --docs-file).',
        );
        return 1;
      }
      docsToInsert = buildGeneratedSeedDocs(args.count, verifiedTeacher.id, fieldMap);
      if (args.provisional) {
        log(
          'WARNING: PROVISIONAL MODE — field names come from the project default field map and are NOT verified against the teacher application. Real registrations stay locked (fieldMap.confirmed remains false).',
        );
        docsToInsert = docsToInsert.map((doc) => ({
          ...doc,
          field_names_unverified: true,
        }));
      }
    }

    // Check 6: Dry run output
    if (!args.confirm) {
      log('Verified teacher: yes');
      log(`Collection: ${collectionName}`);
      log(
        `Collection status: ${collectionExists ? `exists (${existingCount} document(s))` : 'missing (will be created on insert)'}`,
      );
      log(`Records to insert: ${docsToInsert.length}`);
      log('First record top-level fields:');
      const firstDoc = docsToInsert[0];
      for (const key of Object.getOwnPropertyNames(firstDoc)) {
        log(`  - ${key}: ${describeFieldType(firstDoc[key])}`);
      }
      const markerSuffix = args.provisional ? ', field_names_unverified=true' : '';
      log(`Markers: ${fieldMap.mentees.registrationSource}="${SEED_REGISTRATION_SOURCE}", is_test=true${markerSuffix}`);
      const docsFlag = args.docsFile ? ` --docs-file ${args.docsFile}` : ` --count ${args.count}`;
      const nonemptyFlag = args.allowNonempty ? ' --allow-nonempty' : '';
      const provisionalFlag = args.provisional ? ' --provisional' : '';
      log(
        `Confirm with: npm run db:seed -- --mentor ${verifiedTeacher.id}${docsFlag}${nonemptyFlag}${provisionalFlag} --confirm`,
      );
      return 0;
    }

    // Insert (only with --confirm)
    try {
      const result = await mentorCol.insertMany(docsToInsert, {
        ordered: true,
        writeConcern: { w: 'majority' },
      });
      log(`Inserted ${result.insertedCount} documents into collection ${collectionName}`);
      const markerFilterSuffix = args.provisional ? ', field_names_unverified: true' : '';
      log(`Marker filter: { ${fieldMap.mentees.registrationSource}: "${SEED_REGISTRATION_SOURCE}", is_test: true${markerFilterSuffix} }`);
      log(`Cleanup command: npm run db:seed-cleanup -- --mentor ${verifiedTeacher.id} --confirm`);
      return 0;
    } catch (err) {
      errorLog(mapSeedDbError(err, collectionName, docsToInsert.length));
      return 2;
    }
  } finally {
    if (managedConnection) {
      await closeMongo();
    }
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  runSeedTestMentees(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
