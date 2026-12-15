/**
 * Centralized field mapping between API camelCase fields and the existing MongoDB schema.
 *
 * IMPORTANT: Phase 0 (npm run db:inspect) has not yet been confirmed against the live Atlas database.
 * While `confirmed` is `false`, all database writes (mentee registration insert and LeetCode refresh
 * updates) are blocked with a clear error. Run `npm run db:inspect`, confirm the mapping, and set
 * `confirmed: true` below (or pass an explicit confirmed FieldMap in unit/integration tests).
 */

export const CROSS_MENTOR_DUPLICATE_CHECK = true;

export interface FieldMap {
  confirmed: boolean;
  databaseName: string;
  teacherIdType: 'string' | 'number';
  crossMentorDuplicateCheck: boolean;
  collections: {
    users: string;
    mentees: string;
  };
  users: {
    idField: string;
    nameField: string;
    departmentField: string;
    teacherFilter: Record<string, string>;
  };
  mentees: {
    menteeId: string;
    fullName: string;
    usn: string;
    email: string;
    phone: string;
    profilePhoto: string;
    address: string;
    department: string;
    currentYear: string;
    currentSemester: string;
    backlogs: string;
    leetcodeUsername: string;
    leetcodeStats: string;
    mentorId: string;
    status: string;
    registeredStatusValue: string;
    consent: string;
    consentAt: string;
    clientConsentAt: string;
    createdAt: string;
    updatedAt: string;
    registrationSource: string;
    registrationSourceValue: string;
    reference: string;
  };
  departmentMap: Record<string, string>;
}

export const ALLOWED_DEPARTMENTS = [
  'Computer Science & Engineering',
  'Information Science & Engineering',
  'Electronics & Communication Engineering',
  'Electrical & Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Artificial Intelligence & Machine Learning',
  'Data Science',
] as const;

export const DEFAULT_FIELD_MAP: FieldMap = {
  confirmed: true,
  databaseName: 'mentor',
  teacherIdType: 'string',
  crossMentorDuplicateCheck: CROSS_MENTOR_DUPLICATE_CHECK,
  collections: {
    users: 'users',
    mentees: 'mentees',
  },
  users: {
    idField: 'user_id',
    nameField: 'name',
    departmentField: 'department',
    teacherFilter: { role: 'teacher' },
  },
  mentees: {
    menteeId: 'mentee_id',
    fullName: 'full_name',
    usn: 'usn',
    email: 'email',
    phone: 'phone',
    profilePhoto: 'profile_photo',
    address: 'address',
    department: 'department',
    currentYear: 'current_year',
    currentSemester: 'current_semester',
    backlogs: 'backlogs',
    leetcodeUsername: 'leetcode_username',
    leetcodeStats: 'leetcode_stats',
    mentorId: 'mentor_id',
    status: 'status',
    registeredStatusValue: 'active',
    consent: 'consent',
    consentAt: 'consent_at',
    clientConsentAt: 'client_consent_at',
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    registrationSource: 'registration_source',
    registrationSourceValue: 'qr-registration-app',
    reference: 'reference',
  },
  departmentMap: {
    'Computer Science & Engineering': 'Computer Science & Engineering',
    'Information Science & Engineering': 'Information Science & Engineering',
    'Electronics & Communication Engineering': 'Electronics & Communication Engineering',
    'Electrical & Electronics Engineering': 'Electrical & Electronics Engineering',
    'Mechanical Engineering': 'Mechanical Engineering',
    'Civil Engineering': 'Civil Engineering',
    'Artificial Intelligence & Machine Learning': 'Artificial Intelligence & Machine Learning',
    'Data Science': 'Data Science',
  },
};

export function assertFieldMappingConfirmed(fieldMap: FieldMap): void {
  if (!fieldMap.confirmed) {
    throw new Error('field mapping not confirmed; run db:inspect, then set confirmed to true');
  }
}

/**
 * Builds the strict explicit projection for the "users" collection so only the
 * teacher ID, name, and department are ever loaded from MongoDB.
 */
export function buildUsersProjection(fieldMap: FieldMap): Record<string, 0 | 1> {
  return {
    _id: 0,
    [fieldMap.users.idField]: 1,
    [fieldMap.users.nameField]: 1,
    [fieldMap.users.departmentField]: 1,
  };
}
