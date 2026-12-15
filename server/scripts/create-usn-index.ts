import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { applyDnsServers, loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP } from '../src/config/fieldMap.js';
import { getMenteesCollection } from '../src/db/mongo.js';

const __filename = fileURLToPath(import.meta.url);

function printUsage(): void {
  console.log('Usage from PowerShell (one-time admin setup):');
  console.log('  $env:MONGODB_ADMIN_URI = Read-Host "Enter MONGODB_ADMIN_URI"');
  console.log('  npm run db:index');
  console.log('  npm run db:index -- --confirm');
}

async function main() {
  const adminUri = process.env.MONGODB_ADMIN_URI?.trim() ?? '';
  const hasConfirm = process.argv.includes('--confirm');

  if (!adminUri) {
    console.error('ERROR: MONGODB_ADMIN_URI is not set in the shell environment.');
    printUsage();
    process.exit(1);
  }

  // Apply configured DNS servers (e.g. MONGODB_DNS_SERVERS) before constructing MongoClient
  try {
    loadServerEnv();
  } catch {
    const fallbackDns = (process.env.MONGODB_DNS_SERVERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    applyDnsServers(fallbackDns);
  }

  const client = new MongoClient(adminUri, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const db = client.db(DEFAULT_FIELD_MAP.databaseName);
    const menteesColName = DEFAULT_FIELD_MAP.collections.mentees;
    const usnField = DEFAULT_FIELD_MAP.mentees.usn;

    const existingCols = new Set(
      (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name),
    );

    const col = getMenteesCollection(db, DEFAULT_FIELD_MAP);
    const usnCounts = new Map<string, number>();

    if (existingCols.has(menteesColName)) {
      const cursor = col.find({}, { projection: { _id: 0, [usnField]: 1 } });
      for await (const doc of cursor) {
        const raw = doc[usnField];
        if (typeof raw === 'string' && raw.trim().length > 0) {
          const key = raw.trim().toUpperCase();
          usnCounts.set(key, (usnCounts.get(key) ?? 0) + 1);
        }
      }
    }

    let dupGroups = 0;
    let extraDocs = 0;
    for (const count of usnCounts.values()) {
      if (count > 1) {
        dupGroups += 1;
        extraDocs += count - 1;
      }
    }

    console.log(
      `Collection "${menteesColName}" duplicate USN check: ${dupGroups} duplicate group(s), ${extraDocs} extra document(s).`,
    );

    if (dupGroups > 0) {
      console.error(
        `Cannot create unique USN index on "${menteesColName}" while duplicate USNs exist.`,
      );
      process.exit(1);
    }

    if (!hasConfirm) {
      console.log(
        `Dry run for "${menteesColName}" (no index created). Pass --confirm to create the index.`,
      );
      return;
    }

    if (!existingCols.has(menteesColName)) {
      await db.createCollection(menteesColName);
    }

    const indexName = await col.createIndex(
      { [usnField]: 1 },
      {
        unique: true,
        collation: { locale: 'en', strength: 2 },
        name: 'uniq_mentees_usn_ci',
      },
    );
    console.log(`Created unique case-insensitive index on "${menteesColName}": ${indexName}`);
  } finally {
    await client.close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'db:index failed');
    process.exit(1);
  });
}
