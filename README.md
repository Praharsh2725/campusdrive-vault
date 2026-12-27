# CampusDrive — Multi-Tenant SaaS File Vault

Fundamental Cloud Computing (25VA302), Problem 3.

CampusDrive is a multi-tenant file vault for ABES clubs and departments. It uses a React/Vite frontend, an Express REST API, Supabase PostgreSQL, and a private Supabase Storage bucket.

## Architecture

- **Frontend:** React + Vite; deploy from the `frontend/` directory to Vercel.
- **Backend:** Node.js + Express; deploy from `backend/` to Render.
- **Database:** Supabase PostgreSQL.
- **Object storage:** Private Supabase Storage bucket named `campusdrive-files`.
- **Authentication:** JWT bearer sessions, role-based authorization, and invitation-protected registration.

## Security notes

- Never commit `.env`, `.env.local`, database passwords, JWT secrets, or Supabase secret/service-role keys.
- The Supabase secret/service-role key must exist only in the backend environment. Never add it to a `VITE_*` variable.
- Registration requires a private `REGISTRATION_INVITE_CODE` (at least 16 characters). Share it only with people approved to join a workspace.
- Do not use a public, shared, or hard-coded demo password. The seed script only sets demo credentials when a private `DEMO_PASSWORD` is supplied. Rotate legacy demo credentials before enabling evaluator accounts.
- The Storage bucket must remain **private** (Public = OFF). The API issues short-lived signed URLs.
- Hosted PostgreSQL connections require TLS certificate verification.

## Database setup and upgrade

1. In Supabase, create a private Storage bucket named `campusdrive-files` (Public = OFF) and set its maximum file size to **20 MB** to match the backend upload policy.
2. Run `supabase/schema.sql` in the Supabase SQL Editor.
3. The schema adds an `is_active` user flag with a backward-compatible default of `TRUE`; it does not deactivate or delete existing users. Deploy the hardened backend before disabling or resetting any existing accounts.
4. RLS is enabled on application tables and direct `anon`/`authenticated` table, sequence, and helper-function grants are revoked. No browser-facing RLS policies are needed because the frontend accesses the Express API and the backend connects to PostgreSQL directly. Do not expose the service-role key in the browser.

## Backend local setup

1. Copy `backend/.env.example` to `backend/.env`.
2. Fill in the actual values from **Supabase → Connect** and **Supabase → Project Settings → API**:
   - `DATABASE_URL`: the full PostgreSQL connection string (Transaction Pooler is suitable for pooled serverless-style workloads; use the correct host, port, username, and password shown by Supabase).
   - `SUPABASE_URL`: your project HTTPS URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: your server-only Supabase secret/service-role key.
   - `JWT_SECRET`: a unique random value with at least 32 characters.
   - `FRONTEND_URL`: exact frontend origin(s), comma-separated if more than one.
   - `REGISTRATION_INVITE_CODE`: a unique private code of at least 16 characters, or leave blank to disable registration.
3. Install and check:
   ```bash
   cd backend
   npm ci
   npm run check
   npm run dev
   ```
4. To create or reset the four evaluator/demo accounts and the sample files, set `DEMO_PASSWORD` to a unique secret of at least 16 characters in the backend environment, then run `npm run seed`. The same private password is set for the demo accounts; it is never printed or stored in source code. Leave `DEMO_PASSWORD` unset to skip demo-account creation.

## Frontend local setup

1. Copy `frontend/.env.example` to `frontend/.env.local`.
2. Set `VITE_API_URL=http://localhost:4000` for local development.
3. Install and run:
   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

## Production deployment

### Render (backend)

- Root directory: `backend`
- Build command: `npm ci`
- Start command: `npm start`
- Health-check path: `/health`
- Set these environment variables in Render (never in Git):
  - `NODE_ENV=production`
  - `FRONTEND_URL=https://campusdrive-sable.vercel.app`
  - `DATABASE_URL`
  - `JWT_SECRET`
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `SUPABASE_BUCKET=campusdrive-files`
  - `REGISTRATION_INVITE_CODE` (only when approved self-registration is required)
  - `DEMO_PASSWORD` (only when seeding demo/evaluator accounts is intentionally required)

### Vercel (frontend)

- Root directory: `frontend`
- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Set `VITE_API_URL=https://campusdrive-api-lj25.onrender.com`.
- Redeploy after changing environment variables.

## Verification

- Backend syntax check: `npm run check` from `backend/`.
- Frontend production build: `npm ci && npm run build` from `frontend/`.
- Check `GET /health` after deployment. It returns HTTP 200 only when PostgreSQL and Supabase Storage are reachable, and HTTP 503 when a dependency is unhealthy.
- Test login, invitation-protected registration, tenant isolation, upload integrity, downloads, version restore, pinned-share revocation, trash, permanent deletion, and quota accounting before using real files.

## Known limitations

This repository change is a hardening pass, not a certified security assessment. Database migrations and environment-variable updates must be applied to the hosted services before the changes take effect. Production acceptance testing must be run against the actual Vercel, Render, and Supabase projects.
