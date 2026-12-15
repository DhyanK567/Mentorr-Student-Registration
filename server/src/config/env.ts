import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { DEFAULT_FIELD_MAP } from './fieldMap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_ROOT = path.resolve(__dirname, '../..');
export const SERVER_ENV_PATH = path.resolve(SERVER_ROOT, '.env');

export interface UriShapeResult {
  ok: boolean;
  scheme?: 'mongodb+srv' | 'mongodb';
  hosts?: string[];
  errors: string[];
}

export const DB_NAME_REGEX = /^[A-Za-z0-9_-]{1,38}$/;
const DB_NAME_DENYLIST = new Set(['admin', 'local', 'config']);

export function isDisallowedDbName(name: string): boolean {
  const lower = name.toLowerCase();
  return DB_NAME_DENYLIST.has(lower) || lower.startsWith('sample_');
}

/**
 * Validates MONGODB_URL shape without ever logging or returning the raw URL,
 * host credentials, username, or password.
 * If the URL includes a database path, it must equal expectedDbName; if omitted,
 * client.db(DATABASE) selects the database.
 */
export function checkMongoUriShape(
  rawUrl: string,
  expectedDbName: string = DEFAULT_FIELD_MAP.databaseName,
): UriShapeResult {
  const errors: string[] = [];

  if (!rawUrl) {
    return { ok: false, errors: ['MONGODB_URL is empty.'] };
  }

  if (/\s/.test(rawUrl)) {
    errors.push('MONGODB_URL must not contain spaces or whitespace.');
  }
  if (/["']/.test(rawUrl)) {
    errors.push('MONGODB_URL must not be wrapped in or contain quotes.');
  }
  if (/[<>]/.test(rawUrl)) {
    errors.push(
      'MONGODB_URL must not contain angle brackets (< or >); replace placeholder like <db_password> with your actual password.',
    );
  }

  let scheme: 'mongodb+srv' | 'mongodb' | undefined;
  let rest = '';
  if (rawUrl.startsWith('mongodb+srv://')) {
    scheme = 'mongodb+srv';
    rest = rawUrl.slice('mongodb+srv://'.length);
  } else if (rawUrl.startsWith('mongodb://')) {
    scheme = 'mongodb';
    rest = rawUrl.slice('mongodb://'.length);
  } else {
    errors.push('MONGODB_URL scheme must be mongodb+srv:// or mongodb://.');
    return { ok: false, errors };
  }

  const slashIdx = rest.indexOf('/');
  const authority = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
  const pathAndQuery = slashIdx === -1 ? '' : rest.slice(slashIdx);

  const atCount = (authority.match(/@/g) ?? []).length;
  if (atCount === 0) {
    errors.push('MONGODB_URL must include username and password (username:password@host).');
  } else if (atCount > 1) {
    errors.push(
      'MONGODB_URL credentials contain more than one "@", which means your password has unencoded special characters. URL-encode special characters in the password (e.g., @ -> %40, : -> %3A, / -> %2F, ? -> %3F, # -> %23, % -> %25).',
    );
  }

  let hosts: string[] | undefined;
  if (atCount === 1) {
    const atIdx = authority.indexOf('@');
    const creds = authority.slice(0, atIdx);
    const hostPart = authority.slice(atIdx + 1);
    const colonIdx = creds.indexOf(':');
    if (colonIdx <= 0 || colonIdx === creds.length - 1) {
      errors.push('MONGODB_URL must contain both a non-empty username and password.');
    }
    if (!hostPart) {
      errors.push('MONGODB_URL is missing the cluster host.');
    } else {
      hosts = hostPart
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
    }
  }

  const dbPath = pathAndQuery.split('?')[0];
  if (dbPath && dbPath !== '/' && dbPath !== `/${expectedDbName}`) {
    errors.push(
      `MONGODB_URL database path, when present, must be "/${expectedDbName}".`,
    );
  }

  return {
    ok: errors.length === 0,
    scheme,
    hosts,
    errors,
  };
}

function buildServerEnvSchema(expectedDbName: string) {
  return z
    .object({
      PORT: z.coerce.number().int().min(1).max(65535).default(4000),
      MONGODB_URL: z.string().min(1, 'MONGODB_URL is required'),
      DATABASE: z
        .string({ error: 'DATABASE is required' })
        .trim()
        .regex(DB_NAME_REGEX, 'DATABASE must match ^[A-Za-z0-9_-]{1,38}$')
        .refine((val) => !isDisallowedDbName(val), {
          message: 'DATABASE cannot be admin, local, config, or start with sample_',
        })
        .refine((val) => val === expectedDbName, {
          message: `DATABASE must equal fieldMap.databaseName ("${expectedDbName}")`,
        }),
      MONGODB_DNS_SERVERS: z.string().optional(),
      CORS_ORIGINS: z.string().min(1).default('http://localhost:5173'),
      TRUST_PROXY: z
        .string()
        .trim()
        .default('false')
        .superRefine((val, ctx) => {
          if (val === 'true') {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message:
                'TRUST_PROXY="true" is disallowed (permits IP spoofing). Use "false" or an explicit hop count (e.g. "1" for Render).',
            });
            return;
          }
          if (val !== 'false' && !/^\d+$/.test(val)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'TRUST_PROXY must be "false" or a non-negative integer hop count (e.g. "1").',
            });
          }
        })
        .transform((v) => (v === 'false' ? false : Number(v))),
      MENTOR_ID_PATTERN: z
        .string()
        .min(1)
        .default('^[A-Za-z0-9_-]{1,64}$')
        .refine(
          (pattern) => {
            try {
              new RegExp(pattern);
              return true;
            } catch {
              return false;
            }
          },
          { message: 'MENTOR_ID_PATTERN must be a valid regular expression' },
        ),
      LEETCODE_CACHE_TTL_MINUTES: z.coerce.number().int().min(1).max(10080).default(360),
      STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
      ENABLE_CRON: z
        .enum(['true', 'false'])
        .default('false')
        .transform((v) => v === 'true'),
      S3_BUCKET: z.string().optional(),
      S3_REGION: z.string().optional(),
      S3_ENDPOINT: z.string().optional(),
      S3_ACCESS_KEY_ID: z.string().optional(),
      S3_SECRET_ACCESS_KEY: z.string().optional(),
    })
    .superRefine((data, ctx) => {
      const uriCheck = checkMongoUriShape(data.MONGODB_URL, expectedDbName);
      if (!uriCheck.ok) {
        for (const msg of uriCheck.errors) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['MONGODB_URL'],
            message: msg,
          });
        }
      }

      if (data.STORAGE_DRIVER === 's3') {
        const s3Required = [
          'S3_BUCKET',
          'S3_REGION',
          'S3_ENDPOINT',
          'S3_ACCESS_KEY_ID',
          'S3_SECRET_ACCESS_KEY',
        ] as const;
        for (const key of s3Required) {
          if (!data[key]?.trim()) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [key],
              message: `${key} is required when STORAGE_DRIVER=s3`,
            });
          }
        }
      }
    });
}

