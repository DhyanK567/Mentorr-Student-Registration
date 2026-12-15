import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, type Db, type ObjectId } from 'mongodb';
import { loadServerEnv } from '../src/config/env.js';
import { DEFAULT_FIELD_MAP, type FieldMap } from '../src/config/fieldMap.js';

const __filename = fileURLToPath(import.meta.url);

export const EXPECTED_APP_USER = 'mentee_registration_app';

export type OperationOutcome = 'OPERATION_ALLOWED' | 'OPERATION_DENIED' | 'UNEXPECTED_ERROR';

export interface OperationCheckDetail {
  operation: string;
  target: string;
  outcome: OperationOutcome;
  acknowledged?: boolean;
  matchedCount?: number;
  modifiedCount?: number;
  deletedCount?: number;
  errorCode?: number | string;
  detail: string;
}

export interface ConnectionIdentityReport {
  available: boolean;
  authenticatedUsers: Array<{ user: string; db: string }>;
  assignedRoles: Array<{ role: string; db: string }>;
  effectivePrivilegesAvailable: boolean;
  effectivePrivileges: Array<{ resource: string; actions: string[] }>;
  expectedUser: string;
  expectedUserMatched: boolean;
  error?: string;
}

export interface DetailedPrivilegeCheckResult {
  passed: boolean;
  identity: ConnectionIdentityReport;
  usersUpdateCheck: OperationCheckDetail;
  usersDeleteCheck: OperationCheckDetail;
  tempCollectionName: string;
  tempInsertCheck: OperationCheckDetail;
  tempUpdateCheck: OperationCheckDetail;
  tempDeleteCheck: OperationCheckDetail;
  tempCleanupStatus: string;
  warnings: string[];
}

export interface PrivilegeCheckResult {
  passed: boolean;
  updateRefused: boolean;
  deleteRefused: boolean;
  warning?: string;
}

function getMongoErrorCode(err: unknown): number | string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'number' || typeof code === 'string') return code;
  }
  return undefined;
}

export function classifyMongoOperationError(err: unknown): {
  outcome: 'OPERATION_DENIED' | 'UNEXPECTED_ERROR';
  errorCode?: number | string;
  detail: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const code = getMongoErrorCode(err);

  if (code === 13 || /not authorized|not allowed to do action/i.test(msg)) {
    return {
      outcome: 'OPERATION_DENIED',
      errorCode: code ?? 13,
      detail: `Authorization denied (code ${code ?? 13}).`,
    };
  }

  return {
    outcome: 'UNEXPECTED_ERROR',
    errorCode: code,
    detail: `Unexpected error${code !== undefined ? ` (code ${code})` : ''}: ${msg.split(/\r?\n/)[0]}`,
  };
}

function formatPrivilegeResource(res: Record<string, unknown> | undefined): string {
  if (!res) return 'unknown';
  if (res.cluster) return 'cluster';
  const dbName = typeof res.db === 'string' ? res.db : '*';
  const colName = typeof res.collection === 'string' ? res.collection : '*';
  return `${dbName || '*'}.${colName || '*'}`;
}

