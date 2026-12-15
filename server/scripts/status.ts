import { execFileSync } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient, type Db } from 'mongodb';
import {
  applyDnsServers,
  checkMongoUriShape,
  DB_NAME_REGEX,
  inspectEnvFile,
  isDisallowedDbName,
  loadServerEnv,
  SERVER_ENV_PATH,
  SERVER_ROOT,
  type EnvFileInspection,
  type ServerEnv,
} from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';
import { getMenteesCollection } from '../src/db/mongo.js';
import { findVerifiedMentor } from '../src/services/mentorService.js';
import { mapDoctorAuthError, mapDoctorDriverError } from './db-doctor.js';

const __filename = fileURLToPath(import.meta.url);

export type CheckStatus = 'PASS' | 'FAIL' | 'SKIPPED' | 'NOT VERIFIED';

export interface StatusStepResult {
  step: number;
  name: string;
  status: CheckStatus;
  detail: string;
  fix?: string;
}

export interface StatusReport {
  dateIso: string;
  mentorId: string;
  steps: StatusStepResult[];
  verdict: 'WORKING' | 'NOT WORKING';
  firstFailingStep?: string;
  tableText: string;
}

export interface StatusCliArgs {
  mentorId: string;
  withTests: boolean;
}

export function parseStatusArgs(argv: string[]): StatusCliArgs {
  let mentorId = '1';
  let withTests = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mentor' && argv[i + 1]) {
      mentorId = argv[++i];
    } else if (arg.startsWith('--mentor=')) {
      mentorId = arg.slice('--mentor='.length);
    } else if (arg === '--with-tests') {
      withTests = true;
    }
  }

  return { mentorId, withTests };
}

export interface StatusDeps {
  envPath?: string;
  reportPath?: string;
  fieldMap?: FieldMap;
  inspectEnv?: (envPath: string) => EnvFileInspection;
  loadEnv?: (envPath: string, expectedDbName: string) => ServerEnv;
  readRawEnvVars?: (envPath: string) => Record<string, string>;
  resolveSrv?: (hostname: string) => Promise<Array<{ name: string; port: number }>>;
  checkTcp?: (host: string, port: number, timeoutMs?: number) => Promise<boolean>;
  fetchPublicIp?: (timeoutMs?: number) => Promise<string>;
  connectDb?: (
    url: string,
    dbName: string,
  ) => Promise<{
    db: Db;
    ping: () => Promise<void>;
    close: () => Promise<void>;
  }>;
  runTests?: () => { ok: boolean; summary: string };
}

function defaultCheckTcp(host: string, port: number, timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: timeoutMs });
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

async function defaultFetchPublicIp(timeoutMs = 5000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.ipify.org', { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.text()).trim();
  } finally {
    clearTimeout(timer);
  }
}

function defaultReadRawEnvVars(envPath: string): Record<string, string> {
  const raw = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const normalized = raw
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) return line;
      const cleanName = line.slice(0, eqIdx).replace(/^\s*export\s+/, '').trim();
      if (!cleanName || /\s/.test(cleanName)) return line;
      return `${cleanName}=${line.slice(eqIdx + 1)}`;
    })
    .join('\n');
  return dotenv.parse(normalized);
}

async function defaultConnectDb(url: string, dbName: string) {
  const client = new MongoClient(url, {
    serverSelectionTimeoutMS: 8000,
    readPreference: 'secondaryPreferred',
  });
  await client.connect();
  const db = client.db(dbName);
  return {
    db,
    ping: async () => {
      await db.command({ ping: 1 });
    },
    close: async () => {
      await client.close();
    },
  };
}

