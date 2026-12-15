/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function collectDistTextFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectDistTextFiles(full));
    } else if (/\.(js|css|html)$/i.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('Production bundle exclusion check (dist/)', () => {
  it('excludes T001, Developer Tools, DevToolsPanel, DevHomePage, and /dev/components from dist/', () => {
    const distDir = path.resolve(process.cwd(), 'dist');
    const files = collectDistTextFiles(distDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('T001');
      expect(content).not.toContain('Developer Tools');
      expect(content).not.toContain('DevToolsPanel');
      expect(content).not.toContain('DevHomePage');
      expect(content).not.toContain('/dev/components');
    }
  });
});
