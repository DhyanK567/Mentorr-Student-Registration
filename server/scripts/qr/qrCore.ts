import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const DEFAULT_QR_OUT_DIR = path.resolve(REPO_ROOT, 'qr-output');

export const BACKEND_MENTOR_ID_PATTERN = '^[A-Za-z0-9_-]{1,64}$';
export const BACKEND_MENTOR_ID_REGEX = new RegExp(BACKEND_MENTOR_ID_PATTERN);
const RESERVED_MENTOR_IDS = new Set(['users', 'mentees', 'admin', 'local', 'config']);
const MAX_BASE_URL_LENGTH = 200;
const MAX_IDS_FILE_COUNT = 500;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1') return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4Match) return false;

  const octets = ipv4Match.slice(1).map(Number);
  if (octets.some((o) => o < 0 || o > 255)) return false;

  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export interface BaseUrlValidationResult {
  normalizedBaseUrl: string;
  warning?: string;
}

export function validateBaseUrl(rawUrl: string): BaseUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('--base-url is required.');
  }
  if (trimmed.length > MAX_BASE_URL_LENGTH) {
    throw new Error(`--base-url must be at most ${MAX_BASE_URL_LENGTH} characters.`);
  }
  if (/[^\x20-\x7E]/.test(trimmed)) {
    throw new Error('--base-url must contain only ASCII characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('--base-url is not a valid URL.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('--base-url must not contain credentials.');
  }
  if (parsed.pathname !== '/') {
    throw new Error('--base-url must not have a path other than "/".');
  }
  if (parsed.search !== '') {
    throw new Error('--base-url must not contain a query string.');
  }
  if (parsed.hash !== '') {
    throw new Error('--base-url must not contain a fragment (#).');
  }

  if (parsed.protocol === 'https:') {
    return { normalizedBaseUrl: parsed.origin };
  }

  if (parsed.protocol === 'http:') {
    if (!isPrivateOrLocalHost(parsed.hostname)) {
      throw new Error(
        '--base-url with http:// is allowed only for localhost, 127.0.0.1, or private LAN IPv4 addresses.',
      );
    }
    return {
      normalizedBaseUrl: parsed.origin,
      warning: 'WARNING: http:// QR codes are for local testing only; use https:// for printing.',
    };
  }

  throw new Error('--base-url protocol must be https:// (or http:// for local testing).');
}

export function readFrontendMentorIdPattern(
  appConfigPath: string = path.resolve(REPO_ROOT, 'src/config/appConfig.ts'),
): { pattern: string; regex: RegExp } {
  try {
    const content = fs.readFileSync(appConfigPath, 'utf8');
    const match = /MENTOR_ID_REGEX:\s*\/([^/\n]+)\//.exec(content);
    if (match?.[1]) {
      return { pattern: match[1], regex: new RegExp(match[1]) };
    }
  } catch {
    // Fall back to backend pattern if frontend config cannot be read
  }
  return { pattern: BACKEND_MENTOR_ID_PATTERN, regex: BACKEND_MENTOR_ID_REGEX };
}

export function validateAndDedupeMentorIds(
  rawIds: string[],
  frontendRule: { pattern: string; regex: RegExp } = readFrontendMentorIdPattern(),
): { ids: string[]; warning?: string } {
  const warning =
    frontendRule.pattern !== BACKEND_MENTOR_ID_PATTERN
      ? `WARNING: Frontend MENTOR_ID_REGEX (/${frontendRule.pattern}/) and backend pattern (/${BACKEND_MENTOR_ID_PATTERN}/) disagree; enforcing the stricter intersection.`
      : undefined;

  if (rawIds.length === 0) {
    throw new Error('At least one mentor ID is required.');
  }

  const seen = new Set<string>();
  const deduped: string[] = [];

  for (const raw of rawIds) {
    const id = raw.trim();
    const lower = id.toLowerCase();

    if (
      !id ||
      !BACKEND_MENTOR_ID_REGEX.test(id) ||
      !frontendRule.regex.test(id) ||
      RESERVED_MENTOR_IDS.has(lower) ||
      lower.startsWith('system.')
    ) {
      throw new Error(`Invalid or reserved mentor ID: "${raw}"`);
    }

    if (!seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }

  return { ids: deduped, warning };
}

export function parseIdsFile(filePath: string): string[] {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`IDs file not found: ${filePath}`);
  }
  const content = fs.readFileSync(resolved, 'utf8');
  const ids: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    ids.push(trimmed);
  }
  if (ids.length === 0) {
    throw new Error('IDs file contains no mentor IDs.');
  }
  if (ids.length > MAX_IDS_FILE_COUNT) {
    throw new Error(`IDs file exceeds maximum of ${MAX_IDS_FILE_COUNT} IDs.`);
  }
  return ids;
}

export function buildRegistrationUrl(baseUrl: string, mentorId: string): string {
  const url = new URL('/register', baseUrl);
  url.searchParams.set('mentor', mentorId);
  return url.toString();
}

export function resolveSafeOutputDir(outArg?: string, repoRoot: string = REPO_ROOT): string {
  const target = outArg ? path.resolve(repoRoot, outArg) : path.resolve(repoRoot, 'qr-output');
  const normalizedRoot = path.resolve(repoRoot) + path.sep;
  if (target !== path.resolve(repoRoot) && !target.startsWith(normalizedRoot)) {
    throw new Error('--out directory must stay inside the repository.');
  }
  return target;
}

export async function generateQrPngBuffer(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: 'png',
    width: 1024,
    margin: 4,
    errorCorrectionLevel: 'Q',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}

export async function generateQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'Q',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}

export function buildPrintSheetHtml(
  items: Array<{ mentorId: string; svg: string }>,
): string {
  const cards = items
    .map(
      ({ mentorId, svg }) => `
      <article class="card">
        <div class="qr">${svg}</div>
        <p class="prompt">Scan to register under this mentor</p>
        <p class="mentor-id">${escapeHtml(mentorId)}</p>
      </article>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Mentor QR Codes — Print Sheet</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: system-ui, -apple-system, sans-serif;
      background: #ffffff;
      color: #0f172a;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 16px;
    }
    .card {
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 16px;
      text-align: center;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .qr svg {
      width: 180px;
      height: 180px;
      display: block;
      margin: 0 auto 12px;
    }
    .prompt {
      margin: 0 0 6px;
      font-size: 13px;
      color: #334155;
    }
    .mentor-id {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #0f172a;
    }
  </style>
</head>
<body>
  <main class="grid">
${cards}
  </main>
</body>
</html>
`;
}

export interface QrManifestEntry {
  mentorId: string;
  url: string;
  pngFile: string;
  svgFile: string;
}

export interface QrManifest {
  generatedAt: string;
  baseUrl: string;
  errorCorrectionLevel: 'Q';
  entries: QrManifestEntry[];
}
