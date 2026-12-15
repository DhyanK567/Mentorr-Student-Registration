# Mentee Registration API Contract

Base URL (development via Vite proxy): `/api` → `http://localhost:4000`

## Standard Error Body

Every error response uses this JSON shape:

```json
{
  "error": {
    "code": "NOT_FOUND | DUPLICATE_USN | VALIDATION_ERROR | RATE_LIMITED | SERVER_ERROR",
    "message": "Friendly user-facing message without stack traces or personal data",
    "fields": {
      "fieldName": "Per-field validation message"
    }
  }
}
```

| HTTP Status | Error Code | Meaning |
|---|---|---|
| `400` / `422` | `VALIDATION_ERROR` | Request or field validation failed (`error.fields` included) |
| `404` | `NOT_FOUND` | Mentor, LeetCode profile, or route not found |
| `409` | `DUPLICATE_USN` | USN already registered (case-insensitive) |
| `429` | `RATE_LIMITED` | IP rate limit exceeded |
| `500` / `503` | `SERVER_ERROR` | Unexpected server error or LeetCode upstream unavailable |

---

## 1. `GET /api/health`

Returns `{ "status": "ok" }` (`200 OK`). Contains no database details.

---

## 2. `GET /api/mentors/:id`

Validates `:id` against `MENTOR_ID_PATTERN` (`^[A-Za-z0-9_-]{1,64}$`) and looks up a verified teacher in `mentor.users`.

- **200 OK**:
  ```json
  {
    "id": "T001",
    "name": "Dr. Meera Sharma",
    "department": "Computer Science & Engineering"
  }
  ```
- **404 NOT_FOUND**: Returned identically for unknown ID, non-teacher user, or malformed ID.
- **Rate limit**: 60 requests / 15 min per IP.

---

## 3. `GET /api/leetcode/:username`

Validates `username` against `^[A-Za-z0-9_.-]{1,40}$` (no `..`) and queries `https://leetcode.com/graphql` (`matchedUser.submitStatsGlobal.acSubmissionNum`) with an 8-second timeout, in-memory TTL cache, and concurrent request deduplication.

- **200 OK**:
  ```json
  {
    "username": "ananya_rao",
    "total": 42,
    "easy": 25,
    "medium": 14,
    "hard": 3,
    "lastSynced": "2026-12-13T12:00:00.000Z"
  }
  ```
- **404 NOT_FOUND**: Profile does not exist, is private, or username is invalid.
- **503 SERVER_ERROR**: LeetCode upstream timed out, failed, or rate-limited the server.
- **Rate limit**: 30 requests / 15 min per IP.

---

## 4. `POST /api/mentees/register` (`multipart/form-data`)

Registers a new mentee. Re-verifies `mentorId` and fetches LeetCode stats server-side.

### Form Fields
| Field | Type | Rules |
|---|---|---|
| `photo` | File | Required, max 2 MB, JPEG or PNG verified via magic bytes, re-encoded with `sharp` (EXIF stripped, max `1024x1024`) |
| `mentorId` | string | Required, verified teacher in `users` |
| `fullName` | string | 2–100 chars, Unicode letters, spaces, `.`, `'`, `-` |
| `usn` | string | 6–15 chars, `^[A-Z0-9]+$` (uppercased, case-insensitive unique) |
| `email` | string | Valid email, max 254 chars (lowercased) |
| `phone` | string | `^[6-9]\d{9}$` |
| `address` | string | 10–300 chars |
| `department` | string | Must match configured department catalog |
| `currentYear` | string/int | `1`–`4` |
| `currentSemester` | string/int | `1`–`8`, consistent with year (`1:[1,2]`, `2:[3,4]`, `3:[5,6]`, `4:[7,8]`) |
| `backlogs` | string/int | `0`–`50` |
| `leetcodeUsername` | string | `^[A-Za-z0-9_.-]{1,40}$` (no `..`) |
| `consent` | string | Must equal `"true"` |
| `consentAt` | string | Client ISO timestamp (max 64 chars) |

Unknown extra fields are rejected (`400 VALIDATION_ERROR`).

- **201 Created**:
  ```json
  {
    "menteeId": "MNT-A1B2C3D4",
    "reference": "MR-9F8E7D6C",
    "createdAt": "2026-12-13T12:00:00.000Z"
  }
  ```
- **409 DUPLICATE_USN**: `fields.usn` set.
- **Rate limit**: 10 requests / hour per IP.
