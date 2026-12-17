
import crypto from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import type { Db } from 'mongodb';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import type { ServerEnv } from './config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from './config/fieldMap.js';
import { AppError } from './utils/errors.js';
import { createLogger } from './utils/logger.js';

export interface AppRateLimitOverrides {
  globalMax?: number;
  mentorsMax?: number;
  leetcodeMax?: number;
  registerMax?: number;
}

export interface CreateAppOptions {
  env: ServerEnv;
  db?: Db;
  fieldMap?: FieldMap;
  logger?: pino.Logger;
  rateLimits?: AppRateLimitOverrides;
  mountRoutes?: (ctx: {
    app: express.Express;
    env: ServerEnv;
    db?: Db;
    fieldMap: FieldMap;
    mentorsLimiter: express.RequestHandler;
    leetcodeLimiter: express.RequestHandler;
    registerLimiter: express.RequestHandler;
  }) => void;
}

function makeLimiter(windowMs: number, max: number) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait a moment and try again.',
        },
      });
    },
  });
}

export function createApp(options: CreateAppOptions): express.Express {
  const {
    env,
    db,
    fieldMap = DEFAULT_FIELD_MAP,
    logger = createLogger(),
    rateLimits,
    mountRoutes,
  } = options;

  const app = express();
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      hsts:
        process.env.NODE_ENV === 'production'
          ? { maxAge: 31536000, includeSubDomains: true }
          : false,
    }),
  );

  // Request ID header on every response
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = crypto.randomUUID();
    (req as Request & { id: string }).id = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as Request & { id?: string }).id ?? crypto.randomUUID(),
      customProps: () => ({}),
    }),
  );

  const allowedOrigins = new Set(env.corsOrigins);
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser / same-origin requests without an Origin header
        if (!origin) {
          callback(null, false);
          return;
        }
        if (allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError('VALIDATION_ERROR', 403, 'Origin not allowed.'));
      },
      methods: ['GET', 'POST'],
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '10kb' }));

  const globalLimiter = makeLimiter(15 * 60 * 1000, rateLimits?.globalMax ?? 100);
  const mentorsLimiter = makeLimiter(15 * 60 * 1000, rateLimits?.mentorsMax ?? 60);
  const leetcodeLimiter = makeLimiter(15 * 60 * 1000, rateLimits?.leetcodeMax ?? 30);
  const registerLimiter = makeLimiter(60 * 60 * 1000, rateLimits?.registerMax ?? 10);

  app.use(globalLimiter);

  // Backend root endpoint
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      application: 'Mentorr API',
      status: 'running',
      message: 'Mentorr backend is working successfully.',
      endpoints: {
        health: '/api/health',
        teacherVerification: '/api/mentors/:id',
        registration: '/api/mentees/register',
      },
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  if (mountRoutes) {
    mountRoutes({
      app,
      env,
      db,
      fieldMap,
      mentorsLimiter,
      leetcodeLimiter,
      registerLimiter,
    });
  }

  // 404 handler using the standard error contract
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
      },
    });
  });

  // Central error handler: never exposes stack traces, queries, hostnames, or PII
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json(err.toBody());
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'File exceeds 2 MB. Try a smaller image.',
            fields: { photo: 'File exceeds 2 MB. Try a smaller image.' },
          },
        });
        return;
      }
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid file upload request.',
        },
      });
      return;
    }

    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request payload is too large.',
        },
      });
      return;
    }

    req.log?.error({ errCode: 'UNHANDLED_ERROR' }, 'Unhandled request error');
    res.status(500).json({
      error: {
        code: 'SERVER_ERROR',
        message: 'Something went wrong on our side. Please try again.',
      },
    });
  });

  return app;
}

export type RouteMountFn = (router: Router) => void;