export interface ServerEnv {
  port: number;
  mongodbUrl: string;
  database: string;
  mongodbDnsServers: string[];
  corsOrigins: string[];
  trustProxy: false | number;
  mentorIdPattern: RegExp;
  leetcodeCacheTtlMinutes: number;
  storageDriver: 'local' | 's3';
  enableCron: boolean;
  s3?: {
    bucket: string;
    region: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
}

export function applyDnsServers(servers: string[]): void {
  if (servers.length > 0) {
    dns.setServers(servers);
  }
}

export interface EnvFileInspection {
  exists: boolean;
  sizeBytes: number;
  encoding: 'UTF-8' | 'UTF-8 with BOM' | 'UTF-16 LE' | 'UTF-16 BE' | 'none';
  lineEndings: 'LF' | 'CRLF' | 'mixed' | 'none';
  variableNames: string[];
  otherEnvFiles: string[];
  warnings: string[];
}

function detectEncodingAndDecode(buf: Buffer): {
  encoding: EnvFileInspection['encoding'];
  text: string;
} {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { encoding: 'UTF-8 with BOM', text: buf.subarray(3).toString('utf8') };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { encoding: 'UTF-16 LE', text: buf.subarray(2).toString('utf16le') };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return { encoding: 'UTF-16 BE', text: swapped.toString('utf16le') };
  }

  // Heuristic for BOM-less UTF-16: frequent NUL bytes at odd or even positions
  if (buf.length >= 4) {
    let evenNuls = 0;
    let oddNuls = 0;
    const pairs = Math.floor(buf.length / 2);
    for (let i = 0; i < pairs * 2; i += 2) {
      if (buf[i] === 0) evenNuls += 1;
      if (buf[i + 1] === 0) oddNuls += 1;
    }
    if (oddNuls > pairs * 0.25 && evenNuls < pairs * 0.1) {
      return { encoding: 'UTF-16 LE', text: buf.toString('utf16le') };
    }
    if (evenNuls > pairs * 0.25 && oddNuls < pairs * 0.1) {
      const swapped = Buffer.from(buf.subarray(0, pairs * 2));
      swapped.swap16();
      return { encoding: 'UTF-16 BE', text: swapped.toString('utf16le') };
    }
  }

