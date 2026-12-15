# MongoDB Field Mapping (`server/src/config/fieldMap.ts`)

> **STATUS: UNCONFIRMED (`confirmed: false` in `server/src/config/fieldMap.ts`)**
>
> Neither `C:\dev\teacher-app-snapshot` nor a populated live `mentor` database was available during this pass.
> While `confirmed` is `false`, all database writes (`POST /api/mentees/register` and `runLeetCodeRefreshJob`) fail fast with:
> `"field mapping not confirmed; run db:inspect, then set confirmed to true"`.

## Comparison Table

| Registration-App Assumption | What the Teacher App Actually Uses | Proposed Change |
|---|---|---|
| Database name: `mentor` (`DATABASE=mentor`) | `NOT FOUND` (`C:\dev\teacher-app-snapshot` missing) | Keep configurable in `fieldMap.databaseName` (default `"mentor"`) |
| Teacher collection: `users` | `NOT FOUND` (`C:\dev\teacher-app-snapshot` missing) | Keep configurable in `fieldMap.collections.users` (default `"users"`) |
| Shared mentee collection: `mentees` (`mentor.mentees`) | Option B (independently managed registry) | Accessed via `getMenteesCollection()` and `findMenteesByMentorId()` in `server/src/db/mongo.ts` |
| Teacher ID field: `user_id` (string) | `NOT FOUND` | Keep `users.idField: "user_id"` until confirmed |
| Teacher filter: `{ role: "teacher" }` | `NOT FOUND` | Keep `users.teacherFilter: { role: "teacher" }` until confirmed |
| Teacher display fields: `name`, `department` | `NOT FOUND` | Keep `users.nameField: "name"`, `users.departmentField: "department"` |
| Mentee relation: `mentor_id` (string) | `NOT FOUND` | Keep `mentees.mentorId: "mentor_id"` until confirmed |
| Mentee status: `"active"` | `NOT FOUND` | Keep `mentees.registeredStatusValue: "active"` until confirmed |
| Mentee fields (`full_name`, `usn`, `email`, `phone`, `profile_photo`, `address`, `department`, `current_year`, `current_semester`, `backlogs`, `leetcode_username`, `leetcode_stats`, `consent`, `consent_at`, `created_at`, `updated_at`, `registration_source`, `reference`) | `NOT FOUND` | Keep default snake_case mapping in `fieldMap.ts` with `confirmed: false` |

## Proposed `server/src/config/fieldMap.ts` Contents

```ts
export const DEFAULT_FIELD_MAP: FieldMap = {
  confirmed: false,
  databaseName: 'mentor',
  teacherIdType: 'string',
  crossMentorDuplicateCheck: true,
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
  departmentMap: { /* 8 configured departments */ },
};
```

## Server Code Dependencies on Each Assumption
- **`databaseName` (`env.ts`, `mongo.ts`, `inspect-db.ts`, `db-doctor.ts`, `create-usn-index.ts`)**: `MONGODB_DB` and the URI path must match `fieldMap.databaseName`. Startup `listCollections` runs against this database.
- **`collections.users` & `users.*` (`mongo.ts`, `mentorService.ts`, `register.ts`, `db-check-teacher.ts`, `db-privilege-check.ts`, `db-fingerprint.ts`)**: Startup check verifies existence; `findVerifiedMentor` queries `{ [idField]: id, ...teacherFilter }` with `buildUsersProjection(fieldMap)`.
- **`collections.mentees` & `mentees.*` (`mongo.ts`, `register.ts`, `refreshLeetCode.ts`, `create-usn-index.ts`)**: `getMenteesCollection()` targets `mentor.mentees`; `register.ts` checks case-insensitive `usn` uniqueness globally across `mentees` and inserts the mapped document with `mentor_id`; `refreshLeetCode.ts` filters on `registrationSource` and updates `leetcodeStats` and `updatedAt`.

## Shared `mentees` Collection & Duplicate USN Notes
- **Shared `mentees` collection**: All verified teachers' mentees are stored in `mentor.mentees`, each carrying `mentor_id` equal to the verified teacher's `user_id` from `mentor.users`. `findMenteesByMentorId()` in `server/src/db/mongo.ts` queries `{ mentor_id: verifiedTeacherId }` for future authenticated teacher dashboard endpoints.
- **Global duplicate USN protection**: `register.ts` checks `usn` case-insensitively across `mentor.mentees` and relies on the unique case-insensitive index `uniq_mentees_usn_ci` (created once by an admin via `npm run db:index -- --confirm`) to reject concurrent duplicates with HTTP `409 DUPLICATE_USN`.
- **Admin teacher provisioning**: Teachers are provisioned into `mentor.users` via `npm run db:provision-teachers` (`MONGODB_ADMIN_URI` only), allowing only `user_id`, `name`, `department`, and `role: "teacher"`.

## Photo Storage Sharing Note for Teacher App
Photos are stored privately via `StorageAdapter` (`./storage/photos` locally or private S3/R2 bucket in production) and referenced by key (`photos/<uuid>.jpg`) in `profile_photo`. The registration service does not expose a public photo-serving route; the teacher app must read from the same storage directory or private S3/R2 bucket to display student photos.
