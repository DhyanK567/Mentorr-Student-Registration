# Mentorr Backend — Phase 0 Database Inspection

Read-only inspection tool for the existing `mentor` MongoDB Atlas database (`users` and `mentees` collections).

## Run Phase 0 Inspection

1. Set your MongoDB Atlas password in `server/.env` (replace `YOUR_PASSWORD` in `MONGODB_URI`).
2. If your network/DNS blocks SRV lookups (`querySrv ECONNREFUSED`), uncomment `MONGODB_DNS_SERVERS=1.1.1.1,8.8.8.8` in `server/.env` or use the non-SRV `mongodb://` connection string.
3. Run:

```powershell
cd server
npm install
npm run db:inspect
```

Optional sampling limit (default `2000` documents per collection):

```powershell
npm run db:inspect -- --sample 500
```

Output is printed to the console and saved to `server/phase0-report.txt` (gitignored), without printing any document values or personal data.