export async function inspectConnectionIdentity(
  db: Db,
  expectedUser: string = EXPECTED_APP_USER,
): Promise<ConnectionIdentityReport> {
  if (typeof db.admin !== 'function') {
    return {
      available: false,
      authenticatedUsers: [],
      assignedRoles: [],
      effectivePrivilegesAvailable: false,
      effectivePrivileges: [],
      expectedUser,
      expectedUserMatched: false,
      error: 'db.admin() is not available on this Db instance.',
    };
  }

  try {
    const admin = db.admin();
    let statusDoc: Record<string, unknown>;
    try {
      statusDoc = (await admin.command({
        connectionStatus: 1,
        showPrivileges: true,
      })) as Record<string, unknown>;
    } catch {
      statusDoc = (await admin.command({ connectionStatus: 1 })) as Record<string, unknown>;
    }

    const authInfo =
      typeof statusDoc.authInfo === 'object' && statusDoc.authInfo !== null
        ? (statusDoc.authInfo as Record<string, unknown>)
        : {};

    const rawUsers = Array.isArray(authInfo.authenticatedUsers) ? authInfo.authenticatedUsers : [];
    const authenticatedUsers = rawUsers
      .filter((u): u is { user: string; db: string } =>
        Boolean(u && typeof u === 'object' && typeof (u as { user?: unknown }).user === 'string'),
      )
      .map((u) => ({
        user: u.user,
        db: typeof u.db === 'string' ? u.db : 'admin',
      }));

    const rawRoles = Array.isArray(authInfo.authenticatedUserRoles)
      ? authInfo.authenticatedUserRoles
      : [];
    const assignedRoles = rawRoles
      .filter((r): r is { role: string; db: string } =>
        Boolean(r && typeof r === 'object' && typeof (r as { role?: unknown }).role === 'string'),
      )
      .map((r) => ({
        role: r.role,
        db: typeof r.db === 'string' ? r.db : 'admin',
      }));

    const hasPrivs = Array.isArray(authInfo.authenticatedUserPrivileges);
    const effectivePrivileges = hasPrivs
      ? (authInfo.authenticatedUserPrivileges as Array<Record<string, unknown>>).map((p) => ({
          resource: formatPrivilegeResource(
            typeof p.resource === 'object' && p.resource !== null
              ? (p.resource as Record<string, unknown>)
              : undefined,
          ),
          actions: Array.isArray(p.actions)
            ? p.actions.filter((a): a is string => typeof a === 'string')
            : [],
        }))
      : [];

    const expectedUserMatched = authenticatedUsers.some((u) => u.user === expectedUser);

    return {
      available: true,
      authenticatedUsers,
      assignedRoles,
      effectivePrivilegesAvailable: hasPrivs,
      effectivePrivileges,
      expectedUser,
      expectedUserMatched,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      available: false,
      authenticatedUsers: [],
      assignedRoles: [],
      effectivePrivilegesAvailable: false,
      effectivePrivileges: [],
      expectedUser,
      expectedUserMatched: false,
      error: `connectionStatus command failed: ${msg.split(/\r?\n/)[0]}`,
    };
  }
}

