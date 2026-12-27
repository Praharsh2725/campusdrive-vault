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

-- Backward-compatible account activation flag. Existing accounts remain active
-- until the hardened backend is deployed and credentials have been rotated.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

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
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id          ON audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_file_versions_tenant_id      ON file_versions (tenant_id);
CREATE INDEX IF NOT EXISTS idx_file_versions_uploaded_by    ON file_versions (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_files_owner_id                ON files (owner_id);
CREATE INDEX IF NOT EXISTS idx_files_current_version_id    ON files (current_version_id) WHERE current_version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_share_links_created_by      ON share_links (created_by);
CREATE INDEX IF NOT EXISTS idx_share_links_file_id         ON share_links (file_id);
CREATE INDEX IF NOT EXISTS idx_share_links_version_id      ON share_links (version_id) WHERE version_id IS NOT NULL;

-- Browser clients never query these tables directly. Enable RLS as defense in depth
-- so the Supabase Data API does not expose application tables without explicit policies.
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$;

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON tenants;
CREATE TRIGGER trg_tenants_updated_at BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_files_updated_at ON files;
CREATE TRIGGER trg_files_updated_at BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The application talks to PostgreSQL through the backend only. The browser
-- must not access these tables or helper routines through the Supabase Data API.
REVOKE ALL PRIVILEGES ON TABLE
  public.tenants,
  public.users,
  public.files,
  public.file_versions,
  public.share_links,
  public.audit_logs
FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- Supabase installs this SECURITY DEFINER event-trigger helper in public.
-- Revoke its exposed RPC permissions when present.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END
$$;

-- Keep future objects created by the application migration role private too.
-- Revoke PostgreSQL's global default function EXECUTE grant, then keep the
-- schema-specific table/sequence/function defaults restricted as well.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
