# Mentorr — Mentee Registration Web App

Frontend application (React + Vite + TypeScript + Tailwind CSS) in the project root, with the independent backend registration service in `./server`.

## Environment File Layout

There is **only one** real environment file in the entire repository:

- **`server/.env`** (gitignored) — holds all backend secrets and configuration (`MONGODB_URL`, `DATABASE=mentor`, `PORT=4000`, etc.). Create it from `server/.env.example`:
  ```powershell
  cd server
  Copy-Item .env.example .env
  ```
- **The frontend needs no `.env` file at all.** In development, `VITE_USE_MOCK` defaults to `false` and `VITE_API_BASE_URL` defaults to `""` (same-origin `/api/...`, proxied by Vite to `http://localhost:4000`).

## Running the Frontend & Backend

### 1. Run everything locally without Atlas (Recommended for local full-stack testing)
Window 1 — Backend sandbox (`http://localhost:4000`, in-memory MongoDB + seeded `T001` & `1RV00XX000`):
```powershell
cd server
npm run dev:sandbox
```

Window 2 — Frontend (`http://localhost:5173`, proxies `/api` to `http://localhost:4000`):
```powershell
npm run dev
```

Then open http://localhost:5173 in your browser.

### 2. Mock Mode (Frontend Only, no backend required)
```powershell
npm install
npm run dev:mock
```

### 3. Real API Mode (Frontend + Real Atlas Backend)
Terminal 1 — Backend (`http://localhost:4000`):
```powershell
cd server
npm install
npm run db:doctor
npm run db:inspect
```

Terminal 2 — Frontend (`http://localhost:5173`, proxies `/api` to `http://localhost:4000`):
```powershell
npm run dev
```

## Production Environment Variables

`.env` and `.env.*` files are git-ignored. When deploying to a hosting platform (Vercel, Netlify, Cloudflare Pages, etc.), configure these public variables in the hosting dashboard (see `.env.production.example`):

- `VITE_USE_MOCK=false` (production builds fail if `VITE_USE_MOCK` is `"true"`, and unset defaults to `false`)
- `VITE_API_BASE_URL=https://api.your-domain.com` (required in production; build/startup fails if missing)

Also update `https://API_ORIGIN_PLACEHOLDER` in `public/_headers` and `vercel.json` (see `docs/security-headers.md`).

## Scripts (Root)

- `npm run dev` — Start Vite dev server (Real API via `/api` proxy to `http://localhost:4000`)
- `npm run dev:mock` — Start Vite dev server with `VITE_USE_MOCK=true`
- `npm run build` — Type-check (`tsc -b`) and build production bundle (`dist/`)
- `npm run build:check` — Verify production build with a placeholder `VITE_API_BASE_URL`
- `npm run lint` — Run `oxlint`
- `npm run check:env` — Verify environment file hygiene (no extra `.env` files, no `VITE_*` secrets)
- `npm test` — Run `check:env` and Vitest + React Testing Library unit/integration tests
- `npm run test:e2e` — Run Playwright E2E tests and capture screenshots

## Mentor QR Code Generation

To generate printable PNG/SVG QR codes and `print-sheet.html` for mentors, see [docs/qr-codes.md](docs/qr-codes.md).
