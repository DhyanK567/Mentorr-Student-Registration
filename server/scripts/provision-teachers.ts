import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, type Db } from 'mongodb';
import { applyDnsServers, loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { formatFriendlyDbError } from './inspect-db.js';

const __filename = fileURLToPath(import.meta.url);

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TEACHER_BATCH = 500;
const MENTOR_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const PERMITTED_KEYS = new Set(['user_id', 'name', 'department', 'role']);
const FORBIDDEN_SECRET_KEY_RE =
  /^(password|passwordhash|password_hash|hash|salt|token|secret|jwt|session|apikey|api_key)$/i;

export interface ProvisionCliArgs {
  filePath?: string;
  confirm: boolean;
}

export function parseProvisionArgs(argv: string[]): ProvisionCliArgs {
  const args: ProvisionCliArgs = { confirm: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      args.filePath = argv[++i];
    } else if (arg.startsWith('--file=')) {
      args.filePath = arg.slice('--file='.length);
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

export function validateAndNormalizeTeachers(
  rawRecords: unknown,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
  mentorIdPattern: RegExp = MENTOR_ID_REGEX,
): Array<Record<string, unknown>> {
  if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
    throw new Error('Teacher import file must be a non-empty JSON array.');
  }
  if (rawRecords.length > MAX_TEACHER_BATCH) {
    throw new Error(`Teacher import batch exceeds maximum of ${MAX_TEACHER_BATCH} records.`);
  }

  const u = fieldMap.users;
  const seenIds = new Set<string>();
  const normalized: Array<Record<string, unknown>> = [];

  for (let idx = 0; idx < rawRecords.length; idx += 1) {
    const item = rawRecords[idx];
    if (!isPlainObject(item)) {
      throw new Error(`Record at index ${idx} must be a JSON object.`);
    }

    for (const key of Object.getOwnPropertyNames(item)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Error(`Record at index ${idx} contains forbidden key "${key}".`);
      }
      if (FORBIDDEN_SECRET_KEY_RE.test(key)) {
        throw new Error(
          `Record at index ${idx} contains forbidden secret/auth field "${key}". Never import passwords, hashes, or tokens.`,
        );
      }
      if (!PERMITTED_KEYS.has(key)) {
        throw new Error(
          `Record at index ${idx} contains unpermitted field "${key}". Allowed fields: user_id, name, department, role.`,
        );
      }
    }

    const rawId = item.user_id;
    let validId: string | number;
    if (fieldMap.teacherIdType === 'number') {
      if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0) {
        validId = rawId;
      } else if (typeof rawId === 'string' && /^\d+$/.test(rawId.trim())) {
        const parsed = Number(rawId.trim());
        if (!Number.isSafeInteger(parsed)) {
          throw new Error(`Record at index ${idx}: user_id is not a safe integer.`);
        }
        validId = parsed;
      } else {
        throw new Error(`Record at index ${idx}: user_id must be an integer (teacherIdType="number").`);
      }
    } else {
      if (typeof rawId !== 'string' || !mentorIdPattern.test(rawId.trim())) {
        throw new Error(
          `Record at index ${idx}: user_id must be a valid non-empty string matching ${mentorIdPattern.source}.`,
        );
      }
      validId = rawId.trim();
    }

    const idKey = String(validId);
    if (seenIds.has(idKey)) {
      throw new Error(`Duplicate user_id "${idKey}" found in import file.`);
    }
    seenIds.add(idKey);

    const rawName = item.name;
    if (typeof rawName !== 'string' || rawName.trim().length < 2 || rawName.trim().length > 100) {
      throw new Error(`Record at index ${idx}: name must be a string between 2 and 100 characters.`);
    }

    const rawDept = item.department;
    if (typeof rawDept !== 'string' || rawDept.trim().length < 2 || rawDept.trim().length > 120) {
      throw new Error(
        `Record at index ${idx}: department must be a string between 2 and 120 characters.`,
      );
    }

    normalized.push({
      [u.idField]: validId,
      [u.nameField]: rawName.trim(),
      [u.departmentField]: rawDept.trim(),
      role: 'teacher',
    });
  }

  return normalized;
}

export function loadTeacherImportFile(
  filePath: string,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
  mentorIdPattern: RegExp = MENTOR_ID_REGEX,
): Array<Record<string, unknown>> {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Import file not found: ${filePath}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`Import file exceeds maximum size of ${MAX_FILE_BYTES} bytes.`);
  }

  const rawText = fs.readFileSync(resolved, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Import file is not valid JSON.');
  }

  return validateAndNormalizeTeachers(parsed, fieldMap, mentorIdPattern);
}

