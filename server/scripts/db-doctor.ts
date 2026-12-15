import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import {
  checkMongoUriShape,
  loadServerEnv,
  SERVER_ENV_PATH,
  type ServerEnv,
} from '../src/config/env.js';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';

const __filename = fileURLToPath(import.meta.url);

export function mapDoctorDriverError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;

  if (/authentication failed|bad auth/i.test(msg) || code === 18 || code === 8000) {
    return 'Authentication failed. Check the database user, URL-encoded password in server/.env, and confirm the user has the menteeRegistrationRole.';
  }

  if (
    /ServerSelectionTimeoutError|timed out|ETIMEDOUT|ECONNREFUSED/i.test(msg) ||
    (err instanceof Error && err.name === 'MongoServerSelectionError')
  ) {
    return 'Connection timed out during server selection. Add your current public IP to MongoDB Atlas Network Access (IP allowlist).';
  }

  return 'MongoDB driver connection or ping failed. Check MONGODB_URL and Atlas cluster status.';
}

export function mapDoctorAuthError(
  err: unknown,
  command: string,
  collection: string,
): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;

  if (/not authorized/i.test(msg) || code === 13) {
    return `Not authorized to run "${command}" on "${collection}". Grant the required read privilege on the ${DEFAULT_FIELD_MAP.databaseName} database.`;
  }

  return `Command "${command}" on "${collection}" failed.`;
}

function checkTcpPort(host: string, port: number, timeoutMs = 5000): Promise<boolean> {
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

async function fetchPublicIp(timeoutMs = 5000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.ipify.org', { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.text()).trim();
  } finally {
    clearTimeout(timer);
  }
}

function failAndStop(step: string, detail: string, fix: string): never {
  console.log(`[FAIL] ${step}: ${detail}`);
  console.log(`       Fix: ${fix}`);
  console.log(`NOT READY: ${step}`);
  process.exit(1);
}

export async function runDbDoctor(): Promise<void> {
  // a. server/.env exists and loads
  let env: ServerEnv;
  try {
    env = loadServerEnv(SERVER_ENV_PATH);
    console.log('[OK]   a. env: server/.env loaded and validated.');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load server/.env';
    failAndStop('a. env', msg, 'Create or fix server/.env based on server/.env.example.');
  }

  // b. URL shape rules
  const uriShape = checkMongoUriShape(env.mongodbUrl, env.database);
  if (!uriShape.ok || !uriShape.hosts || uriShape.hosts.length === 0) {
    failAndStop(
      'b. url-shape',
      uriShape.errors.join(' '),
      `Update MONGODB_URL in server/.env to match mongodb+srv://<USER>:<PASSWORD>@<HOST>/${env.database}.`,
    );
  }
  console.log(`[OK]   b. url-shape: MONGODB_URL passed all format checks (${uriShape.scheme}).`);

  // c. DNS resolution
  const resolverLabel =
    env.mongodbDnsServers.length > 0
      ? `configured resolver (${env.mongodbDnsServers.join(', ')})`
      : 'system DNS resolver';

  let tcpTargets: Array<{ host: string; port: number }> = [];
  if (uriShape.scheme === 'mongodb+srv') {
    const srvHost = uriShape.hosts[0].split(':')[0];
    try {
      const records = await dns.resolveSrv(`_mongodb._tcp.${srvHost}`);
      if (!records || records.length === 0) {
        failAndStop(
          'c. dns',
          `No SRV records returned by ${resolverLabel}.`,
          'Set MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8 in server/.env or use a non-SRV mongodb:// URL.',
        );
      }
      tcpTargets = records.map((r) => ({ host: r.name, port: r.port || 27017 }));
      console.log(
        `[OK]   c. dns: SRV resolved via ${resolverLabel} (${tcpTargets.length} host(s) found).`,
      );
    } catch {
      failAndStop(
        'c. dns',
        `SRV lookup failed using ${resolverLabel}.`,
        'Set MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8 in server/.env or switch to the non-SRV mongodb:// connection string.',
      );
    }
  } else {
    tcpTargets = uriShape.hosts.map((h) => {
      const [host, portStr] = h.split(':');
      return { host, port: portStr ? Number(portStr) : 27017 };
    });
    console.log(`[OK]   c. dns: Non-SRV URL (${tcpTargets.length} host(s) configured).`);
  }

  // d. TCP reachability on port 27017
  const tcpResults = await Promise.all(
    tcpTargets.map((t) => checkTcpPort(t.host, t.port, 5000)),
  );
  const reachableCount = tcpResults.filter(Boolean).length;
  if (reachableCount === 0) {
    failAndStop(
      'd. tcp',
      `reachable: 0 of ${tcpTargets.length} on port 27017.`,
      'Your network, VPN, or firewall blocks port 27017. Try a phone hotspot or disable VPN.',
    );
  }
  console.log(`[OK]   d. tcp: reachable: ${reachableCount} of ${tcpTargets.length} on port 27017.`);

  // e. Public IP check
  try {
    const publicIp = await fetchPublicIp(5000);
    console.log(`[OK]   e. public-ip: ${publicIp} (this must be in Atlas Network Access).`);
  } catch {
    failAndStop(
      'e. public-ip',
      'Could not fetch public IP from api.ipify.org within 5 seconds.',
      'Check outbound HTTPS access, then verify your current IP in MongoDB Atlas Network Access.',
    );
  }

  // f. Driver connection & ping
  const client = new MongoClient(env.mongodbUrl, {
    serverSelectionTimeoutMS: 8000,
    readPreference: 'secondaryPreferred',
  });

  try {
    await client.connect();
    const db = client.db(env.database);
    await db.command({ ping: 1 });
    console.log('[OK]   f. driver: Connected and ping succeeded.');

    // g. Authorization checks on teacher collection (never print any document)
    const teacherColName = DEFAULT_FIELD_MAP.collections.users;
    let currentCmd = 'listCollections';
    let currentCol = env.database;
    try {
      const cols = await db.listCollections({}, { nameOnly: true }).toArray();
      const names = new Set(cols.map((c) => c.name));
      if (!names.has(teacherColName)) {
        failAndStop(
          'g. auth',
          `Required teacher collection "${teacherColName}" does not exist in "${env.database}".`,
          `Verify you are pointing at the existing "${DEFAULT_FIELD_MAP.databaseName}" database containing "${teacherColName}".`,
        );
      }

      const teacherCol = db.collection(teacherColName);
      currentCmd = 'countDocuments';
      currentCol = teacherColName;
      await teacherCol.countDocuments();

      currentCmd = 'find';
      currentCol = teacherColName;
      await teacherCol.find({}, { projection: { _id: 1 } }).limit(1).toArray();

      console.log(
        `[OK]   g. auth: listCollections, countDocuments, and find authorized on ${teacherColName}.`,
      );
    } catch (err) {
      failAndStop(
        'g. auth',
        mapDoctorAuthError(err, currentCmd, currentCol),
        `Update the database user privileges in MongoDB Atlas to allow find and listCollections on ${env.database}.`,
      );
    }
  } catch (err) {
    failAndStop(
      'f. driver',
      mapDoctorDriverError(err),
      'Check MONGODB_URL credentials, menteeRegistrationRole, and Atlas IP allowlist.',
    );
  } finally {
    await client.close();
  }

  // h. Final verdict
  console.log('READY for db:inspect');
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  runDbDoctor().catch(() => {
    console.log('NOT READY: unexpected error');
    process.exit(1);
  });
}
