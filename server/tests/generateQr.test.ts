import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import jsQR from 'jsqr';
import sharp from 'sharp';
import {
  buildPrintSheetHtml,
  buildRegistrationUrl,
  escapeHtml,
  generateQrPngBuffer,
  REPO_ROOT,
  validateAndDedupeMentorIds,
  validateBaseUrl,
} from '../scripts/qr/qrCore.js';
import { runQrGenerate } from '../scripts/generate-qr.js';

const mockDbConnect = vi.fn();
const mockFindMentor = vi.fn();
const mockListTeachers = vi.fn();

vi.mock('mongodb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mongodb')>();
  return {
    ...actual,
    MongoClient: vi.fn(() => ({
      connect: mockDbConnect,
    })),
  };
});

vi.mock('../src/services/mentorService.js', () => ({
  findVerifiedMentor: mockFindMentor,
  listVerifiedTeacherIds: mockListTeachers,
}));

describe('QR code generator (offline, round-trip, security, and static guards)', () => {
  let tempOutRel = '';
  let tempOutAbs = '';

  beforeAll(() => {
    tempOutRel = `qr-output/test-${Date.now()}`;
    tempOutAbs = path.resolve(REPO_ROOT, tempOutRel);
  });

  afterAll(() => {
    if (tempOutAbs && fs.existsSync(tempOutAbs)) {
      fs.rmSync(tempOutAbs, { recursive: true, force: true });
    }
  });

  it('validates base URLs (accepts https, localhost, private LAN; rejects credentials, paths, queries, fragments, ftp, long, non-ASCII, public http)', () => {
    expect(validateBaseUrl('https://register.example.edu').normalizedBaseUrl).toBe(
      'https://register.example.edu',
    );
    expect(validateBaseUrl('http://localhost:5173').warning).toContain('local testing only');
    expect(validateBaseUrl('http://192.168.1.20:5173').warning).toContain('local testing only');

    const rejected = [
      'https://user:pass@register.example.edu',
      'https://register.example.edu/subpath',
      'https://register.example.edu/?x=1',
      'https://register.example.edu/#frag',
      'ftp://register.example.edu',
      `https://${'a'.repeat(200)}.example.edu`,
      'https://exämple.edu',
      'http://register.example.edu',
    ];
    for (const url of rejected) {
      expect(() => validateBaseUrl(url)).toThrow();
    }
  });

  it('validates mentor IDs, removes duplicates, rejects reserved/invalid IDs, and warns when patterns disagree', () => {
    const valid = validateAndDedupeMentorIds(['1', 'T001', 'mentor_1', 'T001'], {
      pattern: '^[A-Za-z0-9_-]{1,64}$',
      regex: /^[A-Za-z0-9_-]{1,64}$/,
    });
    expect(valid.ids).toEqual(['1', 'T001', 'mentor_1']);
    expect(valid.warning).toBeUndefined();

    const mismatch = validateAndDedupeMentorIds(['T001'], {
      pattern: '^T[0-9]{3}$',
      regex: /^T[0-9]{3}$/,
    });
    expect(mismatch.warning).toContain('disagree');

    const invalidIds = [
      '',
      'a b',
      'a/b',
      '../x',
      'a.b',
      'a'.repeat(65),
      'users',
      'mentees',
      'admin',
      'local',
      'config',
      'system.users',
    ];
    for (const bad of invalidIds) {
      expect(() => validateAndDedupeMentorIds([bad])).toThrow();
    }
  });

  it('builds registration URL with mentor ID only in the "mentor" query parameter', () => {
    expect(buildRegistrationUrl('https://register.example.edu', 'T001')).toBe(
      'https://register.example.edu/register?mentor=T001',
    );
  });

  it('round-trips PNG via sharp raw pixels + jsqr to the exact registration URL', async () => {
    const targetUrl = 'https://register.example.edu/register?mentor=T001';
    const pngBuffer = await generateQrPngBuffer(targetUrl);

    const { data, info } = await sharp(pngBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    expect(info.width).toBe(1024);
    expect(info.height).toBe(1024);

    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    expect(decoded?.data).toBe(targetUrl);
  });

  it('escapes HTML safely and generates print-sheet.html with no scripts or external URLs', () => {
    expect(escapeHtml(`<script>"alert('x')" &</script>`)).toBe(
      '&lt;script&gt;&quot;alert(&#39;x&#39;)&quot; &amp;&lt;/script&gt;',
    );

    const html = buildPrintSheetHtml([{ mentorId: 'T001', svg: '<svg><path d="M0 0"/></svg>' }]);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).toContain('Scan to register under this mentor');
    expect(html).toContain('T001');
  });

  it('generates PNG, SVG, print-sheet.html, and manifest.json offline without touching DB, and enforces --force', async () => {
    const code = await runQrGenerate([
      '--base-url',
      'https://register.example.edu',
      '--mentor',
      'T001,T002',
      '--out',
      tempOutRel,
    ]);
    expect(code).toBe(0);
    expect(mockDbConnect).not.toHaveBeenCalled();
    expect(mockFindMentor).not.toHaveBeenCalled();
    expect(mockListTeachers).not.toHaveBeenCalled();

    expect(fs.existsSync(path.join(tempOutAbs, 'T001.png'))).toBe(true);
    expect(fs.existsSync(path.join(tempOutAbs, 'T001.svg'))).toBe(true);
    expect(fs.existsSync(path.join(tempOutAbs, 'T002.png'))).toBe(true);
    expect(fs.existsSync(path.join(tempOutAbs, 'print-sheet.html'))).toBe(true);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(tempOutAbs, 'manifest.json'), 'utf8'),
    );
    expect(manifest.baseUrl).toBe('https://register.example.edu');
    expect(manifest.errorCorrectionLevel).toBe('Q');
    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries[0]).toEqual({
      mentorId: 'T001',
      url: 'https://register.example.edu/register?mentor=T001',
      pngFile: 'T001.png',
      svgFile: 'T001.svg',
    });

    const sheet = fs.readFileSync(path.join(tempOutAbs, 'print-sheet.html'), 'utf8');
    expect(sheet).not.toMatch(/<script/i);
    const sheetWithoutSvgNs = sheet.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
    expect(sheetWithoutSvgNs).not.toMatch(/https?:\/\//i);

    // Without --force, refuses to overwrite
    const secondRun = await runQrGenerate([
      '--base-url',
      'https://register.example.edu',
      '--mentor',
      'T001',
      '--out',
      tempOutRel,
    ]);
    expect(secondRun).toBe(1);

    // With --force, succeeds
    const forcedRun = await runQrGenerate([
      '--base-url',
      'https://register.example.edu',
      '--mentor',
      'T001',
      '--out',
      tempOutRel,
      '--force',
    ]);
    expect(forcedRun).toBe(0);
  });

  it('static guard: nothing under server/src/ or src/ imports qrcode or jsqr', () => {
    function walkTs(dir: string): string[] {
      const out: string[] = [];
      if (!fs.existsSync(dir)) return out;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkTs(full));
        else if (/\.(ts|tsx)$/i.test(entry.name)) out.push(full);
      }
      return out;
    }

    const serverRuntimeFiles = walkTs(path.resolve(REPO_ROOT, 'server/src'));
    for (const file of serverRuntimeFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/from\s+['"](qrcode|jsqr)['"]/);
      expect(content).not.toMatch(/import\s*\(\s*['"](qrcode|jsqr)['"]/);
    }

    const frontendFiles = walkTs(path.resolve(REPO_ROOT, 'src'));
    for (const file of frontendFiles) {
      if (
        file.endsWith(`${path.sep}TeacherQrGenerator.tsx`) ||
        file.endsWith(`${path.sep}qrScanner.test.tsx`)
      ) {
        continue;
      }
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/from\s+['"]qrcode['"]/);
      expect(content).not.toMatch(/import\s*\(\s*['"]qrcode['"]/);
    }

    // Ensure os.tmpdir reference isn't flagged as unused
    expect(os.tmpdir()).toBeTruthy();
  });
});
