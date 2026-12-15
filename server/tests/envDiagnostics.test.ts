import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectEnvFile, loadServerEnv } from '../src/config/env.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mentorr-env-diag-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('inspectEnvFile and loadServerEnv diagnostics (temp files only, no secrets)', () => {
  const SECRET_PASS = 'superSecretPass987';
  const SAMPLE_URL = `mongodb+srv://app_user:${SECRET_PASS}@cluster0.example.mongodb.net/mentor`;

  it('tolerates UTF-8 BOM, CRLF line endings, and spaces around variable names', () => {
    const dir = makeTempDir();
    const envPath = path.join(dir, '.env');
    const content = `  MONGODB_URL  = ${SAMPLE_URL}\r\n  DATABASE = mentor\r\n`;
    const bomBuf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(content, 'utf8')]);
    fs.writeFileSync(envPath, bomBuf);

    const info = inspectEnvFile(envPath);
    expect(info.exists).toBe(true);
    expect(info.sizeBytes).toBe(bomBuf.length);
    expect(info.encoding).toBe('UTF-8 with BOM');
    expect(info.lineEndings).toBe('CRLF');
    expect(info.variableNames).toEqual(['MONGODB_URL', 'DATABASE']);
    expect(info.warnings.some((w) => w.includes('BOM'))).toBe(true);
    expect(info.warnings.some((w) => w.includes('whitespace'))).toBe(true);
    expect(JSON.stringify(info)).not.toContain(SECRET_PASS);

    const loaded = loadServerEnv(envPath, 'mentor');
    expect(loaded.database).toBe('mentor');
    expect(loaded.mongodbUrl).toBe(SAMPLE_URL);
  });

  it('detects UTF-16 LE and BE files and fails clearly without rewriting the file', () => {
    const dir = makeTempDir();
    const envLe = path.join(dir, '.env');
    const rawText = `MONGODB_URL=${SAMPLE_URL}\nDATABASE=mentor\n`;
    const leBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(rawText, 'utf16le')]);
    fs.writeFileSync(envLe, leBuf);

    const infoLe = inspectEnvFile(envLe);
    expect(infoLe.encoding).toBe('UTF-16 LE');
    expect(infoLe.warnings.some((w) => w.includes('UTF-16'))).toBe(true);
    expect(JSON.stringify(infoLe)).not.toContain(SECRET_PASS);

    let errLe = '';
    try {
      loadServerEnv(envLe, 'mentor');
    } catch (e) {
      errLe = e instanceof Error ? e.message : '';
    }
    expect(errLe).toContain('UTF-16');
    expect(errLe).toContain('re-save it as UTF-8');
    expect(errLe).not.toContain(SECRET_PASS);
    expect(fs.readFileSync(envLe)).toEqual(leBuf);

    const envBe = path.join(dir, '.env.be');
    const swapped = Buffer.from(rawText, 'utf16le');
    swapped.swap16();
    const beBuf = Buffer.concat([Buffer.from([0xfe, 0xff]), swapped]);
    fs.writeFileSync(envBe, beBuf);

    const infoBe = inspectEnvFile(envBe);
    expect(infoBe.encoding).toBe('UTF-16 BE');
    expect(JSON.stringify(infoBe)).not.toContain(SECRET_PASS);
    expect(() => loadServerEnv(envBe, 'mentor')).toThrow(/re-save it as UTF-8/);
  });

  it('reports stray .env.txt files when .env is missing or incomplete without leaking values', () => {
    const dir = makeTempDir();
    const envPath = path.join(dir, '.env');
    const strayPath = path.join(dir, '.env.txt');
    fs.writeFileSync(strayPath, `MONGODB_URL=${SAMPLE_URL}\nDATABASE=mentor\n`, 'utf8');

    const infoMissing = inspectEnvFile(envPath);
    expect(infoMissing.exists).toBe(false);
    expect(infoMissing.otherEnvFiles).toEqual(['.env.txt']);
    expect(infoMissing.warnings.some((w) => w.includes('.env.txt found; rename it to .env'))).toBe(
      true,
    );

    let missingMsg = '';
    try {
      loadServerEnv(envPath, 'mentor');
    } catch (e) {
      missingMsg = e instanceof Error ? e.message : '';
    }
    expect(missingMsg).toContain('.env.txt found; rename it to .env');
    expect(missingMsg).not.toContain(SECRET_PASS);
  });

  it('reports old names, export prefix, empty values, and duplicates without ever exposing values', () => {
    const dir = makeTempDir();
    const envPath = path.join(dir, '.env');
    fs.writeFileSync(
      envPath,
      [
        `export MONGODB_URI=${SAMPLE_URL}`,
        'MONGODB_URL=',
        'DATABASE=mentor',
        'DATABASE=mentor',
      ].join('\n'),
      'utf8',
    );

    const info = inspectEnvFile(envPath);
    expect(info.lineEndings).toBe('LF');
    expect(info.variableNames).toEqual(['MONGODB_URI', 'MONGODB_URL', 'DATABASE']);
    expect(info.warnings.some((w) => w.includes('export '))).toBe(true);
    expect(info.warnings.some((w) => w.includes('Duplicate variable name: DATABASE'))).toBe(true);
    expect(info.warnings.some((w) => w.includes('MONGODB_URL is empty'))).toBe(true);
    expect(JSON.stringify(info)).not.toContain(SECRET_PASS);
    expect(JSON.stringify(info)).not.toContain('mongodb+srv://');

    let errMsg = '';
    try {
      loadServerEnv(envPath, 'mentor');
    } catch (e) {
      errMsg = e instanceof Error ? e.message : '';
    }
    expect(errMsg).toContain('Missing required environment variable(s) in server/.env: MONGODB_URL');
    expect(errMsg).toContain('MONGODB_URI, MONGODB_URL, DATABASE');
    expect(errMsg).toContain('rename MONGODB_URI to MONGODB_URL and MONGODB_DB to DATABASE in server/.env');
    expect(errMsg).not.toContain(SECRET_PASS);
    expect(errMsg).not.toContain('mongodb+srv://');
  });

  it('accepts TRUST_PROXY=1 (Render 1 hop) and rejects boolean TRUST_PROXY=true', () => {
    const dir = makeTempDir();
    const envOk = path.join(dir, '.env.ok');
    fs.writeFileSync(
      envOk,
      `MONGODB_URL=${SAMPLE_URL}\nDATABASE=mentor\nTRUST_PROXY=1\n`,
      'utf8',
    );
    expect(loadServerEnv(envOk, 'mentor').trustProxy).toBe(1);

    const envBad = path.join(dir, '.env.bad');
    fs.writeFileSync(
      envBad,
      `MONGODB_URL=${SAMPLE_URL}\nDATABASE=mentor\nTRUST_PROXY=true\n`,
      'utf8',
    );
    expect(() => loadServerEnv(envBad, 'mentor')).toThrow(/hop count/i);
  });
});