export async function runDetailedPrivilegeCheck(
  db: Db,
  options?: {
    fieldMap?: FieldMap;
    expectedUser?: string;
    skipTempCollection?: boolean;
  },
): Promise<DetailedPrivilegeCheckResult> {
  const fieldMap = options?.fieldMap ?? DEFAULT_FIELD_MAP;
  const expectedUser = options?.expectedUser ?? EXPECTED_APP_USER;
  const usersColName = fieldMap.collections.users;
  const usersCol = db.collection(usersColName);
  const noopFilter = { _id: '__nonexistent_privilege_check__' as unknown as ObjectId };

  const identity = await inspectConnectionIdentity(db, expectedUser);

  // 1. Probe updateOne on teacher collection (non-existent _id; never touches real teacher docs)
  let usersUpdateCheck: OperationCheckDetail;
  try {
    const res = await usersCol.updateOne(noopFilter, { $set: { __noop: true } });
    const ack = res?.acknowledged === true;
    usersUpdateCheck = {
      operation: 'updateOne',
      target: usersColName,
      outcome: ack ? 'OPERATION_ALLOWED' : 'UNEXPECTED_ERROR',
      acknowledged: res?.acknowledged,
      matchedCount: res?.matchedCount,
      modifiedCount: res?.modifiedCount,
      detail: ack
        ? `Allowed (acknowledged=true, matchedCount=${res?.matchedCount ?? 0}, modifiedCount=${res?.modifiedCount ?? 0}).`
        : 'Command did not acknowledge.',
    };
  } catch (err) {
    const classified = classifyMongoOperationError(err);
    usersUpdateCheck = {
      operation: 'updateOne',
      target: usersColName,
      ...classified,
    };
  }

  // 2. Probe deleteOne on teacher collection (non-existent _id; never touches real teacher docs)
  let usersDeleteCheck: OperationCheckDetail;
  try {
    const res = await usersCol.deleteOne(noopFilter);
    const ack = res?.acknowledged === true;
    usersDeleteCheck = {
      operation: 'deleteOne',
      target: usersColName,
      outcome: ack ? 'OPERATION_ALLOWED' : 'UNEXPECTED_ERROR',
      acknowledged: res?.acknowledged,
      deletedCount: res?.deletedCount,
      detail: ack
        ? `Allowed (acknowledged=true, deletedCount=${res?.deletedCount ?? 0}).`
        : 'Command did not acknowledge.',
    };
  } catch (err) {
    const classified = classifyMongoOperationError(err);
    usersDeleteCheck = {
      operation: 'deleteOne',
      target: usersColName,
      ...classified,
    };
  }

  // 3. Isolated temporary collection write-permission probe (never modifies users or teacher collections)
  const tempCollectionName = `__priv_check_tmp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  let tempInsertCheck: OperationCheckDetail;
  let tempUpdateCheck: OperationCheckDetail;
  let tempDeleteCheck: OperationCheckDetail;
  let tempCleanupStatus = 'not needed';

  if (options?.skipTempCollection) {
    tempInsertCheck = {
      operation: 'insertOne',
      target: tempCollectionName,
      outcome: 'UNEXPECTED_ERROR',
      detail: 'Skipped.',
    };
    tempUpdateCheck = {
      operation: 'updateOne',
      target: tempCollectionName,
      outcome: 'UNEXPECTED_ERROR',
      detail: 'Skipped.',
    };
    tempDeleteCheck = {
      operation: 'deleteOne',
      target: tempCollectionName,
      outcome: 'UNEXPECTED_ERROR',
      detail: 'Skipped.',
    };
  } else {
    const tempCol = db.collection(tempCollectionName);
    const probeId = `__priv_probe_${crypto.randomUUID()}` as unknown as ObjectId;
    let inserted = false;

    try {
      try {
        const res = await tempCol.insertOne({ _id: probeId, __priv_check: true });
        const ack = res?.acknowledged === true;
        inserted = ack;
        tempInsertCheck = {
          operation: 'insertOne',
          target: tempCollectionName,
          outcome: ack ? 'OPERATION_ALLOWED' : 'UNEXPECTED_ERROR',
          acknowledged: res?.acknowledged,
          detail: ack ? 'Allowed (acknowledged=true).' : 'Insert did not acknowledge.',
        };
      } catch (err) {
        tempInsertCheck = {
          operation: 'insertOne',
          target: tempCollectionName,
          ...classifyMongoOperationError(err),
        };
      }

      try {
        const res = await tempCol.updateOne(
          { _id: probeId },
          { $set: { __priv_check_updated: true } },
        );
        const ack = res?.acknowledged === true;
        tempUpdateCheck = {
          operation: 'updateOne',
          target: tempCollectionName,
          outcome: ack ? 'OPERATION_ALLOWED' : 'UNEXPECTED_ERROR',
          acknowledged: res?.acknowledged,
          matchedCount: res?.matchedCount,
          modifiedCount: res?.modifiedCount,
          detail: ack
            ? `Allowed (acknowledged=true, matchedCount=${res?.matchedCount ?? 0}, modifiedCount=${res?.modifiedCount ?? 0}).`
            : 'Update did not acknowledge.',
        };
      } catch (err) {
        tempUpdateCheck = {
          operation: 'updateOne',
          target: tempCollectionName,
          ...classifyMongoOperationError(err),
        };
      }

      try {
        const res = await tempCol.deleteOne({ _id: probeId });
        const ack = res?.acknowledged === true;
        tempDeleteCheck = {
          operation: 'deleteOne',
          target: tempCollectionName,
          outcome: ack ? 'OPERATION_ALLOWED' : 'UNEXPECTED_ERROR',
          acknowledged: res?.acknowledged,
          deletedCount: res?.deletedCount,
          detail: ack
            ? `Allowed (acknowledged=true, deletedCount=${res?.deletedCount ?? 0}).`
            : 'Delete did not acknowledge.',
        };
      } catch (err) {
        tempDeleteCheck = {
          operation: 'deleteOne',
          target: tempCollectionName,
          ...classifyMongoOperationError(err),
        };
      }
    } finally {
      if (inserted) {
        try {
          await tempCol.drop();
          tempCleanupStatus = `dropped ${tempCollectionName}`;
        } catch (dropErr) {
          const classified = classifyMongoOperationError(dropErr);
          tempCleanupStatus = `cleanup ${classified.outcome}: ${classified.detail}`;
        }
      } else {
        tempCleanupStatus = 'no temporary collection created';
      }
    }
  }

  const warnings: string[] = [];
  if (identity.available && !identity.expectedUserMatched) {
    warnings.push(
      `WARNING: Authenticated user does not match expected account "${expectedUser}".`,
    );
  }
  if (usersUpdateCheck.outcome === 'OPERATION_ALLOWED') {
    warnings.push(
      `WARNING: updateOne on "${usersColName}" returned OPERATION_ALLOWED (acknowledged=true, matchedCount=${usersUpdateCheck.matchedCount ?? 0}).`,
    );
  }
  if (usersDeleteCheck.outcome === 'OPERATION_ALLOWED') {
    warnings.push(
      `WARNING: deleteOne on "${usersColName}" returned OPERATION_ALLOWED (acknowledged=true, deletedCount=${usersDeleteCheck.deletedCount ?? 0}).`,
    );
  }
  if (!options?.skipTempCollection && tempInsertCheck.outcome === 'OPERATION_DENIED') {
    warnings.push(
      `WARNING: insertOne on per-mentor/dynamic collection "${tempCollectionName}" was OPERATION_DENIED. If menteeRegistrationRole only grants insert/update on "${fieldMap.collections.mentees}", per-mentor collections (e.g. "1") will fail inserts.`,
    );
  }

  const passed = usersDeleteCheck.outcome === 'OPERATION_DENIED';

  return {
    passed,
    identity,
    usersUpdateCheck,
    usersDeleteCheck,
    tempCollectionName,
    tempInsertCheck,
    tempUpdateCheck,
    tempDeleteCheck,
    tempCleanupStatus,
    warnings,
  };
}

/**
 * Legacy-compatible summary wrapper preserved for existing verification tests.
 */
export async function runPrivilegeCheck(
  db: Db,
  fieldMap: FieldMap = DEFAULT_FIELD_MAP,
): Promise<PrivilegeCheckResult> {
  const detailed = await runDetailedPrivilegeCheck(db, {
    fieldMap,
    skipTempCollection: true,
  });

  const updateRefused = detailed.usersUpdateCheck.outcome === 'OPERATION_DENIED';
  const deleteRefused = detailed.usersDeleteCheck.outcome === 'OPERATION_DENIED';
  const warning =
    detailed.usersUpdateCheck.outcome === 'OPERATION_ALLOWED'
      ? `WARNING: updateOne on "${fieldMap.collections.users}" was OPERATION_ALLOWED (acknowledged=true); verify role scope via connectionStatus.`
      : undefined;

  return {
    passed: detailed.passed,
    updateRefused,
    deleteRefused,
    warning,
  };
}

function formatDetailedReport(res: DetailedPrivilegeCheckResult): string {
  const lines: string[] = [];
  lines.push('=== MongoDB Connection Identity ===');
  if (!res.identity.available) {
    lines.push(`connectionStatus: UNAVAILABLE (${res.identity.error ?? 'unknown'})`);
  } else {
    const usersStr =
      res.identity.authenticatedUsers.map((u) => `${u.user}@${u.db}`).join(', ') || '(none)';
    const rolesStr =
      res.identity.assignedRoles.map((r) => `${r.role}@${r.db}`).join(', ') || '(none)';
    lines.push(`Authenticated users: ${usersStr}`);
    lines.push(`Assigned roles:      ${rolesStr}`);
    lines.push(
      `Expected app user (${res.identity.expectedUser}): ${res.identity.expectedUserMatched ? 'MATCHED' : 'MISMATCH'}`,
    );
    if (res.identity.effectivePrivilegesAvailable) {
      lines.push('Effective privileges:');
      if (res.identity.effectivePrivileges.length === 0) {
        lines.push('  (none reported)');
      } else {
        for (const p of res.identity.effectivePrivileges) {
          lines.push(`  - ${p.resource}: [${p.actions.join(', ')}]`);
        }
      }
    } else {
      lines.push('Effective privileges: not returned by server');
    }
  }

  lines.push('');
  lines.push('=== Operation Checks ===');
  for (const check of [
    res.usersUpdateCheck,
    res.usersDeleteCheck,
    res.tempInsertCheck,
    res.tempUpdateCheck,
    res.tempDeleteCheck,
  ]) {
    lines.push(
      `[${check.outcome}] ${check.operation} on "${check.target}": ${check.detail}`,
    );
  }
  lines.push(`Temp collection cleanup: ${res.tempCleanupStatus}`);

  if (res.warnings.length > 0) {
    lines.push('');
    lines.push('=== Warnings ===');
    for (const w of res.warnings) {
      lines.push(w);
    }
  }

  lines.push('');
  if (res.passed) {
    lines.push('PASS: deleteOne on teacher collection was OPERATION_DENIED (code 13).');
  } else {
    lines.push(
      `FAIL: deleteOne on teacher collection returned ${res.usersDeleteCheck.outcome} (expected OPERATION_DENIED).`,
    );
  }

  return lines.join('\n');
}

async function main() {
  const env = loadServerEnv();
  const client = new MongoClient(env.mongodbUrl, {
    serverSelectionTimeoutMS: 8000,
  });

  try {
    await client.connect();
    const db = client.db(env.database);
    const detailed = await runDetailedPrivilegeCheck(db);
    console.log(formatDetailedReport(detailed));
    if (!detailed.passed) {
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'db:privilege-check failed');
    process.exit(1);
  });
}
