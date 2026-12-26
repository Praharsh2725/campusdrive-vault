/**
 * Idempotent seed script for CampusDrive.
 * Run once after applying supabase/schema.sql:
 *   cd backend && npm run seed
 *
 * Creates 3 ABES tenants, 4 demo accounts (including Evaluator SUPER_ADMIN),
 * and 2 real sample files inside the private Supabase Storage bucket.
 */
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { pool } from "./pool.js";
import { VARIANT } from "../config/variant.js";
import { buildStorageKey, uploadBuffer } from "../services/storage.js";
import { recomputeTenantUsedBytes } from "../services/quota.js";

const SEED_TENANTS = [
  {
    name: "CSE Department",
    slug: "cse-dept",
    type: "DEPARTMENT",
    quotaBytes: VARIANT.DEFAULT_DEPT_QUOTA_BYTES,
  },
  {
    name: "Robotics Club",
    slug: "robotics-club",
    type: "CLUB",
    quotaBytes: VARIANT.DEFAULT_CLUB_QUOTA_BYTES,
  },
  {
    name: "Coding Club",
    slug: "coding-club",
    type: "CLUB",
    quotaBytes: VARIANT.DEFAULT_CLUB_QUOTA_BYTES,
  },
];

const SEED_USERS = [
  {
    tenantSlug: "cse-dept",
    name: "Evaluator Admin",
    email: "evaluator@abes.ac.in",
    password: "CampusDrive@2026",
    role: "SUPER_ADMIN",
  },
  {
    tenantSlug: "cse-dept",
    name: "Dr. Cloud Coordinator",
    email: "cse.admin@abes.ac.in",
    password: "CampusDrive@2026",
    role: "TENANT_ADMIN",
  },
  {
    tenantSlug: "robotics-club",
    name: "Robotics Lead",
    email: "robotics@abes.ac.in",
    password: "CampusDrive@2026",
    role: "MEMBER",
  },
  {
    tenantSlug: "coding-club",
    name: "Coding Club Viewer",
    email: "coding@abes.ac.in",
    password: "CampusDrive@2026",
    role: "VIEWER",
  },
];

async function run() {
  console.log("[Seed] Starting CampusDrive seed...");

  const tenantMap = {};
  for (const t of SEED_TENANTS) {
    const { rows } = await pool.query(
      `INSERT INTO tenants (name, slug, type, quota_bytes)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, slug`,
      [t.name, t.slug, t.type, t.quotaBytes]
    );
    tenantMap[t.slug] = rows[0].id;
  }

  const userMap = {};
  for (const u of SEED_USERS) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (tenant_id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role
       RETURNING id, email`,
      [tenantMap[u.tenantSlug], u.name, u.email, passwordHash, u.role]
    );
    userMap[u.email] = rows[0].id;
  }

  // Seed 2 real sample files in CSE Department if the vault is currently empty
  const cseId = tenantMap["cse-dept"];
  const adminId = userMap["evaluator@abes.ac.in"];
  const { rows: existingFiles } = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM files WHERE tenant_id = $1`,
    [cseId]
  );

  if (existingFiles[0].cnt === 0) {
    const samples = [
      {
        name: "25VA302-Cloud-Hackathon-Checklist.md",
        mimeType: "text/markdown",
        body:
          "# CampusDrive Welcome File\n\n" +
          "This file lives inside a **private Supabase Storage bucket**.\n" +
          "Downloads use short-lived signed URLs (60 seconds).\n\n" +
          "- Multi-tenant isolation: scoped strictly by `tenant_id`\n" +
          "- Atomic quota locking: PostgreSQL `SELECT ... FOR UPDATE`\n" +
          "- Non-destructive versioning: restoring v1 creates vN+1\n" +
          "- Expiring share links: SHA-256 hashed tokens + revocation\n",
      },
      {
        name: "CSE-Lab-Schedule-2026.csv",
        mimeType: "text/csv",
        body:
          "Day,Slot,Room,Subject\n" +
          "Monday,09:00-11:00,CL-4,Fundamental Cloud Computing (25VA302)\n" +
          "Wednesday,11:00-13:00,CL-2,Database Management Systems\n" +
          "Friday,14:00-16:00,CL-4,Cloud Hackathon Demo & Viva\n",
      },
    ];

    for (const s of samples) {
      const buf = Buffer.from(s.body, "utf8");
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");

      const { rows: fRows } = await pool.query(
        `INSERT INTO files (tenant_id, owner_id, name, mime_type)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [cseId, adminId, s.name, s.mimeType]
      );
      const fileId = fRows[0].id;
      const storageKey = buildStorageKey(cseId, fileId, 1, s.name);

      await uploadBuffer(storageKey, buf, s.mimeType);

      const { rows: vRows } = await pool.query(
        `INSERT INTO file_versions
           (file_id, tenant_id, version_number, storage_key, size_bytes, sha256, mime_type, uploaded_by, status, note)
         VALUES ($1, $2, 1, $3, $4, $5, $6, $7, 'COMMITTED', 'Seeded sample file')
         RETURNING id`,
        [fileId, cseId, storageKey, buf.length, sha256, s.mimeType, adminId]
      );

      await pool.query(`UPDATE files SET current_version_id = $2 WHERE id = $1`, [
        fileId,
        vRows[0].id,
      ]);
    }

    const client = await pool.connect();
    try {
      await recomputeTenantUsedBytes(client, cseId);
    } finally {
      client.release();
    }
    console.log("[Seed] Uploaded 2 real sample files to private Supabase Storage.");
  }

  console.log("\n[Seed] Complete! Demo accounts (Password for all: CampusDrive@2026):");
  for (const u of SEED_USERS) {
    console.log(`  - ${u.role.padEnd(13)} ${u.email} (${u.tenantSlug})`);
  }
}

run()
  .catch((err) => {
    console.error("[Seed] Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
