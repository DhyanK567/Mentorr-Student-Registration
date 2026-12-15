import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';
import { applyDnsServers, loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { listVerifiedTeacherIds } from '../src/services/mentorService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_SAMPLE_LIMIT = 2000;
const MAX_DISTINCT_VALUES = 20;

const DISTINCT_VALUE_ALLOWLIST_RE =
  /^(role|roles|status|type|user_?type|department|dept|branch|year|current_?year|semester|current_?semester|sem|registration_?source|is_?active|active)$/i;

const SECRET_FIELD_RE = /password|hash|token|secret|otp|salt|key/i;

export interface InspectOptions {
  url: string;
  database?: string;
  sampleLimit?: number;
  reportPath?: string;
  dnsServers?: string;
  fieldMap?: FieldMap;
}

interface OperationContext {
  command: string;
  collection: string;
}

interface FieldStats {
  count: number;
  types: Set<string>;
  patterns: Set<string>;
  distinctTracker: Set<string>;
  distinctOverflow: boolean;
}

function detectBsonType(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof ObjectId) return 'ObjectId';
  if (value instanceof Date) return 'Date';
  if (Array.isArray(value)) return 'Array';
  return typeof value;
}

function describePattern(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof ObjectId) return 'ObjectId';
  if (value instanceof Date) return 'Date (BSON Date)';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'float';
  }
  if (Array.isArray(value)) return `array, len ${value.length}`;
  if (typeof value === 'object') return 'object';
  if (typeof value !== 'string') return typeof value;

  const len = value.length;
  if (len === 0) return 'string, 0 chars (empty)';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    return `string, ${len} chars, ISO date`;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return `string, ${len} chars, email format`;
  }
  if (/^[0-9]+$/.test(value)) {
    return `string, ${len} chars, digits only`;
  }
  if (/^[A-Z0-9]+$/.test(value)) {
    return `string, ${len} chars, uppercase letters and digits`;
  }
  if (/^[A-Za-z0-9_-]+$/.test(value)) {
    return `string, ${len} chars, alphanumeric/underscore/hyphen`;
  }
  if (/^https?:\/\//i.test(value)) {
    return `string, ${len} chars, URL`;
  }
  return `string, ${len} chars`;
}

