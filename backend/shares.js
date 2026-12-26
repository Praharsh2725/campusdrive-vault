import crypto from "crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { VARIANT } from "../config/variant.js";
import { createSignedDownloadUrl } from "../services/storage.js";
import { logAudit } from "../services/audit.js";

const router = Router();

const createShareSchema = z.object({
  expiresInSeconds: z
    .number()
    .int()
    .min(60, "Expiry must be at least 1 minute")
    .max(VARIANT.MAX_SHARE_TTL_SECONDS)
    .optional(),
  maxDownloads: z.number().int().min(1).max(1000).nullable().optional(),
  password: z.string().min(4).max(64).nullable().optional(),
  versionId: z.string().uuid().nullable().optional(),
});

const accessShareSchema = z.object({
  password: z.string().max(128).optional(),
});

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function getShareStatus(row) {
  if (row.revoked_at) return "REVOKED";
  if (new Date(row.expires_at).getTime() <= Date.now()) return "EXPIRED";
  if (row.max_downloads !== null && row.download_count >= row.max_downloads) return "EXHAUSTED";
  return "ACTIVE";
}

/* ============================================================================
 * PUBLIC SHARE ENDPOINTS (No JWT required — gated strictly by hashed token!)
 * Mounted under /api/public/share
 * ============================================================================ */
export const publicShareRouter = Router();

publicShareRouter.get("/:token", async (req, res, next) => {
  try {
    const tokenHash = hashToken(String(req.params.token || ""));
    const { rows } = await pool.query(
      `SELECT sl.id, sl.expires_at, sl.max_downloads, sl.download_count, sl.revoked_at,
              sl.password_hash IS NOT NULL AS "requiresPassword",
              f.name AS "fileName", f.mime_type AS "mimeType", f.is_deleted AS "fileDeleted",
              fv.version_number AS "versionNumber", fv.size_bytes::bigint AS "sizeBytes",
              t.name AS "tenantName"
       FROM share_links sl
       JOIN files f ON f.id = sl.file_id
       JOIN tenants t ON t.id = sl.tenant_id
       LEFT JOIN file_versions fv ON fv.id = COALESCE(sl.version_id, f.current_version_id)
       WHERE sl.token_hash = $1`,
      [tokenHash]
    );

    if (rows.length === 0) {
      throw new AppError(404, "SHARE_NOT_FOUND", "This share link does not exist.");
    }

    const row = rows[0];
    const status = row.file_deleted ? "REVOKED" : getShareStatus(row);

    res.json({
      status,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes ? Number(row.sizeBytes) : 0,
      versionNumber: row.versionNumber || 1,
      tenantName: row.tenantName,
      expiresAt: row.expires_at,
      maxDownloads: row.max_downloads,
      downloadCount: row.download_count,
      remainingDownloads:
        row.max_downloads === null ? null : Math.max(0, row.max_downloads - row.download_count),
      requiresPassword: row.requiresPassword,
    });
  } catch (err) {
    next(err);
  }
});

publicShareRouter.post("/:token/access", async (req, res, next) => {
  try {
    const body = accessShareSchema.parse(req.body || {});
    const tokenHash = hashToken(String(req.params.token || ""));

    const access = await withTransaction(async (client) => {
      // Row-lock share link so concurrent clicks can't bypass max_downloads!
      const { rows } = await client.query(
        `SELECT sl.id, sl.tenant_id, sl.file_id, sl.version_id, sl.password_hash,
                sl.expires_at, sl.max_downloads, sl.download_count, sl.revoked_at,
                f.name AS file_name, f.current_version_id, f.is_deleted
         FROM share_links sl
         JOIN files f ON f.id = sl.file_id
         WHERE sl.token_hash = $1
         FOR UPDATE OF sl`,
        [tokenHash]
      );

      if (rows.length === 0) {
        throw new AppError(404, "SHARE_NOT_FOUND", "This share link does not exist.");
      }

      const sl = rows[0];
      if (sl.revoked_at || sl.is_deleted) {
        throw new AppError(410, "SHARE_REVOKED", "This share link has been revoked.");
      }
      if (new Date(sl.expires_at).getTime() <= Date.now()) {
        throw new AppError(410, "SHARE_EXPIRED", "This share link has expired.");
      }
      if (sl.max_downloads !== null && sl.download_count >= sl.max_downloads) {
        throw new AppError(410, "SHARE_EXHAUSTED", "Download limit reached for this share link.");
      }

      if (sl.password_hash) {
        const ok = await bcrypt.compare(body.password || "", sl.password_hash);
        if (!ok) {
          throw new AppError(401, "INVALID_SHARE_PASSWORD", "Incorrect share password.");
        }
      }

      const targetVersionId = sl.version_id || sl.current_version_id;
      const { rows: versionRows } = await client.query(
        `SELECT storage_key, version_number FROM file_versions
         WHERE id = $1 AND status = 'COMMITTED'`,
        [targetVersionId]
      );
      if (versionRows.length === 0) {
        throw new AppError(404, "VERSION_NOT_FOUND", "Shared file version is no longer available.");
      }

      await client.query(
        `UPDATE share_links SET download_count = download_count + 1 WHERE id = $1`,
        [sl.id]
      );

      await logAudit(
        {
          tenantId: sl.tenant_id,
          actorLabel: "public-share",
          action: "SHARE_ACCESSED",
          targetType: "share_link",
          targetId: sl.id,
          metadata: {
            fileId: sl.file_id,
            versionNumber: versionRows[0].version_number,
            downloadCount: sl.download_count + 1,
          },
        },
        client
      );

      return {
        fileName: sl.file_name,
        storageKey: versionRows[0].storage_key,
        versionNumber: versionRows[0].version_number,
        downloadCount: sl.download_count + 1,
        maxDownloads: sl.max_downloads,
      };
    });

    const downloadUrl = await createSignedDownloadUrl(
      access.storageKey,
      access.fileName,
      VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS
    );

    res.json({
      downloadUrl,
      fileName: access.fileName,
      versionNumber: access.versionNumber,
      expiresInSeconds: VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS,
      remainingDownloads:
        access.maxDownloads === null ? null : Math.max(0, access.maxDownloads - access.downloadCount),
    });
  } catch (err) {
    next(err);
  }
});

