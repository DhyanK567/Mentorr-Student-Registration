import type { Db } from 'mongodb';
import { buildUsersProjection, type FieldMap } from '../config/fieldMap.js';
import { AppError } from '../utils/errors.js';

export interface MentorSummary {
  id: string;
  name: string;
  department: string;
}

/**
 * Looks up a verified teacher in the "users" collection using an explicit
 * minimal projection (only user_id, name, department).
 * Supports teacherIdType "string" or "number" (digits-only converted to Number for lookup).
 * Returns the same 404 NOT_FOUND for malformed IDs, unknown IDs, or non-teachers.
 */
export async function findVerifiedMentor(
  db: Db,
  rawId: unknown,
  mentorIdPattern: RegExp,
  fieldMap: FieldMap,
): Promise<MentorSummary> {
  if (typeof rawId !== 'string') {
    throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
  }

  const trimmed = rawId.trim();
  if (!mentorIdPattern.test(trimmed)) {
    throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
  }

  let queryId: string | number = trimmed;
  if (fieldMap.teacherIdType === 'number') {
    if (!/^\d+$/.test(trimmed)) {
      throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
    }
    const parsedNum = Number(trimmed);
    if (!Number.isSafeInteger(parsedNum)) {
      throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
    }
    queryId = parsedNum;
  }

  const usersCol = db.collection(fieldMap.collections.users);
  const query: Record<string, unknown> = {
    [fieldMap.users.idField]: queryId,
    ...fieldMap.users.teacherFilter,
  };

  const doc = await usersCol.findOne(query, {
    projection: buildUsersProjection(fieldMap),
  });

  if (!doc) {
    throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
  }

  const rawDocId = doc[fieldMap.users.idField];
  const name = doc[fieldMap.users.nameField];
  const department = doc[fieldMap.users.departmentField];

  const validId =
    typeof rawDocId === 'string' ||
    (typeof rawDocId === 'number' && Number.isFinite(rawDocId));

  if (!validId || typeof name !== 'string' || typeof department !== 'string') {
    throw new AppError('NOT_FOUND', 404, 'Mentor not found.');
  }

  return { id: String(rawDocId), name, department };
}

/**
 * Lists all verified teacher IDs using the strict users projection.
 * Returns stringified IDs for per-mentor collection resolution.
 */
export async function listVerifiedTeacherIds(
  db: Db,
  fieldMap: FieldMap,
): Promise<string[]> {
  const usersCol = db.collection(fieldMap.collections.users);
  const cursor = usersCol.find(
    { ...fieldMap.users.teacherFilter },
    { projection: { _id: 0, [fieldMap.users.idField]: 1 } },
  );

  const ids: string[] = [];
  for await (const doc of cursor) {
    const val = doc[fieldMap.users.idField];
    if (typeof val === 'string' && val.trim().length > 0) {
      ids.push(val.trim());
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      ids.push(String(val));
    }
  }
  return ids;
}