function parseSampleArg(argv: string[]): number {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--sample' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--sample=')) {
      const parsed = Number(arg.slice('--sample='.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return DEFAULT_SAMPLE_LIMIT;
}

export function formatFriendlyDbError(err: unknown, op: OperationContext): string {
  const message = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;

  if (/querySrv\s+(ECONNREFUSED|ENOTFOUND)/i.test(message)) {
    return (
      'DNS SRV lookup was refused or not found. Your local network or DNS resolver is blocking MongoDB Atlas SRV records. ' +
      'Fix: set MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8 in server/.env and re-run, or switch MONGODB_URL to the standard non-SRV mongodb:// connection string from MongoDB Atlas.'
    );
  }

  if (/authentication failed|bad auth/i.test(message) || code === 18 || code === 8000) {
    return (
      'MongoDB authentication failed. Verify the database username and password in server/.env, ' +
      'URL-encode any special characters in the password (such as @, :, /, ?, #, %), and wait up to 2 minutes if the database user was just created or updated in Atlas.'
    );
  }

  if (/not authorized/i.test(message) || code === 13) {
    return (
      `Database user is not authorized to run "${op.command}" on collection "${op.collection}". ` +
      `Fix: grant the required read privilege for this command on the "${DEFAULT_FIELD_MAP.databaseName}" database in MongoDB Atlas.`
    );
  }

  if (
    /ServerSelectionTimeoutError|timed out|ECONNREFUSED|ETIMEDOUT/i.test(message) ||
    (err instanceof Error && err.name === 'MongoServerSelectionError')
  ) {
    return (
      'Could not reach the MongoDB server before the selection timeout expired. ' +
      'Fix: add your current public IP address to MongoDB Atlas Network Access (IP Access List) and ensure outbound port 27017 is not blocked by a firewall or VPN.'
    );
  }

  return `Inspection failed during "${op.command}" on "${op.collection}". Check your MongoDB configuration and network access.`;
}

async function inspectTeacherCollection(
  db: ReturnType<MongoClient['db']>,
  name: string,
  sampleLimit: number,
  lines: string[],
  op: OperationContext,
  collectionMeta?: { options?: Record<string, unknown> },
) {
  const col = db.collection(name);

  op.command = 'countDocuments';
  op.collection = name;
  const totalDocs = await col.countDocuments();

  op.command = 'listIndexes';
  op.collection = name;
  const indexes = await col.listIndexes().toArray();

  lines.push('');
  lines.push(`=== Teacher Collection: ${name} ===`);
  lines.push(`Document count: ${totalDocs}`);

  const validator = collectionMeta?.options?.validator;
  if (validator) {
    lines.push(`Collection validator rules: ${JSON.stringify(collectionMeta.options)}`);
  } else {
    lines.push('Collection validator rules: none');
  }

  const indexSummary = indexes.map((idx) => ({
    name: idx.name,
    key: idx.key,
    unique: Boolean(idx.unique),
  }));
  lines.push(`Indexes: ${JSON.stringify(indexSummary)}`);

  if (totalDocs === 0) {
    lines.push('No documents to sample.');
    return;
  }

  const fields = new Map<string, FieldStats>();
  const idTypes = new Set<string>();
  let sampledDocs = 0;

  op.command = 'find';
  op.collection = name;
  const cursor = col.find({}, { batchSize: 200 }).limit(sampleLimit);

  for await (const doc of cursor) {
    sampledDocs += 1;
    idTypes.add(detectBsonType(doc._id));

    for (const [key, val] of Object.entries(doc)) {
      let stats = fields.get(key);
      if (!stats) {
        stats = {
          count: 0,
          types: new Set(),
          patterns: new Set(),
          distinctTracker: new Set(),
          distinctOverflow: false,
        };
        fields.set(key, stats);
      }
      stats.count += 1;
      stats.types.add(detectBsonType(val));

      if (SECRET_FIELD_RE.test(key)) {
        continue;
      }

      if (stats.patterns.size < 6) {
        stats.patterns.add(describePattern(val));
      }

      if (!stats.distinctOverflow) {
        const serialized =
          val instanceof ObjectId
            ? 'ObjectId'
            : val instanceof Date
              ? val.toISOString()
              : typeof val === 'object' && val !== null
                ? JSON.stringify(val)
                : String(val);

        stats.distinctTracker.add(serialized);
        if (stats.distinctTracker.size > 5000) {
          stats.distinctOverflow = true;
        }
      }
    }
  }

  lines.push(`Sampled documents: ${sampledDocs} of ${totalDocs}`);
  lines.push(`_id type(s): ${Array.from(idTypes).join(', ')}`);
  lines.push('Fields:');

  for (const [field, stats] of Array.from(fields.entries()).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const types = Array.from(stats.types).join(' | ');

    if (SECRET_FIELD_RE.test(field)) {
      lines.push(`  - ${field}: ${types}`);
      continue;
    }

    const pct = ((stats.count / sampledDocs) * 100).toFixed(1);
    const patterns = Array.from(stats.patterns).slice(0, 4).join('; ');
    const distinctCountLabel = stats.distinctOverflow
      ? '>5000'
      : String(stats.distinctTracker.size);

    const isAllowedDistinct =
      DISTINCT_VALUE_ALLOWLIST_RE.test(field) &&
      !stats.distinctOverflow &&
      stats.distinctTracker.size <= MAX_DISTINCT_VALUES;

    if (isAllowedDistinct) {
      const distinctVals = Array.from(stats.distinctTracker).sort().join(', ');
      lines.push(
        `  - ${field}: ${types} (${pct}% present) | patterns: ${patterns} | distinct (${distinctCountLabel}): [${distinctVals}]`,
      );
    } else {
      lines.push(
        `  - ${field}: ${types} (${pct}% present) | patterns: ${patterns} | distinctCount: ${distinctCountLabel}`,
      );
    }
  }
}

export async function inspectDatabase(options: InspectOptions): Promise<string> {
  const fieldMap = options.fieldMap ?? DEFAULT_FIELD_MAP;
  const dbName = options.database ?? fieldMap.databaseName;
  const sampleLimit = options.sampleLimit ?? DEFAULT_SAMPLE_LIMIT;
  const reportPath =
    options.reportPath ?? path.resolve(__dirname, '../phase0-report.txt');

  if (!options.url || options.url.includes('YOUR_PASSWORD') || options.url.includes('APP_PASSWORD')) {
    throw new Error(
      'Set a valid MONGODB_URL in server/.env before running npm run db:inspect.',
    );
  }

  if (dbName !== fieldMap.databaseName) {
    throw new Error(
      `DATABASE must be "${fieldMap.databaseName}", got "${dbName}".`,
    );
  }

  if (options.dnsServers?.trim()) {
    const servers = options.dnsServers
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    applyDnsServers(servers);
  }

  const op: OperationContext = { command: 'connect', collection: dbName };
  const client = new MongoClient(options.url, {
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: 10_000,
  });

  const lines: string[] = [
    'Phase 0 Read-Only Database Inspection Report',
    `Date: ${new Date().toISOString()}`,
    `Database: ${dbName}`,
  ];

  try {
    await client.connect();
    const db = client.db(dbName);

    op.command = 'listCollections';
    op.collection = dbName;
    const collections = await db.listCollections().toArray();
    const names = collections.map((c) => c.name).sort();
    lines.push(`Collections (${names.length}): ${names.join(', ')}`);

    const teacherColName = fieldMap.collections.users;
    const teacherMeta = collections.find((c) => c.name === teacherColName);
    if (!teacherMeta) {
      lines.push('');
      lines.push(`=== Teacher Collection: ${teacherColName} === MISSING`);
    } else {
      await inspectTeacherCollection(db, teacherColName, sampleLimit, lines, op, teacherMeta);
    }

    // Per-mentor collections report (names & counts only)
    op.command = 'find';
    op.collection = teacherColName;
    const teacherIds = teacherMeta ? await listVerifiedTeacherIds(db, fieldMap) : [];
    const teacherIdSet = new Set(teacherIds);

    const mentorCols: Array<{ name: string; count: number }> = [];
    const otherCols: string[] = [];

    for (const colName of names) {
      if (colName === teacherColName) continue;
      if (teacherIdSet.has(colName)) {
        op.command = 'countDocuments';
        op.collection = colName;
        const count = await db.collection(colName).countDocuments();
        mentorCols.push({ name: colName, count });
      } else {
        otherCols.push(colName);
      }
    }

    lines.push('');
    lines.push(`=== Per-Mentor Collections (${mentorCols.length}) ===`);
    for (const mc of mentorCols) {
      lines.push(`  - ${mc.name}: ${mc.count} document(s)`);
    }

    lines.push('');
    lines.push(`=== Other Collections Not Matching Teacher IDs (${otherCols.length}) ===`);
    for (const oc of otherCols) {
      lines.push(`  - ${oc}`);
    }

    lines.push('');
    lines.push('No document values were printed.');
  } catch (err) {
    throw new Error(formatFriendlyDbError(err, op));
  } finally {
    await client.close();
  }

  const report = lines.join('\n') + '\n';
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, report, 'utf8');
  return report;
}

async function main() {
  const env = loadServerEnv();

  const report = await inspectDatabase({
    url: env.mongodbUrl,
    database: env.database,
    sampleLimit: parseSampleArg(process.argv.slice(2)),
    dnsServers: env.mongodbDnsServers.join(','),
  });

  console.log(report);
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'Inspection failed.');
    process.exit(1);
  });
}
