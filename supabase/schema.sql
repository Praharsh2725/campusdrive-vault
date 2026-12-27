CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS tenants (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  type            TEXT NOT NULL CHECK (type IN ('DEPARTMENT', 'CLUB')),
  quota_bytes     BIGINT NOT NULL CHECK (quota_bytes > 0),
  used_bytes      BIGINT NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  reserved_bytes  BIGINT NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'TENANT_ADMIN', 'MEMBER', 'VIEWER')),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time upgrade: add account activation state and disable legacy demo accounts.
-- The migration ledger makes this safe to run more than once.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS schema_migrations (
  migration_key TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

WITH first_run AS (
  INSERT INTO schema_migrations (migration_key)
  VALUES ('disable_legacy_demo_accounts')
  ON CONFLICT (migration_key) DO NOTHING
  RETURNING migration_key
)
UPDATE users SET is_active = FALSE
WHERE email IN (
  'evaluator@abes.ac.in',
  'cse.admin@abes.ac.in',
  'robotics@abes.ac.in',
  'coding@abes.ac.in'
)
AND EXISTS (SELECT 1 FROM first_run);

CREATE TABLE IF NOT EXISTS files (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  owner_id            UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name                TEXT NOT NULL,
  mime_type           TEXT NOT NULL,
  current_version_id  UUID NULL,
  is_deleted          BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at          TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS file_versions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id                UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  tenant_id              UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  version_number         INTEGER NOT NULL CHECK (version_number >= 1),
  storage_key            TEXT NOT NULL,
  size_bytes             BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256                 TEXT NOT NULL,
  mime_type              TEXT NOT NULL,
  uploaded_by            UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status                 TEXT NOT NULL CHECK (status IN ('PENDING', 'COMMITTED', 'FAILED')),
  restored_from_version  INTEGER NULL,
  note                   TEXT NULL,
  reservation_expires_at TIMESTAMPTZ NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (file_id, version_number)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_files_current_version'
  ) THEN
    ALTER TABLE files
      ADD CONSTRAINT fk_files_current_version
      FOREIGN KEY (current_version_id) REFERENCES file_versions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS share_links (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id         UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id      UUID NULL REFERENCES file_versions(id) ON DELETE SET NULL,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  token_hash      TEXT NOT NULL UNIQUE,
  password_hash   TEXT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  max_downloads   INTEGER NULL CHECK (max_downloads IS NULL OR max_downloads >= 1),
  download_count  INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  revoked_at      TIMESTAMPTZ NULL,
  created_by      UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  actor_id        UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_label     TEXT NOT NULL,
  action          TEXT NOT NULL,
  target_type     TEXT NULL,
  target_id       UUID NULL,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_tenant            ON users (tenant_id);
CREATE INDEX IF NOT EXISTS idx_files_tenant_active     ON files (tenant_id, is_deleted, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_versions_file_num       ON file_versions (file_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_versions_storage_key    ON file_versions (storage_key);
CREATE INDEX IF NOT EXISTS idx_versions_pending_expiry ON file_versions (status, reservation_expires_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_shares_tenant_created   ON share_links (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shares_token_hash       ON share_links (token_hash);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created    ON audit_logs (tenant_id, created_at DESC);

-- Browser clients never query these tables directly. Enable RLS as defense in depth
-- so the Supabase Data API does not expose application tables without explicit policies.
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON tenants;
CREATE TRIGGER trg_tenants_updated_at BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_files_updated_at ON files;
CREATE TRIGGER trg_files_updated_at BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION set_updated_at();