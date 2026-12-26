# CampusDrive — Multi-Tenant SaaS File Vault

Fundamental Cloud Computing (25VA302) · Problem 3.
Multi-tenant cloud file-sharing vault for ABES clubs & departments using Vercel, Render, Supabase PostgreSQL, Supabase Private Storage, and GitHub.

## Demo Accounts (Password: `CampusDrive@2026`)
- `SUPER_ADMIN` (Evaluator): `evaluator@abes.ac.in`
- `TENANT_ADMIN`: `cse.admin@abes.ac.in`
- `MEMBER`: `robotics@abes.ac.in`
- `VIEWER`: `coding@abes.ac.in`

## Setup
1. Create private bucket `campusdrive-files` in Supabase Storage (Public = OFF).
2. Run `supabase/schema.sql` in Supabase SQL Editor.
3. Backend: copy `backend/.env.example` to `backend/.env`, fill Supabase keys + `JWT_SECRET`, then run `npm install`, `npm run seed`, `npm run dev`.
4. Frontend: copy `frontend/.env.example` to `frontend/.env.local`, then run `npm install`, `npm run dev`.
5. Update `backend/src/config/variant.js` with your roll-number variant values from the Problem 3 PDF.
