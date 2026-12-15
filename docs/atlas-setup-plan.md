# MongoDB Atlas Setup & Migration Plan (No Scripts Executed)

This document outlines the three possible scenarios for connecting the Mentee Registration backend to the real teacher/mentee data. **Do not create databases, collections, indexes, or users until the owner confirms which scenario applies.**

---

## Scenario A: Teacher App Uses Another Atlas Cluster or Project

1. **Create a dedicated application user & custom role** on the real Atlas cluster/project:
   - Custom role `menteeRegistrationRole` on database `<databaseName>` (`mentor`):
     - `mentor.users`: `find` (read-only).
     - `mentor.mentees`: `find`, `insert`, `update`.
     - Database-level actions on `mentor`: `listCollections`, `listIndexes`.
     - **Explicitly omit:** `remove`/`delete`, `createIndex`, `dropCollection`, `createCollection`, `dbStats`, and `collStats`.
2. **Network Access (IP Allowlist):**
   - Add the registration server's static outbound IP(s) (or dev machine IP for testing) in Atlas Network Access.
3. **Update `server/.env`:**
   - Set `MONGODB_URL` and `DATABASE` (e.g., `DATABASE=mentor`):
     `MONGODB_URL=mongodb+srv://<APP_USER>:<APP_PASSWORD>@<REAL_CLUSTER_HOST>/mentor?retryWrites=true&w=majority`
   - Update `fieldMap.ts` to match the real database/collection/field names and set `confirmed: true`.

---

## Scenario B: Teacher App Uses a Local MongoDB

1. **Never move or delete the original local database.** Work only from a **copy** with the owner's approval.
2. **Migration outline (copy-based):**
   - Export a read-only snapshot from local MongoDB:
     `mongodump --uri="mongodb://localhost:27017/<db>" --out=./backup-snapshot`
   - Restore that copy into the target Atlas cluster:
     `mongorestore --uri="$env:MONGODB_ADMIN_URI" --nsInclude="<db>.*" ./backup-snapshot`
3. **Avoid two sources of truth:**
   - Once migrated, point the teacher app and the registration app to the **same** Atlas database; never run both local and Atlas databases simultaneously for live registrations, or mentor lookups and duplicate-USN checks will diverge.

---

## Scenario C: No Teacher Records Exist Anywhere Yet

1. **Proposed `users` (teachers) schema:**
   - `user_id` (string, unique), `name` (string), `department` (string), `role` (`"teacher"`), `created_at` (Date), `updated_at` (Date).
2. **Proposed `mentees` schema:**
   - `mentee_id` (string, unique), `full_name` (string), `usn` (string, uppercase, case-insensitive unique), `email` (string, lowercase), `phone` (string, 10 digits), `profile_photo` (string storage key), `address` (string), `department` (string), `current_year` (int `1..4`), `current_semester` (int `1..8`), `backlogs` (int `0..50`), `leetcode_username` (string), `leetcode_stats` (`{ total, easy, medium, hard, last_synced }`), `mentor_id` (string), `status` (`"active"`), `consent` (bool), `consent_at` (Date), `client_consent_at` (string), `created_at` (Date), `updated_at` (Date), `registration_source` (`"qr-registration-app"`), `reference` (string, unique).
3. **Required indexes (created once by admin via `MONGODB_ADMIN_URI`, never by the app):**
   - `users`: `{ user_id: 1 }` (`unique: true`, `uniq_users_user_id` — ensured by `npm run db:provision-teachers -- --file <path> --confirm`).
   - Shared `mentees` collection (`mentor.mentees`, via `npm run db:index -- --confirm`):
     - `{ usn: 1 }` (`unique: true`, collation `{ locale: 'en', strength: 2 }`, `uniq_mentees_usn_ci`)
     - `{ mentee_id: 1 }` (`unique: true`)
     - `{ reference: 1 }` (`unique: true`)
     - `{ mentor_id: 1, created_at: -1 }` (for dashboard queries & sorting)
4. **Optional `$jsonSchema` validators:**
   - Enforce required fields and BSON types (`string`, `int`, `bool`, `date`, `object`) on `mentees` with `validationLevel: "moderate"` so legacy records are not broken.
5. **Permissions model:**
   - Least-privilege `menteeRegistrationRole`: `find` on `mentor.users`; `find`, `insert`, `update` on `mentor.mentees`; `listCollections`, `listIndexes` on `mentor`.
6. **Admin teacher provisioning (Option B):**
   - Prepare a JSON array containing **only** permitted non-secret fields (`user_id`, `name`, `department`, `role: "teacher"`) — **never** password hashes, salts, or tokens.
   - Run dry-run first, then confirm with `MONGODB_ADMIN_URI`:
     - `npm run db:provision-teachers -- --file teachers.json`
     - `npm run db:provision-teachers -- --file teachers.json --confirm`
   - Existing records (such as test teacher `user_id: "1"`) are never overwritten.
