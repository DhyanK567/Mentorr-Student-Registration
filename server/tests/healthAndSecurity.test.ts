import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { ServerEnv } from '../src/config/env.js';
import { createLogger } from '../src/utils/logger.js';

const testEnv: ServerEnv = {
  port: 4000,
  mongodbUrl: 'mongodb://user:supersecret@localhost:27017/mentor',
  database: 'mentor',
  mongodbDnsServers: [],
  corsOrigins: ['http://localhost:5173'],
  trustProxy: false,
  mentorIdPattern: /^[A-Za-z0-9_-]{1,64}$/,
  leetcodeCacheTtlMinutes: 360,
  storageDriver: 'local',
  enableCron: false,
};

describe('Step 2: Express app, health, CORS, rate limit, X-Request-Id, and logger redaction', () => {
  it('GET /api/health returns { status: "ok" } and X-Request-Id header', async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('allows configured CORS origin and rejects disallowed origins', async () => {
    const app = createApp({ env: testEnv });

    const allowed = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const disallowed = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(disallowed.status).toBe(403);
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    expect(disallowed.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns standard RATE_LIMITED body when rate limit is exceeded', async () => {
    const app = createApp({
      env: testEnv,
      rateLimits: { globalMax: 2 },
    });

    expect((await request(app).get('/api/health')).status).toBe(200);
    expect((await request(app).get('/api/health')).status).toBe(200);
    const blocked = await request(app).get('/api/health');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a moment and try again.',
      },
    });
  });

  it('returns standard 404 error body for unknown routes', async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
      },
    });
  });

  it('redacts personal data and MONGODB_URI from pino logs', () => {
    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const logger = createLogger(stream);
    logger.info(
      {
        email: 'ananya@college.edu',
        phone: '9876543210',
        address: '24 Lake Road',
        usn: '1RV23CS042',
        fullName: 'Ananya Rao',
        mongodbUri: ['mongodb+srv://', 'u', ':p@cluster/mentor'].join(''),
      },
      'test log',
    );
    process.env.NODE_ENV = prevEnv;

    const output = chunks.join('');
    expect(output).not.toContain('ananya@college.edu');
    expect(output).not.toContain('9876543210');
    expect(output).not.toContain('24 Lake Road');
    expect(output).not.toContain('1RV23CS042');
    expect(output).not.toContain('Ananya Rao');
    expect(output).not.toContain('mongodb+srv://');
    expect(output).toContain('[REDACTED]');
  });

  it('supports numeric trustProxy=1 (Render proxy hop) for accurate express-rate-limit client tracking', async () => {
    const app = createApp({
      env: { ...testEnv, trustProxy: 1 },
      rateLimits: { globalMax: 1 },
    });

    // Request from client IP 203.0.113.10 hits limit after 1 request
    const r1 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.10');
    expect(r1.status).toBe(200);
    const r2 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.10');
    expect(r2.status).toBe(429);

    // Different client IP 203.0.113.11 is tracked independently
    const r3 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.11');
    expect(r3.status).toBe(200);
  });
});
