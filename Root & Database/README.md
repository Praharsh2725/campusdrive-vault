# CampusDrive — Multi-Tenant SaaS File Vault

> **Fundamental Cloud Computing (25VA302) · Problem 3**
> A secure, stateless, multi-tenant cloud file-sharing vault built for **ABES clubs and departments**, running 100% on approved zero-cost free tiers.

---

## Live Links & Submission Info

| Item | Link / Value |
| :--- | :--- |
| **Live Frontend (Vercel)** | `https://<your-app>.vercel.app` |
| **Backend Health Endpoint (Render)** | `https://<your-api>.onrender.com/health` |
| **Public GitHub Repository** | `https://github.com/<your-username>/campusdrive-vault` |
| **Demo Video (2–3 min)** | `https://<your-video-link>` |

### Evaluator Test Credentials
*(Seeded via `cd backend && npm run seed`)*

| Role | Workspace | Email | Password |
| :--- | :--- | :--- | :--- |
| **Super Admin (Evaluator)** | CSE Department | `evaluator@abes.ac.in` | `CampusDrive@2026` |
| Dept Admin | CSE Department | `cse.admin@abes.ac.in` | `CampusDrive@2026` |
| Member | Robotics Club | `robotics@abes.ac.in` | `CampusDrive@2026` |
| Viewer (Read-Only) | Coding Club | `coding@abes.ac.in` | `CampusDrive@2026` |

---

## Cloud Services by Layer (Zero-Cost Policy)

| Layer | Service (Free Plan) | Purpose |
| :--- | :--- | :--- |
| **Frontend / CDN** | Vercel (Hobby) | React 19 + Vite SPA served from global edge CDN |
| **Stateless REST API** | Render (Free Web Service) | Node.js + Express API (no local files or in-memory sessions) |
| **Database** | Supabase PostgreSQL | ACID transactions, `FOR UPDATE` row locks, audit logs |
| **Object Storage** | Supabase Storage (Private) | Direct-to-cloud signed uploads & 60s signed downloads |
| **Version Control** | GitHub | Public repository with incremental commits |

---

## Personal Variant (`backend/src/config/variant.js`)

Update these values using the last two digits of your roll number from the official Problem 3 PDF:

| Parameter | Default Value | Config Key |
| :--- | :--- | :--- |
| Roll Number Suffix | `00` | `ROLL_SUFFIX` |
| Default Club Quota | `50 MB` | `DEFAULT_CLUB_QUOTA_BYTES` |
| Default Department Quota | `150 MB` | `DEFAULT_DEPT_QUOTA_BYTES` |
| Max Single Upload Size | `20 MB` | `MAX_FILE_SIZE_BYTES` |
| Max Versions Retained | `10` | `MAX_VERSIONS_PER_FILE` |
| Max Share Link TTL | `7 days` | `MAX_SHARE_TTL_SECONDS` |
| Signed Download URL TTL | `60 seconds` | `SIGNED_DOWNLOAD_TTL_SECONDS` |

---

## Architecture Overview

```mermaid
flowchart LR
    U["Browser\n(Vercel React SPA)"]
    API["Stateless REST API\n(Render Express)"]
    DB[("PostgreSQL\n(Supabase DB)")]
    OBJ[("Private Bucket\n(Supabase Storage)")]

    U -->|"1. JWT + /init-upload"| API
    API -->|"2. Row-lock tenant & reserve quota"| DB
    API -->|"3. Return signed upload URL"| U
    U -->|"4. Direct binary PUT"| OBJ
    U -->|"5. POST /confirm"| API
    API -->|"6. Verify blob & commit version"| DB
    U -->|"7. GET/POST /api/public/share/:token"| API
    API -->|"8. Check hash, TTL & max hits"| DB
    API -->|"9. Issue 60s signed download URL"| OBJ
```

See [docs/architecture.md](docs/architecture.md) for full upload and share-link sequence diagrams.

---

## Key Engineering Highlights

1. **Direct-to-Cloud Signed Uploads** — Binaries upload straight from browser → Supabase private storage, keeping the Render API lightweight and scalable.
2. **Atomic Quota Reservation** — `init-upload` runs `SELECT ... FROM tenants WHERE id = $1 FOR UPDATE` inside a PostgreSQL transaction so concurrent uploads cannot exceed quota. Stale `PENDING` reservations and orphan blobs are swept automatically.
3. **Immutable, Deduplication-Aware Versioning** — Browser calculates SHA-256 via Web Crypto API. Restoring `v1` creates `vN+1` reusing the existing `storage_key` (zero duplicate billing!). Permanent deletes use reference counting so shared blobs stay intact.
4. **Leak-Proof Expiring Share Links** — Only the **SHA-256 hash** of each share token is stored in PostgreSQL. Supports TTL expiry, optional download limits (row-locked), optional bcrypt passcodes, version pinning, and instant revocation.
5. **Strict Multi-Tenant RBAC & Audit Log** — Every query is scoped by `req.user.tenant_id`. Security events (`UPLOAD_COMMIT`, `VERSION_RESTORE`, `QUOTA_REJECTED`, `SHARE_REVOKED`, etc.) are logged immutably.

---

## Local Setup (VS Code)

### 1. Supabase Setup
1. Create a free Supabase project (no card).
2. **Storage → New bucket** → Name: `campusdrive-files` → **Public bucket = OFF**.
3. **SQL Editor → New Query** → Paste and run [`supabase/schema.sql`](supabase/schema.sql).
4. Copy your **Session/Transaction Pooler `DATABASE_URL`**, **`SUPABASE_URL`**, and **`SUPABASE_SERVICE_ROLE_KEY`**.

### 2. Backend
```bash
cd backend
cp .env.example .env      # Fill in DATABASE_URL, JWT_SECRET, SUPABASE_* keys
npm install
npm run seed              # Creates 3 ABES tenants, demo users & 2 real sample files
npm run dev               # Runs on http://localhost:4000
```
Verify: open `http://localhost:4000/health` → HTTP `200`, `"database": "connected"`, `"storage": "connected"`.

### 3. Frontend
```bash
cd frontend
cp .env.example .env.local   # VITE_API_URL=http://localhost:4000
npm install
npm run dev                  # Runs on http://localhost:5173
```

---

## Deploy Live (Zero-Cost)

### Render (Backend)
- **New → Web Service** → Connect GitHub repo
- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Env Vars:** `DATABASE_URL` (pooler URI), `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET`, `FRONTEND_URL`

### Vercel (Frontend)
- **Add New Project** → Import GitHub repo
- **Root Directory:** `frontend`
- **Framework Preset:** Vite
- **Env Var:** `VITE_API_URL=https://<your-render-service>.onrender.com`
- Update Render's `FRONTEND_URL` to your final Vercel URL (`https://<your-app>.vercel.app`) and redeploy Render.

---

## Declarations
- **AI Tools Used:** *(Update truthfully with any AI tools used during development)*
- **Original Work Declaration:** I confirm this submission is my own individual work built within the hackathon rules and zero-cost policy.
