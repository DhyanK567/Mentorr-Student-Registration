import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from 'mongodb';
import { loadServerEnv, type ServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { closeMongo, connectMongo, getMenteesCollection } from '../src/db/mongo.js';
import { findVerifiedMentor } from '../src/services/mentorService.js';
import { formatFriendlyDbError } from './inspect-db.js';

const __filename = fileURLToPath(import.meta.url);

const MAX_DOC_FILE_BYTES = 16 * 1024;
const MAX_TOP_LEVEL_FIELDS = 50;
const MAX_NESTING_DEPTH = 4;
const RESERVED_MENTOR_IDS = new Set(['users', 'mentees', 'admin', 'local', 'config']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface FirstDocCliArgs {
  mentorId?: string;
  docFile?: string;
  confirm: boolean;
}

export function parseFirstDocArgs(argv: string[]): FirstDocCliArgs {
  const args: FirstDocCliArgs = { confirm: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mentor' && argv[i + 1]) {
      if (args.mentorId !== undefined) {
        throw new Error('Specify only one --mentor <user_id>.');
      }
      args.mentorId = argv[++i];
    } else if (arg.startsWith('--mentor=')) {
      if (args.mentorId !== undefined) {
        throw new Error('Specify only one --mentor <user_id>.');
      }
      args.mentorId = arg.slice('--mentor='.length);
    } else if (arg === '--doc-file' && argv[i + 1]) {
      args.docFile = argv[++i];
    } else if (arg.startsWith('--doc-file=')) {
      args.docFile = arg.slice('--doc-file='.length);
    } else if (arg === '--confirm') {
      args.confirm = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return args;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateJsonNode(node: unknown, depth: number): void {
  if (depth > MAX_NESTING_DEPTH) {
    throw new Error(`--doc-file nesting depth exceeds maximum of ${MAX_NESTING_DEPTH} levels.`);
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
        throw new Error(`--doc-file contains forbidden key "${key}".`);
      }
      if (key === '_id') {
        throw new Error('--doc-file must not contain "_id" (MongoDB generates it).');
      }
      if (key.startsWith('$')) {
        throw new Error(`--doc-file contains key starting with "$": "${key}".`);
      }
      if (key.includes('.')) {
        throw new Error(`--doc-file contains dotted key: "${key}".`);
      }
      const child = node[key];
      if (isPlainObject(child) || Array.isArray(child)) {
        validateJsonNode(child, depth + 1);
      }
    }
  }
}

export function loadAndValidateDocFile(
  filePath: string,
  verifiedTeacherId: string,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Record<string, unknown> {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`--doc-file not found: ${filePath}`);
  }

  const stat = fs.statSync(resolved);
  if (stat.size > MAX_DOC_FILE_BYTES) {
    throw new Error(`--doc-file exceeds maximum size of ${MAX_DOC_FILE_BYTES} bytes (16 KB).`);
  }

  const rawText = fs.readFileSync(resolved, 'utf8');
  if (Buffer.byteLength(rawText, 'utf8') > MAX_DOC_FILE_BYTES) {
    throw new Error(`--doc-file exceeds maximum size of ${MAX_DOC_FILE_BYTES} bytes (16 KB).`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('--doc-file is not valid JSON.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('--doc-file must contain a single JSON object (not an array or primitive).');
  }

  const topKeys = Object.getOwnPropertyNames(parsed);
  if (topKeys.length > MAX_TOP_LEVEL_FIELDS) {
    throw new Error(`--doc-file exceeds maximum of ${MAX_TOP_LEVEL_FIELDS} top-level fields.`);
  }

  validateJsonNode(parsed, 1);

  const mentorIdField = fieldMap.mentees.mentorId;
  if (Object.prototype.hasOwnProperty.call(parsed, mentorIdField)) {
    if (String(parsed[mentorIdField]) !== verifiedTeacherId) {
      throw new Error(
        `--doc-file "${mentorIdField}" does not match the verified teacher user_id.`,
      );
    }
  }

  return parsed;
}

export function mapInsertDbError(err: unknown, collectionName: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;

  if (/not authorized/i.test(msg) || code === 13) {
    return 'the database user needs insert and createCollection on all collections of the database';
  }

  if (code === 11000 || /duplicate key/i.test(msg)) {
    return 'Duplicate key error: document conflicts with an existing unique index.';
  }

  return formatFriendlyDbError(err, {
    command: 'insertOne',
    collection: collectionName,
  });
}

function describeFieldType(val: unknown): string {
  if (val === null) return 'null';
  if (val instanceof Date) return 'Date';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

export async function runInsertFirstDocument(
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

  let args: FirstDocCliArgs;
  try {
    args = parseFirstDocArgs(argv);
  } catch (err) {
    errorLog(err instanceof Error ? err.message : 'Invalid arguments.');
    return 1;
  }

  if (!args.mentorId) {
    errorLog('--mentor <user_id> is required.');
    return 1;
  }

  const mentorId = args.mentorId.trim();
  if (mentorId.includes(',')) {
    errorLog('Specify one mentor ID only.');
    return 1;
  }

  let env = deps?.env;
  if (!env) {
    try {
      env = loadServerEnv();
    } catch (err) {
      errorLog(err instanceof Error ? err.message : 'Failed to load server/.env');
      return 1;
    }
  }

  // Check 1: mentor ID format and reserved names
  const lowerId = mentorId.toLowerCase();
  if (
    !mentorId ||
    !env.mentorIdPattern.test(mentorId) ||
    RESERVED_MENTOR_IDS.has(lowerId) ||
    lowerId === fieldMap.collections.users.toLowerCase() ||
    lowerId === fieldMap.collections.mentees.toLowerCase() ||
    lowerId.startsWith('system.') ||
    mentorId.includes('$') ||
    mentorId.includes('.') ||
    mentorId.includes('\0')
  ) {
    errorLog('Invalid or reserved mentor ID.');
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

    // Check 3: no existing document for this mentor in shared mentees
    const existingCols = await db
      .listCollections({ name: collectionName }, { nameOnly: true })
      .toArray();
    const collectionExists = existingCols.length > 0;
    if (collectionExists) {
      const existingDoc = await mentorCol
        .find({ [fieldMap.mentees.mentorId]: verifiedTeacher.id }, { projection: { _id: 1 } })
        .limit(1)
        .toArray();
      if (existingDoc.length > 0) {
        errorLog(`Collection "${collectionName}" is not empty; refusing to insert.`);
        return 1;
      }
    }

    // Check 4: document source
    let docToInsert: Record<string, unknown>;
    if (args.docFile) {
      try {
        docToInsert = loadAndValidateDocFile(args.docFile, verifiedTeacher.id, fieldMap);
      } catch (err) {
        errorLog(err instanceof Error ? err.message : 'Invalid --doc-file.');
        return 1;
      }
    } else {
      if (!fieldMap.confirmed) {
        errorLog(
          'field mapping not confirmed; run db:inspect, then set confirmed to true (or pass --doc-file).',
        );
        return 1;
      }
      const now = new Date();
      docToInsert = {
        [fieldMap.mentees.mentorId]: String(verifiedTeacher.id),
        [fieldMap.mentees.registrationSource]: 'collection-initializer',
        placeholder: true,
        [fieldMap.mentees.createdAt]: now,
        [fieldMap.mentees.updatedAt]: now,
      };
    }

    // Check 5: Dry run output (default)
    if (!args.confirm) {
      log('Verified teacher: yes');
      log(`Collection: ${collectionName}`);
      log(`Collection status: ${collectionExists ? 'exists (empty)' : 'missing (will be created on insert)'}`);
      log('Document top-level fields:');
      for (const key of Object.getOwnPropertyNames(docToInsert)) {
        log(`  - ${key}: ${describeFieldType(docToInsert[key])}`);
      }
      const docFileFlag = args.docFile ? ` --doc-file ${args.docFile}` : '';
      log(`Confirm with: npm run db:first-doc -- --mentor ${verifiedTeacher.id}${docFileFlag} --confirm`);
      return 0;
    }

    // Insert (only with --confirm)
    try {
      const result = await mentorCol.insertOne(docToInsert, {
        writeConcern: { w: 'majority' },
      });
      log(`Inserted 1 document into collection ${collectionName}`);
      log(`_id: ${String(result.insertedId)}`);
      return 0;
    } catch (err) {
      errorLog(mapInsertDbError(err, collectionName));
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
  runInsertFirstDocument(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