function defaultRunTests(): { ok: boolean; summary: string } {
  try {
    const vitestBin = path.resolve(SERVER_ROOT, 'node_modules/vitest/vitest.mjs');
    const out = execFileSync(process.execPath, [vitestBin, 'run'], {
      cwd: SERVER_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines = out.split(/\r?\n/).filter(Boolean);
    const testLine = lines.find((l) => /Tests\s+\d+/.test(l)) ?? 'All tests passed';
    return { ok: true, summary: testLine.trim() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Test run failed';
    return { ok: false, summary: `Tests failed: ${msg.split(/\r?\n/)[0]}` };
  }
}

export function formatStatusTable(
  steps: StatusStepResult[],
  verdict: 'WORKING' | 'NOT WORKING',
  firstFailingStep?: string,
): string {
  const lines: string[] = [];
  lines.push('STEP | STATUS       | CHECK                                    | DETAIL');
  lines.push('-----|--------------|------------------------------------------|--------------------------------------------------');
  for (const s of steps) {
    const stepCol = String(s.step).padStart(2, ' ').padEnd(4, ' ');
    const statusCol = s.status.padEnd(12, ' ');
    const nameCol = s.name.slice(0, 40).padEnd(40, ' ');
    lines.push(`${stepCol} | ${statusCol} | ${nameCol} | ${s.detail}`);
    if (s.fix) {
      lines.push(`     |              | -> FIX                                   | ${s.fix}`);
    }
  }
  lines.push('');
  if (verdict === 'WORKING') {
    lines.push('VERDICT: WORKING');
  } else {
    lines.push(`VERDICT: NOT WORKING (first failing step: ${firstFailingStep ?? 'unknown'})`);
  }
  return lines.join('\n');
}

export async function runStatusChecks(
  args: StatusCliArgs = { mentorId: '1', withTests: false },
  deps: StatusDeps = {},
): Promise<StatusReport> {
  const envPath = deps.envPath ?? SERVER_ENV_PATH;
  const reportPath = deps.reportPath ?? path.resolve(SERVER_ROOT, 'status-report.txt');
  const fieldMap = deps.fieldMap ?? DEFAULT_FIELD_MAP;
  const inspectEnv = deps.inspectEnv ?? inspectEnvFile;
  const loadEnv = deps.loadEnv ?? loadServerEnv;
  const readRawVars = deps.readRawEnvVars ?? defaultReadRawEnvVars;
  const resolveSrv =
    deps.resolveSrv ?? ((hostname: string) => dns.resolveSrv(`_mongodb._tcp.${hostname}`));
  const checkTcp = deps.checkTcp ?? defaultCheckTcp;
  const fetchIp = deps.fetchPublicIp ?? defaultFetchPublicIp;
  const connectDb = deps.connectDb ?? defaultConnectDb;
  const runTests = deps.runTests ?? defaultRunTests;

  const steps: StatusStepResult[] = [];

  // 1. server/.env found and parsed
  const envInfo = inspectEnv(envPath);
  let step1Ok = false;
  if (!envInfo.exists) {
    const stray =
      envInfo.otherEnvFiles.length > 0
        ? `${envInfo.otherEnvFiles[0]} found; rename it to .env`
        : 'Create server/.env from server/.env.example.';
    steps.push({
      step: 1,
      name: 'server/.env found and parsed',
      status: 'FAIL',
      detail: 'server/.env not found',
      fix: stray,
    });
  } else if (envInfo.encoding === 'UTF-16 LE' || envInfo.encoding === 'UTF-16 BE') {
    steps.push({
      step: 1,
      name: 'server/.env found and parsed',
      status: 'FAIL',
      detail: `encoding=${envInfo.encoding} (unsupported)`,
      fix: 'Re-save server/.env as UTF-8.',
    });
  } else {
    step1Ok = true;
    const namesStr = envInfo.variableNames.length > 0 ? envInfo.variableNames.join(', ') : '(none)';
    steps.push({
      step: 1,
      name: 'server/.env found and parsed',
      status: 'PASS',
      detail: `encoding=${envInfo.encoding}, lineEndings=${envInfo.lineEndings}, names=[${namesStr}]`,
    });
  }

  // 2. required names MONGODB_URL and DATABASE present and non-empty
  let step2Ok = false;
  let rawVars: Record<string, string> = {};
  if (!step1Ok) {
    steps.push({
      step: 2,
      name: 'MONGODB_URL & DATABASE present',
      status: 'SKIPPED',
      detail: 'Skipped because step 1 failed.',
    });
  } else {
    rawVars = readRawVars(envPath);
    const missing: string[] = [];
    if (!rawVars.MONGODB_URL?.trim()) missing.push('MONGODB_URL');
    if (!rawVars.DATABASE?.trim()) missing.push('DATABASE');

    if (missing.length > 0) {
      const hasOld = Boolean(rawVars.MONGODB_URI?.trim() || rawVars.MONGODB_DB?.trim());
      const fix = hasOld
        ? 'Rename MONGODB_URI to MONGODB_URL and MONGODB_DB to DATABASE in server/.env.'
        : `Set non-empty ${missing.join(' and ')} in server/.env.`;
      steps.push({
        step: 2,
        name: 'MONGODB_URL & DATABASE present',
        status: 'FAIL',
        detail: `Missing or empty: ${missing.join(', ')}`,
        fix,
      });
    } else {
      step2Ok = true;
      steps.push({
        step: 2,
        name: 'MONGODB_URL & DATABASE present',
        status: 'PASS',
        detail: 'MONGODB_URL and DATABASE are present and non-empty.',
      });
    }
  }

  // 3. URL shape valid; DATABASE valid and equal to fieldMap.databaseName
  let step3Ok = false;
  let loadedEnv: ServerEnv | undefined;
  let uriHosts: string[] = [];
  let uriScheme: 'mongodb+srv' | 'mongodb' | undefined;

  if (!step2Ok) {
    steps.push({
      step: 3,
      name: 'URL shape & DATABASE valid',
      status: 'SKIPPED',
      detail: 'Skipped because step 2 did not pass.',
    });
  } else {
    const rawUrl = rawVars.MONGODB_URL ?? '';
    const rawDb = (rawVars.DATABASE ?? '').trim();
    const shape = checkMongoUriShape(rawUrl, fieldMap.databaseName);
    const dbErrors: string[] = [];
    if (!DB_NAME_REGEX.test(rawDb)) {
      dbErrors.push('DATABASE has invalid characters or length.');
    } else if (isDisallowedDbName(rawDb)) {
      dbErrors.push('DATABASE cannot be admin, local, config, or sample_*.');
    } else if (rawDb !== fieldMap.databaseName) {
      dbErrors.push(`DATABASE must equal "${fieldMap.databaseName}".`);
    }

    if (!shape.ok || dbErrors.length > 0) {
      const allErrs = [...shape.errors, ...dbErrors];
      steps.push({
        step: 3,
        name: 'URL shape & DATABASE valid',
        status: 'FAIL',
        detail: allErrs[0] ?? 'Invalid URL or DATABASE.',
        fix: `Fix MONGODB_URL format and set DATABASE=${fieldMap.databaseName} in server/.env.`,
      });
    } else {
      try {
        loadedEnv = loadEnv(envPath, fieldMap.databaseName);
        uriHosts = shape.hosts ?? [];
        uriScheme = shape.scheme;
        step3Ok = true;
        steps.push({
          step: 3,
          name: 'URL shape & DATABASE valid',
          status: 'PASS',
          detail: `scheme=${shape.scheme}, DATABASE matches "${fieldMap.databaseName}".`,
        });
      } catch (err) {
        steps.push({
          step: 3,
          name: 'URL shape & DATABASE valid',
          status: 'FAIL',
          detail: err instanceof Error ? err.message.split('\n')[0] : 'Env validation failed.',
          fix: 'Fix invalid environment values in server/.env.',
        });
      }
    }
  }

  // 4. DNS (SRV) resolution: hosts found (count only)
  let step4Ok = false;
  let tcpTargets: Array<{ host: string; port: number }> = [];
  if (!step3Ok || !loadedEnv) {
    steps.push({
      step: 4,
      name: 'DNS (SRV) resolution',
      status: 'SKIPPED',
      detail: 'Skipped because step 3 did not pass.',
    });
  } else {
    applyDnsServers(loadedEnv.mongodbDnsServers);
    if (uriScheme === 'mongodb+srv') {
      const srvHost = (uriHosts[0] ?? '').split(':')[0];
      try {
        const records = await resolveSrv(srvHost);
        if (!records || records.length === 0) {
          steps.push({
            step: 4,
            name: 'DNS (SRV) resolution',
            status: 'FAIL',
            detail: '0 SRV hosts found.',
            fix: 'Set MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8 in server/.env or use a non-SRV mongodb:// URL.',
          });
        } else {
          tcpTargets = records.map((r) => ({ host: r.name, port: r.port || 27017 }));
          step4Ok = true;
          steps.push({
            step: 4,
            name: 'DNS (SRV) resolution',
            status: 'PASS',
            detail: `${tcpTargets.length} host(s) found.`,
          });
        }
      } catch {
        steps.push({
          step: 4,
          name: 'DNS (SRV) resolution',
          status: 'FAIL',
          detail: 'SRV lookup failed.',
          fix: 'Set MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8 in server/.env or switch to non-SRV mongodb://.',
        });
      }
    } else {
      tcpTargets = uriHosts.map((h) => {
        const [host, portStr] = h.split(':');
        return { host, port: portStr ? Number(portStr) : 27017 };
      });
      step4Ok = tcpTargets.length > 0;
      steps.push({
        step: 4,
        name: 'DNS (SRV) resolution',
        status: step4Ok ? 'PASS' : 'FAIL',
        detail: `${tcpTargets.length} host(s) configured (non-SRV).`,
        ...(step4Ok ? {} : { fix: 'Provide at least one host in MONGODB_URL.' }),
      });
    }
  }

  // 5. TCP reachability on 27017 (reachable n of m)
  let step5Ok = false;
  if (!step4Ok || tcpTargets.length === 0) {
    steps.push({
      step: 5,
      name: 'TCP reachability on 27017',
      status: 'SKIPPED',
      detail: 'Skipped because step 4 did not pass.',
    });
  } else {
    const results = await Promise.all(tcpTargets.map((t) => checkTcp(t.host, t.port, 5000)));
    const reachable = results.filter(Boolean).length;
    if (reachable === 0) {
      steps.push({
        step: 5,
        name: 'TCP reachability on 27017',
        status: 'FAIL',
        detail: `reachable 0 of ${tcpTargets.length}`,
        fix: 'Port 27017 is blocked by network/VPN/firewall; switch network or disable VPN.',
      });
    } else {
      step5Ok = true;
      steps.push({
        step: 5,
        name: 'TCP reachability on 27017',
        status: 'PASS',
        detail: `reachable ${reachable} of ${tcpTargets.length}`,
      });
    }
  }

  // 6. public IP printed, with Atlas allowlist reminder
  try {
    const ip = await fetchIp(5000);
    steps.push({
      step: 6,
      name: 'Public IP & Atlas allowlist',
      status: 'PASS',
      detail: `${ip} (ensure this IP is in Atlas Network Access allowlist)`,
    });
  } catch {
    steps.push({
      step: 6,
      name: 'Public IP & Atlas allowlist',
      status: 'NOT VERIFIED',
      detail: 'Could not fetch public IP; verify your IP in Atlas Network Access allowlist.',
    });
  }

  // 7-10 require driver connection
  let conn: Awaited<ReturnType<NonNullable<StatusDeps['connectDb']>>> | undefined;
  let step7Ok = false;
  if (!step5Ok || !loadedEnv) {
    steps.push({
      step: 7,
      name: 'Driver connect and ping',
      status: 'SKIPPED',
      detail: 'Skipped because TCP reachability did not pass.',
    });
  } else {
    try {
      conn = await connectDb(loadedEnv.mongodbUrl, loadedEnv.database);
      await conn.ping();
      step7Ok = true;
      steps.push({
        step: 7,
        name: 'Driver connect and ping',
        status: 'PASS',
        detail: 'Connected and ping succeeded.',
      });
    } catch (err) {
      steps.push({
        step: 7,
        name: 'Driver connect and ping',
        status: 'FAIL',
        detail: mapDoctorDriverError(err),
        fix: 'Check MONGODB_URL credentials, role, and Atlas Network Access IP allowlist.',
      });
    }
  }

  // 8. database exists; teacher collection exists (listCollections nameOnly)
  let step8Ok = false;
  const usersColName = fieldMap.collections.users;
  let existingColNames = new Set<string>();
  if (!step7Ok || !conn) {
    steps.push({
      step: 8,
      name: 'Database & teacher collection exist',
      status: 'SKIPPED',
      detail: 'Skipped because driver connect did not pass.',
    });
  } else {
    try {
      const cols = await conn.db.listCollections({}, { nameOnly: true }).toArray();
      existingColNames = new Set(cols.map((c) => c.name));
      if (!existingColNames.has(usersColName)) {
        steps.push({
          step: 8,
          name: 'Database & teacher collection exist',
          status: 'FAIL',
          detail: `Collection "${usersColName}" not found.`,
          fix: `Point DATABASE to the "${fieldMap.databaseName}" database containing "${usersColName}".`,
        });
      } else {
        step8Ok = true;
        steps.push({
          step: 8,
          name: 'Database & teacher collection exist',
          status: 'PASS',
          detail: `Database "${fieldMap.databaseName}" and collection "${usersColName}" exist.`,
        });
      }
    } catch (err) {
      steps.push({
        step: 8,
        name: 'Database & teacher collection exist',
        status: 'FAIL',
        detail: mapDoctorAuthError(err, 'listCollections', fieldMap.databaseName),
        fix: `Grant listCollections privilege on "${fieldMap.databaseName}" in Atlas.`,
      });
    }
  }

  // 9. permissions: read access on teacher collection (find limit 1 empty projection)
  let step9Ok = false;
  if (!step8Ok || !conn) {
    steps.push({
      step: 9,
      name: 'Read permission on teacher collection',
      status: 'SKIPPED',
      detail: 'Skipped because step 8 did not pass.',
    });
  } else {
    try {
      await conn.db
        .collection(usersColName)
        .find({}, { projection: { _id: 0 } })
        .limit(1)
        .toArray();
      step9Ok = true;
      steps.push({
        step: 9,
        name: 'Read permission on teacher collection',
        status: 'PASS',
        detail: `Read access (find limit 1, empty projection) on "${usersColName}" succeeded.`,
      });
    } catch (err) {
      steps.push({
        step: 9,
        name: 'Read permission on teacher collection',
        status: 'FAIL',
        detail: mapDoctorAuthError(err, 'find', usersColName),
        fix: `Grant read privilege on "${usersColName}" in Atlas.`,
      });
    }
  }

  // 10. mentor <id> verified teacher & state of its collection
  if (!step9Ok || !conn || !loadedEnv) {
    steps.push({
      step: 10,
      name: `Mentor ${args.mentorId} verified & collection state`,
      status: 'SKIPPED',
      detail: 'Skipped because step 9 did not pass.',
    });
  } else {
    try {
      const teacher = await findVerifiedMentor(
        conn.db,
        args.mentorId,
        loadedEnv.mentorIdPattern,
        fieldMap,
      );
      const col = getMenteesCollection(conn.db, fieldMap);
      const colName = col.collectionName;
      let colState = 'missing';
      if (existingColNames.has(colName)) {
        const count = await col.countDocuments({
          [fieldMap.mentees.mentorId]: teacher.id,
        });
        colState = count === 0 ? 'empty' : `${count} documents`;
      }
      steps.push({
        step: 10,
        name: `Mentor ${args.mentorId} verified & collection state`,
        status: 'PASS',
        detail: `verified: yes, shared "${colName}" state for mentor: ${colState}`,
      });
    } catch {
      steps.push({
        step: 10,
        name: `Mentor ${args.mentorId} verified & collection state`,
        status: 'FAIL',
        detail: `verified: no, collection state: unknown`,
        fix: `Ensure mentor exists in "${usersColName}" with role="${fieldMap.users.teacherFilter.role ?? 'teacher'}".`,
      });
    }
  }

  if (conn) {
    await conn.close().catch(() => undefined);
  }

  // 11. fieldMap.confirmed value
  steps.push({
    step: 11,
    name: 'fieldMap.confirmed state',
    status: 'PASS',
    detail: fieldMap.confirmed ? 'unlocked (true)' : 'locked (false)',
  });

  // 12. automated tests
  if (!args.withTests) {
    steps.push({
      step: 12,
      name: 'Automated tests',
      status: 'SKIPPED',
      detail: 'SKIPPED (pass --with-tests to run)',
    });
  } else {
    const testRes = runTests();
    steps.push({
      step: 12,
      name: 'Automated tests',
      status: testRes.ok ? 'PASS' : 'FAIL',
      detail: testRes.summary,
      ...(testRes.ok ? {} : { fix: 'Run "npm test" in server/ and fix failing tests.' }),
    });
  }

  // Verdict: all read-path checks (1..5, 7..10) + tests if run
  const firstFail = steps.find((s) => s.status === 'FAIL');
  const verdict: 'WORKING' | 'NOT WORKING' = firstFail ? 'NOT WORKING' : 'WORKING';
  const tableText = formatStatusTable(steps, verdict, firstFail?.name);
  const dateIso = new Date().toISOString();

  const fileContent = `Status Report (${dateIso})\n\n${tableText}\n`;
  fs.writeFileSync(reportPath, fileContent, 'utf8');

  return {
    dateIso,
    mentorId: args.mentorId,
    steps,
    verdict,
    firstFailingStep: firstFail?.name,
    tableText,
  };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  const cliArgs = parseStatusArgs(process.argv.slice(2));
  runStatusChecks(cliArgs)
    .then((report) => {
      console.log(report.tableText);
      process.exit(report.verdict === 'WORKING' ? 0 : 1);
    })
    .catch((err) => {
      console.error('Status check failed unexpectedly:', err instanceof Error ? err.message : 'unknown');
      process.exit(1);
    });
}
