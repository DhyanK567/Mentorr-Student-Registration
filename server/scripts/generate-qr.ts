import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPrintSheetHtml,
  buildRegistrationUrl,
  generateQrPngBuffer,
  generateQrSvg,
  parseIdsFile,
  resolveSafeOutputDir,
  validateAndDedupeMentorIds,
  validateBaseUrl,
  type QrManifest,
} from './qr/qrCore.js';

const __filename = fileURLToPath(import.meta.url);

export interface CliArgs {
  baseUrl?: string;
  mentorArg?: string;
  idsFile?: string;
  allTeachers: boolean;
  outDir?: string;
  verify: boolean;
  force: boolean;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    allTeachers: false,
    verify: false,
    force: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base-url' && argv[i + 1]) {
      args.baseUrl = argv[++i];
    } else if (arg.startsWith('--base-url=')) {
      args.baseUrl = arg.slice('--base-url='.length);
    } else if (arg === '--mentor' && argv[i + 1]) {
      args.mentorArg = argv[++i];
    } else if (arg.startsWith('--mentor=')) {
      args.mentorArg = arg.slice('--mentor='.length);
    } else if (arg === '--ids-file' && argv[i + 1]) {
      args.idsFile = argv[++i];
    } else if (arg.startsWith('--ids-file=')) {
      args.idsFile = arg.slice('--ids-file='.length);
    } else if (arg === '--out' && argv[i + 1]) {
      args.outDir = argv[++i];
    } else if (arg.startsWith('--out=')) {
      args.outDir = arg.slice('--out='.length);
    } else if (arg === '--all-teachers') {
      args.allTeachers = true;
    } else if (arg === '--verify') {
      args.verify = true;
    } else if (arg === '--force') {
      args.force = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return args;
}

class DbCliError extends Error {}

async function fetchTeacherIdsFromDb(
  verifyIds?: string[],
): Promise<string[]> {
  // Dynamically imported ONLY when --verify or --all-teachers is passed,
  // keeping offline runs 100% free of database imports/connections.
  const [{ MongoClient }, { loadServerEnv }, { DEFAULT_FIELD_MAP }, { findVerifiedMentor, listVerifiedTeacherIds }, { formatFriendlyDbError }] =
    await Promise.all([
      import('mongodb'),
      import('../src/config/env.js'),
      import('../src/config/fieldMap.js'),
      import('../src/services/mentorService.js'),
      import('./inspect-db.js'),
    ]);

  let env;
  try {
    env = loadServerEnv();
  } catch (err) {
    throw new DbCliError(err instanceof Error ? err.message : 'Failed to load server/.env');
  }

  const client = new MongoClient(env.mongodbUrl, {
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: 8000,
  });

  try {
    await client.connect();
    const db = client.db(env.database);

    if (!verifyIds) {
      return await listVerifiedTeacherIds(db, DEFAULT_FIELD_MAP);
    }

    const unverified: string[] = [];
    for (const id of verifyIds) {
      try {
        await findVerifiedMentor(db, id, env.mentorIdPattern, DEFAULT_FIELD_MAP);
      } catch {
        unverified.push(id);
      }
    }

    if (unverified.length > 0) {
      throw new Error(`Unverified mentor ID(s): ${unverified.join(', ')}`);
    }

    return verifyIds;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Unverified mentor ID(s):')) {
      throw err;
    }
    throw new DbCliError(
      formatFriendlyDbError(err, {
        command: 'find',
        collection: DEFAULT_FIELD_MAP.collections.users,
      }),
    );
  } finally {
    await client.close().catch(() => {});
  }
}

export async function runQrGenerate(argv: string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
    if (!args.baseUrl) {
      throw new Error('--base-url is required.');
    }

    const sourceCount = [
      Boolean(args.mentorArg !== undefined),
      Boolean(args.idsFile !== undefined),
      args.allTeachers,
    ].filter(Boolean).length;

    if (sourceCount !== 1) {
      throw new Error('Specify exactly one of --mentor, --ids-file, or --all-teachers.');
    }

    const baseCheck = validateBaseUrl(args.baseUrl);
    if (baseCheck.warning) {
      console.warn(baseCheck.warning);
    }

    const outDir = resolveSafeOutputDir(args.outDir);

    let rawIds: string[];
    if (args.allTeachers) {
      rawIds = await fetchTeacherIdsFromDb();
    } else if (args.idsFile !== undefined) {
      rawIds = parseIdsFile(args.idsFile);
    } else {
      rawIds = (args.mentorArg ?? '').split(',');
    }

    const idCheck = validateAndDedupeMentorIds(rawIds);
    if (idCheck.warning) {
      console.warn(idCheck.warning);
    }

    let finalIds = idCheck.ids;
    if (args.verify && !args.allTeachers) {
      finalIds = await fetchTeacherIdsFromDb(finalIds);
    }

    const targetFiles = [
      ...finalIds.flatMap((id) => [`${id}.png`, `${id}.svg`]),
      'print-sheet.html',
      'manifest.json',
    ].map((f) => path.join(outDir, f));

    if (!args.force) {
      const existing = targetFiles.filter((f) => fs.existsSync(f));
      if (existing.length > 0) {
        throw new Error(
          `Refusing to overwrite existing file(s) in ${outDir}. Pass --force to overwrite.`,
        );
      }
    }

    fs.mkdirSync(outDir, { recursive: true });

    const manifestEntries: QrManifest['entries'] = [];
    const sheetItems: Array<{ mentorId: string; svg: string }> = [];

    for (const mentorId of finalIds) {
      const url = buildRegistrationUrl(baseCheck.normalizedBaseUrl, mentorId);
      console.log(`${mentorId} -> ${url}`);

      const [pngBuffer, svg] = await Promise.all([
        generateQrPngBuffer(url),
        generateQrSvg(url),
      ]);

      const pngFile = `${mentorId}.png`;
      const svgFile = `${mentorId}.svg`;

      fs.writeFileSync(path.join(outDir, pngFile), pngBuffer);
      fs.writeFileSync(path.join(outDir, svgFile), svg, 'utf8');

      manifestEntries.push({ mentorId, url, pngFile, svgFile });
      sheetItems.push({ mentorId, svg });
    }

    const printSheetHtml = buildPrintSheetHtml(sheetItems);
    fs.writeFileSync(path.join(outDir, 'print-sheet.html'), printSheetHtml, 'utf8');

    const manifest: QrManifest = {
      generatedAt: new Date().toISOString(),
      baseUrl: baseCheck.normalizedBaseUrl,
      errorCorrectionLevel: 'Q',
      entries: manifestEntries,
    };
    fs.writeFileSync(
      path.join(outDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8',
    );

    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'QR generation failed.');
    return err instanceof DbCliError ? 2 : 1;
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  runQrGenerate(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
