# Teacher App Investigation Findings

> **Snapshot Status:** `C:\dev\teacher-app-snapshot` **DOES NOT EXIST** on disk (`C:\dev` currently contains only `fitness-automation` and `Mentorr`).
> No files outside `C:\dev\Mentorr` were modified or fabricated. Every item below is therefore recorded as `NOT FOUND`.

## Findings Checklist

1. **Database access:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
2. **Collections:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
3. **Teacher schema:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
4. **Mentee storage:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
5. **Mentee Management Page:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
   - *Registration visibility:* Cannot verify whether a mentee inserted by the registration app will appear on the Mentee Management Page until the teacher app source or live database schema is inspected.
6. **QR code:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
7. **Sample / seed data files & docs:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.
8. **Other mentee-like writes:** `NOT FOUND` — `C:\dev\teacher-app-snapshot` does not exist on disk.

## Open Questions for the Owner

1. Where is the teacher/mentor application's source located (so `C:\dev\teacher-app-snapshot` can be populated), or which Atlas cluster/database holds the production teacher and mentee data?
2. What is the exact MongoDB database name and collection names used by the teacher app (`users` / `mentees` or different names)?
3. In the teacher collection, which field holds the QR code's teacher identifier (`user_id`, `_id`, `employeeId`, etc.), what role/type value marks a teacher, and how is `department` formatted?
4. In the `mentees` collection (or embedded array), is the mentor reference `mentor_id` stored as a string or `ObjectId`, and what `status` value does the Mentee Management Page filter on?
5. What URL/query parameter format does the teacher app's QR generator encode (e.g., `/register?mentor=<id>`)?
6. How does the teacher app expect `profile_photo` references to be resolved (local disk path vs. S3/R2 bucket key)?
