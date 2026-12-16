import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ALLOWED_ENV_FILE = path.normalize('server/.env');
const ALLOWED_IMPORT_META_ENV = new Set([
  'VITE_USE_MOCK',
  'VITE_API_BASE_URL',
  'VITE_PUBLIC_APP_URL',
  'MODE',
  'DEV',
  'PROD',
  'BASE_URL',
  'SSR',
]);
const FORBIDDEN_VITE_SUBSTRINGS = ['PASSWORD', 'SECRET', 'TOKEN', 'URI', 'KEY'];

const errors = [];

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === 'dist' ||
      entry.name === 'storage'
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else {
      results.push(full);
    }
  }
  return results;
}

const allFiles = walk(ROOT);

// 1. Check for any real .env / .env.* files other than server/.env
for (const file of allFiles) {
  const base = path.basename(file);
  if ((base === '.env' || base.startsWith('.env.')) && !base.endsWith('.example')) {
    const rel = path.normalize(path.relative(ROOT, file));
    if (rel !== ALLOWED_ENV_FILE) {
      errors.push(`Disallowed real env file exists: ${rel}`);
    }
  }
}

// 2. Check git tracked .env* files (if inside a git repo)
if (fs.existsSync(path.join(ROOT, '.git'))) {
  try {
    const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
    for (const rel of tracked) {
      const base = path.basename(rel);
      if ((base === '.env' || base.startsWith('.env.')) && !base.endsWith('.example')) {
        errors.push(`Tracked .env file in git: ${rel}`);
      }
    }
  } catch {
    // Ignore if git is unavailable
  }
}

// 3. Check VITE_ variable names in env templates, scripts, and src/ (names only, never print values)
for (const file of allFiles) {
  const rel = path.relative(ROOT, file);
  const base = path.basename(file);
  const isSourceOrTemplate =
    rel.startsWith(`src${path.sep}`) ||
    base.endsWith('.example') ||
    base === 'package.json' ||
    base === 'vite.config.ts';

  if (!isSourceOrTemplate) continue;

  const content = fs.readFileSync(file, 'utf8');
  const viteVarMatches = content.matchAll(/\b(VITE_[A-Z0-9_]+)\b/g);
  for (const match of viteVarMatches) {
    const varName = match[1];
    for (const forbidden of FORBIDDEN_VITE_SUBSTRINGS) {
      if (varName.includes(forbidden)) {
        errors.push(`Forbidden VITE_ variable name "${varName}" referenced in ${rel}`);
        break;
      }
    }
  }
}

// 4. Check frontend src/ for any import.meta.env.<VAR> outside the allowlist
const srcDir = path.join(ROOT, 'src');
if (fs.existsSync(srcDir)) {
  for (const file of walk(srcDir)) {
    if (!/\.(ts|tsx|js|jsx)$/i.test(file)) continue;
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, 'utf8');
    const matches = content.matchAll(/\bimport\.meta\.env\.([A-Za-z0-9_]+)/g);
    for (const match of matches) {
      const varName = match[1];
      if (!ALLOWED_IMPORT_META_ENV.has(varName)) {
        errors.push(`Disallowed import.meta.env.${varName} read in ${rel}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error('ENV HYGIENE CHECK FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('ENV HYGIENE CHECK PASSED (names only verified; no disallowed env files or VITE_ vars).');
