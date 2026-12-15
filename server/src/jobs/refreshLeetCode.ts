import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from 'mongodb';
import type pino from 'pino';
import { loadServerEnv } from '../config/env.js';
import {
  assertFieldMappingConfirmed,
  DEFAULT_FIELD_MAP,
  type FieldMap,
} from '../config/fieldMap.js';
import { closeMongo, connectMongo, getMenteesCollection } from '../db/mongo.js';
import { LeetCodeService } from '../services/leetcodeService.js';
import { createLogger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const STALE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_DELAY_MS = 1000;

export interface RefreshResult {
  processed: number;
  updated: number;
  failed: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Refreshes LeetCode stats for mentees created by this service across all existing
 * per-mentor collections (filtered by registration_source in the query itself).
 * Updates ONLY leetcode_stats and updated_at.
 */
export async function runLeetCodeRefreshJob(options: {
  db: Db;
  leetcodeService: LeetCodeService;
  fieldMap?: FieldMap;
  logger?: pino.Logger;
  batchSize?: number;
  delayMs?: number;
}): Promise<RefreshResult> {
  const {
    db,
    leetcodeService,
    fieldMap = DEFAULT_FIELD_MAP,
    logger = createLogger(),
    batchSize = DEFAULT_BATCH_SIZE,
    delayMs = DEFAULT_DELAY_MS,
  } = options;

  assertFieldMappingConfirmed(fieldMap);

  const m = fieldMap.mentees;
  const cutoff = new Date(Date.now() - STALE_MS);
  const menteesCol = getMenteesCollection(db, fieldMap);

  const query: Record<string, unknown> = {
    [m.registrationSource]: m.registrationSourceValue,
    [m.leetcodeUsername]: { $type: 'string', $ne: '' },
    $or: [
      { [`${m.leetcodeStats}.last_synced`]: { $lt: cutoff } },
      { [`${m.leetcodeStats}.last_synced`]: { $exists: false } },
    ],
  };

  let processed = 0;
  let updated = 0;
  let failed = 0;

  const candidates = await menteesCol
    .find(query, {
      projection: {
        _id: 1,
        [m.leetcodeUsername]: 1,
      },
    })
    .limit(batchSize)
    .toArray();

  for (const doc of candidates) {
    const username = doc[m.leetcodeUsername];
    if (typeof username !== 'string' || !username.trim()) {
      continue;
    }

    processed += 1;
    try {
      const stats = await leetcodeService.getProfile(username);
      const now = new Date();
      await menteesCol.updateOne(
        { _id: doc._id, [m.registrationSource]: m.registrationSourceValue },
        {
          $set: {
            [m.leetcodeStats]: {
              total: stats.total,
              easy: stats.easy,
              medium: stats.medium,
              hard: stats.hard,
              last_synced: new Date(stats.lastSynced),
            },
            [m.updatedAt]: now,
          },
        },
      );
      updated += 1;
    } catch {
      failed += 1;
    }

    if (delayMs > 0 && processed < batchSize) {
      await sleep(delayMs);
    }
  }

  logger.info({ processed, updated, failed }, 'LeetCode refresh job finished');
  return { processed, updated, failed };
}

async function main() {
  const env = loadServerEnv();
  const logger = createLogger();
  const db = await connectMongo(env);

  try {
    const leetcodeService = new LeetCodeService({
      ttlMinutes: env.leetcodeCacheTtlMinutes,
    });
    const result = await runLeetCodeRefreshJob({
      db,
      leetcodeService,
      fieldMap: DEFAULT_FIELD_MAP,
      logger,
    });
    console.log(JSON.stringify(result));
  } finally {
    await closeMongo();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'LeetCode refresh job failed.');
    process.exit(1);
  });
}