function printUsage(): void {
  console.log('Usage from PowerShell (admin-only, never use MONGODB_URL):');
  console.log('  $env:MONGODB_ADMIN_URI = Read-Host "Enter MONGODB_ADMIN_URI"');
  console.log('  npm run db:provision-teachers -- --file teachers.json');
  console.log('  npm run db:provision-teachers -- --file teachers.json --confirm');
}

export async function runProvisionTeachers(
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
  const databaseName = deps?.database ?? fieldMap.databaseName;
  const mentorIdPattern = deps?.mentorIdPattern ?? MENTOR_ID_REGEX;
  const log = deps?.log ?? ((line: string) => console.log(line));
  const errorLog = deps?.errorLog ?? ((line: string) => console.error(line));

  let args: ProvisionCliArgs;
  try {
    args = parseProvisionArgs(argv);
  } catch (err) {
    errorLog(err instanceof Error ? err.message : 'Invalid arguments.');
    return 1;
  }

  if (!args.filePath) {
    errorLog('--file <path> is required.');
    return 1;
  }

  let docsToInsert: Array<Record<string, unknown>>;
  try {
    docsToInsert = loadTeacherImportFile(args.filePath, fieldMap, mentorIdPattern);
  } catch (err) {
    errorLog(err instanceof Error ? err.message : 'Invalid teacher import file.');
    return 1;
  }

  const adminUri = (deps?.adminUri ?? process.env.MONGODB_ADMIN_URI ?? '').trim();
  if (!adminUri && !deps?.db) {
    errorLog('ERROR: MONGODB_ADMIN_URI is not set in the shell environment.');
    if (!deps) printUsage();
    return 1;
  }

  let db = deps?.db;
  let client: MongoClient | null = null;
  if (!db) {
    // Apply configured DNS servers before constructing administrative MongoClient
    try {
      loadServerEnv();
    } catch {
      const fallbackDns = (process.env.MONGODB_DNS_SERVERS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      applyDnsServers(fallbackDns);
    }

    client = new MongoClient(adminUri, { serverSelectionTimeoutMS: 10_000 });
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
    const usersColName = fieldMap.collections.users;
    const usersCol = db.collection(usersColName);
    const idField = fieldMap.users.idField;

    const existingCols = new Set(
      (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name),
    );
    const collectionExists = existingCols.has(usersColName);

    // Check for duplicate user_id values against existing mentor.users records
    if (collectionExists) {
      const incomingIds = docsToInsert.map((d) => d[idField]);
      const existingHits = await usersCol
        .find({ [idField]: { $in: incomingIds } }, { projection: { _id: 0, [idField]: 1 } })
        .toArray();
      if (existingHits.length > 0) {
        errorLog(
          `Refusing import: ${existingHits.length} user_id(s) already exist in "${usersColName}". Existing teacher records are never overwritten.`,
        );
        return 1;
      }
    }

    if (!args.confirm) {
      log(`Target database: ${databaseName}`);
      log(`Target collection: ${usersColName} (${collectionExists ? 'exists' : 'missing'})`);
      log(`Records validated: ${docsToInsert.length}`);
      log('Permitted fields: user_id, name, department, role ("teacher")');
      log(`Unique index to ensure on --confirm: { ${idField}: 1 } (uniq_users_user_id)`);
      log(
        `Confirm with: npm run db:provision-teachers -- --file ${args.filePath} --confirm`,
      );
      return 0;
    }

    try {
      if (!collectionExists) {
        await db.createCollection(usersColName);
      }

      await usersCol.createIndex(
        { [idField]: 1 },
        { unique: true, name: 'uniq_users_user_id' },
      );

      const result = await usersCol.insertMany(docsToInsert, {
        ordered: true,
        writeConcern: { w: 'majority' },
      });
      log(
        `Provisioned ${result.insertedCount} teacher record(s) into "${usersColName}" with unique index "uniq_users_user_id".`,
      );
      return 0;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined;
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 13 || /not authorized|not allowed to do action/i.test(msg)) {
        errorLog(
          `Authorization denied on "${usersColName}". Ensure MONGODB_ADMIN_URI has admin privileges (never use the restricted app user).`,
        );
        return 2;
      }
      if (code === 11000) {
        errorLog(`Duplicate user_id rejected by unique index on "${usersColName}".`);
        return 1;
      }
      errorLog(formatFriendlyDbError(err, { command: 'insertMany', collection: usersColName }));
      return 2;
    }
  } finally {
    if (client) {
      await client.close();
    }
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  runProvisionTeachers(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
