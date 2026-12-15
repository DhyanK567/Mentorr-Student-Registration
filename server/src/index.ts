import cron from 'node-cron';
import { loadServerEnv } from './config/env.js';
import { DEFAULT_FIELD_MAP } from './config/fieldMap.js';
import { closeMongo, connectMongo } from './db/mongo.js';
import { createApp } from './app.js';
import { runLeetCodeRefreshJob } from './jobs/refreshLeetCode.js';
import { createLeetCodeRouter } from './routes/leetcode.js';
import { createMentorsRouter } from './routes/mentors.js';
import { createRegisterRouter } from './routes/register.js';
import { LeetCodeService } from './services/leetcodeService.js';
import { createStorageAdapter } from './storage/storageAdapter.js';
import { sanitizeErrorMessage } from './utils/errors.js';
import { createLogger } from './utils/logger.js';

async function bootstrap() {
  const env = loadServerEnv();
  const logger = createLogger();
  const db = await connectMongo(env);
  const leetcodeService = new LeetCodeService({
    ttlMinutes: env.leetcodeCacheTtlMinutes,
  });
  const storage = createStorageAdapter(env);

  const app = createApp({
    env,
    db,
    fieldMap: DEFAULT_FIELD_MAP,
    logger,
    mountRoutes: ({ app: expressApp, mentorsLimiter, leetcodeLimiter, registerLimiter }) => {
      expressApp.use(
        '/api/mentors',
        mentorsLimiter,
        createMentorsRouter({
          db,
          mentorIdPattern: env.mentorIdPattern,
          fieldMap: DEFAULT_FIELD_MAP,
        }),
      );
      expressApp.use(
        '/api/leetcode',
        leetcodeLimiter,
        createLeetCodeRouter(leetcodeService),
      );
      expressApp.use(
        '/api/mentees',
        registerLimiter,
        createRegisterRouter({
          db,
          mentorIdPattern: env.mentorIdPattern,
          fieldMap: DEFAULT_FIELD_MAP,
          leetcodeService,
          storage,
        }),
      );
    },
  });

  let cronTask: ReturnType<typeof cron.schedule> | null = null;
  if (env.enableCron) {
    cronTask = cron.schedule('0 2 * * *', () => {
      if (!DEFAULT_FIELD_MAP.confirmed) {
        logger.warn('Skipping scheduled LeetCode refresh: field mapping not confirmed');
        return;
      }
      void runLeetCodeRefreshJob({
        db,
        leetcodeService,
        fieldMap: DEFAULT_FIELD_MAP,
        logger,
      }).catch(() => {
        logger.error('Scheduled LeetCode refresh failed');
      });
    });
  }

  const server = app.listen(env.port, '0.0.0.0', () => {
    logger.info({ port: env.port, host: '0.0.0.0' }, 'Mentorr registration server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    cronTask?.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeMongo();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error(sanitizeErrorMessage(err, 'Server startup failed.'));
  process.exit(1);
});