  return { encoding: 'UTF-8', text: buf.toString('utf8') };
}

function detectLineEndings(text: string): EnvFileInspection['lineEndings'] {
  const hasCrlf = text.includes('\r\n');
  const withoutCrlf = text.replace(/\r\n/g, '');
  const hasLf = withoutCrlf.includes('\n');
  if (hasCrlf && hasLf) return 'mixed';
  if (hasCrlf) return 'CRLF';
  if (hasLf) return 'LF';
  return 'none';
}

function isEmptyEnvValue(rawRight: string): boolean {
  const trimmed = rawRight.trim();
  if (!trimmed) return true;
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim().length === 0;
  }
  return false;
}

/**
 * Inspects server/.env (or a specified env path) and returns only safe metadata:
 * existence, byte size, encoding, line endings, parsed variable NAMES, other .env*
 * files in the same directory, and non-secret warnings. Never returns values.
 */
export function inspectEnvFile(envPath: string = SERVER_ENV_PATH): EnvFileInspection {
  const dir = path.dirname(envPath);
  const base = path.basename(envPath);
  let otherEnvFiles: string[] = [];
  if (fs.existsSync(dir)) {
    otherEnvFiles = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith('.env') && name !== base && name !== '.env.example')
      .sort();
  }

  const warnings: string[] = [];
  if (otherEnvFiles.length > 0) {
    for (const other of otherEnvFiles) {
      warnings.push(`${other} found; rename it to .env`);
    }
  }

  if (!fs.existsSync(envPath)) {
    return {
      exists: false,
      sizeBytes: 0,
      encoding: 'none',
      lineEndings: 'none',
      variableNames: [],
      otherEnvFiles,
      warnings,
    };
  }

  const buf = fs.readFileSync(envPath);
  const sizeBytes = buf.length;
  const { encoding, text } = detectEncodingAndDecode(buf);
  const lineEndings = detectLineEndings(text);

  if (encoding === 'UTF-8 with BOM') {
    warnings.push('File has a UTF-8 BOM (byte order mark).');
  } else if (encoding === 'UTF-16 LE' || encoding === 'UTF-16 BE') {
    warnings.push(`File is encoded as ${encoding}; re-save it as UTF-8.`);
  }

  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const seenCounts = new Map<string, number>();
  const variableNames: string[] = [];
  const emptyRequired = new Set<string>();

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;

    let rawName = line.slice(0, eqIdx);
    const hasExport = /^\s*export\s+/.test(rawName);
    if (hasExport) {
      rawName = rawName.replace(/^\s*export\s+/, '');
    }

    const name = rawName.trim();
    if (!name) continue;

    if (hasExport) {
      warnings.push(`Variable "${name}" has an "export " prefix.`);
    }
    if (rawName !== name) {
      warnings.push(`Variable "${name}" has leading or trailing whitespace around its name.`);
    }

    const prevCount = seenCounts.get(name) ?? 0;
    seenCounts.set(name, prevCount + 1);
    if (prevCount === 0) {
      variableNames.push(name);
    }

    const rawRight = line.slice(eqIdx + 1);
    if ((name === 'MONGODB_URL' || name === 'DATABASE') && isEmptyEnvValue(rawRight)) {
      emptyRequired.add(name);
    } else if (name === 'MONGODB_URL' || name === 'DATABASE') {
      emptyRequired.delete(name);
    }
  }

  for (const [name, count] of seenCounts.entries()) {
    if (count > 1) {
      warnings.push(`Duplicate variable name: ${name} (${count} occurrences).`);
    }
  }
  for (const name of emptyRequired) {
    warnings.push(`${name} is empty.`);
  }

  return {
    exists: true,
    sizeBytes,
    encoding,
    lineEndings,
    variableNames,
    otherEnvFiles,
    warnings,
  };
}

function normalizeEnvTextForDotenv(text: string): string {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  return normalized
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) return line;
      const rawLeft = line.slice(0, eqIdx);
      const cleanName = rawLeft.replace(/^\s*export\s+/, '').trim();
      if (!cleanName || /\s/.test(cleanName)) return line;
      return `${cleanName}=${line.slice(eqIdx + 1)}`;
    })
    .join('\n');
}

/**
 * Loads ONLY server/.env (no fallbacks, no other env files), validates with Zod,
 * applies MONGODB_DNS_SERVERS if configured, and never logs or prints secret values.
 */