/* ============================================================================
 * AUTHENTICATED TENANT SHARE MANAGEMENT (Mounted under /api/shares)
 * ============================================================================ */
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT sl.id, sl.file_id AS "fileId", f.name AS "fileName",
              sl.version_id AS "versionId", fv.version_number AS "pinnedVersion",
              sl.expires_at AS "expiresAt", sl.max_downloads AS "maxDownloads",
              sl.download_count AS "downloadCount", sl.revoked_at AS "revokedAt",
              sl.password_hash IS NOT NULL AS "isPasswordProtected",
              sl.created_at AS "createdAt", u.name AS "createdByName"
       FROM share_links sl
       JOIN files f ON f.id = sl.file_id
       JOIN users u ON u.id = sl.created_by
       LEFT JOIN file_versions fv ON fv.id = sl.version_id
       WHERE sl.tenant_id = $1
       ORDER BY sl.created_at DESC
       LIMIT 100`,
      [req.user.tenant_id]
    );

    const shares = rows.map((r) => ({
      ...r,
      status: getShareStatus({
        revoked_at: r.revokedAt,
        expires_at: r.expiresAt,
        max_downloads: r.maxDownloads,
        download_count: r.downloadCount,
      }),
    }));

    res.json({ shares });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/file/:fileId",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const data = createShareSchema.parse(req.body || {});
      const { fileId } = req.params;

      const { rows: fileRows } = await pool.query(
        `SELECT id, name, is_deleted FROM files WHERE id = $1 AND tenant_id = $2`,
        [fileId, req.user.tenant_id]
      );
      if (fileRows.length === 0) {
        throw new AppError(404, "FILE_NOT_FOUND", "File not found in your workspace.");
      }
      if (fileRows[0].is_deleted) {
        throw new AppError(409, "FILE_IN_TRASH", "Restore this file before sharing it.");
      }

      if (data.versionId) {
        const { rows: vRows } = await pool.query(
          `SELECT id FROM file_versions
           WHERE id = $1 AND file_id = $2 AND tenant_id = $3 AND status = 'COMMITTED'`,
          [data.versionId, fileId, req.user.tenant_id]
        );
        if (vRows.length === 0) {
          throw new AppError(404, "VERSION_NOT_FOUND", "Pinned version not found.");
        }
      }

      // Raw token is returned ONCE and NEVER persisted in plaintext!
      const rawToken = crypto.randomBytes(24).toString("base64url");
      const tokenHash = hashToken(rawToken);
      const ttlSeconds = data.expiresInSeconds ?? VARIANT.DEFAULT_SHARE_TTL_SECONDS;
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
      const passwordHash = data.password ? await bcrypt.hash(data.password, 10) : null;

      const { rows } = await pool.query(
        `INSERT INTO share_links
           (file_id, version_id, tenant_id, token_hash, password_hash, expires_at, max_downloads, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, expires_at AS "expiresAt", max_downloads AS "maxDownloads", created_at AS "createdAt"`,
        [
          fileId,
          data.versionId || null,
          req.user.tenant_id,
          tokenHash,
          passwordHash,
          expiresAt,
          data.maxDownloads ?? null,
          req.user.id,
        ]
      );

      await logAudit({
        tenantId: req.user.tenant_id,
        actorId: req.user.id,
        actorLabel: req.user.email,
        action: "SHARE_CREATED",
        targetType: "share_link",
        targetId: rows[0].id,
        metadata: {
          fileId,
          expiresInSeconds: ttlSeconds,
          maxDownloads: data.maxDownloads ?? null,
          passwordProtected: Boolean(passwordHash),
          pinnedVersionId: data.versionId || null,
        },
      });

      res.status(201).json({
        share: {
          id: rows[0].id,
          token: rawToken, // returned ONCE only!
          fileName: fileRows[0].name,
          expiresAt: rows[0].expiresAt,
          maxDownloads: rows[0].maxDownloads,
          isPasswordProtected: Boolean(passwordHash),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:shareId",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `UPDATE share_links
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, file_id`,
        [req.params.shareId, req.user.tenant_id]
      );

      if (rows.length === 0) {
        throw new AppError(404, "SHARE_NOT_FOUND", "Share link not found.");
      }

      await logAudit({
        tenantId: req.user.tenant_id,
        actorId: req.user.id,
        actorLabel: req.user.email,
        action: "SHARE_REVOKED",
        targetType: "share_link",
        targetId: rows[0].id,
        metadata: { fileId: rows[0].file_id },
      });

      res.json({ status: "revoked", shareId: rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
