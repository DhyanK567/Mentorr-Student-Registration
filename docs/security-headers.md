# Security Headers Configuration

The files `public/_headers` (Netlify / Cloudflare Pages) and `vercel.json` (Vercel) ship with baseline HTTP security headers for the Mentee Registration frontend.

## Required Action Before Deployment

Replace `https://API_ORIGIN_PLACEHOLDER` inside `connect-src` in both `public/_headers` and `vercel.json` with your real backend API origin (matching `VITE_API_BASE_URL`, for example `https://api.mentorr.edu`).

Google Fonts hosts are intentionally omitted because the `Inter` font is self-hosted via `@fontsource/inter`.