export function loadServerEnv(
  envPath: string = SERVER_ENV_PATH,
  expectedDbName: string = DEFAULT_FIELD_MAP.databaseName,
): ServerEnv {
  const inspection = inspectEnvFile(envPath);

  let parsedDotenv: Record<string, string | undefined>;
  if (!inspection.exists) {
    if (
      envPath === SERVER_ENV_PATH &&
      (process.env.MONGODB_URL?.trim() || process.env.DATABASE?.trim())
    ) {
      parsedDotenv = Object.fromEntries(
        Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      );
    } else {
      const otherHint =
        inspection.otherEnvFiles.length > 0
          ? `\n${inspection.otherEnvFiles.map((f) => `${f} found; rename it to .env`).join('; ')}`
          : '';
      throw new Error(
        `server/.env not found. Create it with: Copy-Item .env.example .env, then edit it.${otherHint}`,
      );
    }
  } else {
    if (inspection.encoding === 'UTF-16 LE' || inspection.encoding === 'UTF-16 BE') {
      throw new Error(
        `Cannot read server/.env: the file is saved as UTF-16 (${inspection.encoding}); re-save it as UTF-8.`,
      );
    }

    const rawBuf = fs.readFileSync(envPath);
    const { text } = detectEncodingAndDecode(rawBuf);
    parsedDotenv = dotenv.parse(normalizeEnvTextForDotenv(text));
  }

  const missingNewNames: string[] = [];
  if (!parsedDotenv.MONGODB_URL?.trim()) missingNewNames.push('MONGODB_URL');
  if (!parsedDotenv.DATABASE?.trim()) missingNewNames.push('DATABASE');

  const hasOldNames = Boolean(
    parsedDotenv.MONGODB_URI?.trim() || parsedDotenv.MONGODB_DB?.trim(),
  );

  if (missingNewNames.length > 0) {
    if (!inspection.exists) {
      throw new Error(
        `Missing required environment variable(s): ${missingNewNames.join(', ')}`,
      );
    }
    const foundNamesList =
      inspection.variableNames.length > 0 ? inspection.variableNames.join(', ') : '(none)';
    const actions: string[] = [];

    if (inspection.otherEnvFiles.length > 0) {
      actions.push(
        ...inspection.otherEnvFiles.map((f) => `${f} found; rename it to .env`),
      );
    }
    if (hasOldNames) {
      actions.push(
        'found old variable name(s): rename MONGODB_URI to MONGODB_URL and MONGODB_DB to DATABASE in server/.env',
      );
    }
    for (const reqName of missingNewNames) {
      if (inspection.variableNames.includes(reqName)) {
        actions.push(`${reqName} is empty; set a non-empty value in server/.env`);
      } else if (!hasOldNames) {
        actions.push(`add ${reqName}=... to server/.env`);
      }
    }

    const actionText = actions.length > 0 ? `\nNext action: ${actions.join('; ')}` : '';
    throw new Error(
      `Missing required environment variable(s) in server/.env: ${missingNewNames.join(', ')}\nVariable names found in server/.env: ${foundNamesList}${actionText}`,
    );
  }

  const result = buildServerEnvSchema(expectedDbName).safeParse(parsedDotenv);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const varName = issue.path[0] ? String(issue.path[0]) : 'ENV';
      return `${varName}: ${issue.message}`;
    });
    throw new Error(`Invalid environment configuration in server/.env:\n- ${issues.join('\n- ')}`);
  }

  const data = result.data;
  const dnsServers = (data.MONGODB_DNS_SERVERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  applyDnsServers(dnsServers);

  const corsOrigins = data.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: data.PORT,
    mongodbUrl: data.MONGODB_URL,
    database: data.DATABASE,
    mongodbDnsServers: dnsServers,
    corsOrigins,
    trustProxy: data.TRUST_PROXY,
    mentorIdPattern: new RegExp(data.MENTOR_ID_PATTERN),
    leetcodeCacheTtlMinutes: data.LEETCODE_CACHE_TTL_MINUTES,
    storageDriver: data.STORAGE_DRIVER,
    enableCron: data.ENABLE_CRON,
    ...(data.STORAGE_DRIVER === 's3'
      ? {
          s3: {
            bucket: data.S3_BUCKET!.trim(),
            region: data.S3_REGION!.trim(),
            endpoint: data.S3_ENDPOINT!.trim(),
            accessKeyId: data.S3_ACCESS_KEY_ID!.trim(),
            secretAccessKey: data.S3_SECRET_ACCESS_KEY!.trim(),
          },
        }
      : {}),
  };
}
