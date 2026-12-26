import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { getPublicVariantInfo } from "../config/variant.js";
import { logAudit } from "../services/audit.js";

const router = Router();
router.use(requireAuth);

const quotaSchema = z.object({
  quotaBytes: z.number().int().min(1024 * 1024, "Minimum quota is 1 MB").max(500 * 1024 * 1024),
});

/** GET /api/tenant/usage — Live quota & category breakdown for active workspace */
router.get("/usage", async (req, res, next) => {
  try {
    const tenantId = req.user.tenant_id;

    const [tenantRes, countsRes, categoryRes] = await Promise.all([
      pool.query(
        `SELECT id, name, slug, type, quota_bytes::bigint, used_bytes::bigint, reserved_bytes::bigint
         FROM tenants WHERE id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE is_deleted = FALSE AND current_version_id IS NOT NULL)::int AS active_files,
           COUNT(*) FILTER (WHERE is_deleted = TRUE AND current_version_id IS NOT NULL)::int AS trashed_files,
           (SELECT COUNT(*)::int FROM file_versions WHERE tenant_id = $1 AND status = 'COMMITTED') AS total_versions,
           (SELECT COUNT(*)::int FROM share_links WHERE tenant_id = $1 AND revoked_at IS NULL AND expires_at > NOW()) AS active_shares
         FROM files WHERE tenant_id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT
           CASE
             WHEN mime_type LIKE 'image/%' THEN 'Images'
             WHEN mime_type LIKE '%zip%' THEN 'Archives'
             ELSE 'Documents'
           END AS category,
           SUM(size_bytes)::bigint AS bytes
         FROM (
           SELECT DISTINCT ON (storage_key) storage_key, mime_type, size_bytes
           FROM file_versions
           WHERE tenant_id = $1 AND status = 'COMMITTED'
           ORDER BY storage_key, version_number ASC
         ) unique_blobs
         GROUP BY category`,
        [tenantId]
      ),
    ]);

    const t = tenantRes.rows[0];
    const c = countsRes.rows[0];
    const quotaBytes = Number(t.quota_bytes);
    const usedBytes = Number(t.used_bytes);
    const reservedBytes = Number(t.reserved_bytes);

    res.json({
      tenant: {
        id: t.id,
        name: t.name,
        slug: t.slug,
        type: t.type,
      },
      quota: {
        quotaBytes,
        usedBytes,
        reservedBytes,
        availableBytes: Math.max(0, quotaBytes - usedBytes - reservedBytes),
        percentUsed: Math.min(100, Math.round(((usedBytes + reservedBytes) / quotaBytes) * 1000) / 10),
      },
      stats: {
        activeFiles: c.active_files,
        trashedFiles: c.trashed_files,
        totalVersions: c.total_versions,
        activeShares: c.active_shares,
      },
      categories: categoryRes.rows.map((r) => ({ category: r.category, bytes: Number(r.bytes) })),
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/tenant/variant — Public view of active personal variant rules */
router.get("/variant", (_req, res) => {
  res.json({ variant: getPublicVariantInfo() });
});

/** GET /api/tenant/audit-logs — Immutable workspace security log */
router.get("/audit-logs", async (req, res, next) => {
  try {
    const action = String(req.query.action || "").trim();
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || "40"), 10) || 40));

    const params = [req.user.tenant_id];
    let where = "tenant_id = $1";
    if (action) {
      params.push(action);
      where += ` AND action = $${params.length}`;
    }
    params.push(limit);

    const { rows } = await pool.query(
      `SELECT id, actor_label AS "actorLabel", action, target_type AS "targetType",
              target_id AS "targetId", metadata, created_at AS "createdAt"
       FROM audit_logs
       WHERE ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params
    );

    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

/** GET /api/tenant/admin/tenants — SUPER_ADMIN cross-tenant quota overview */
router.get("/admin/tenants", requireRole("SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.name, t.slug, t.type,
              t.quota_bytes::bigint, t.used_bytes::bigint, t.reserved_bytes::bigint,
              (SELECT COUNT(*)::int FROM users u WHERE u.tenant_id = t.id) AS member_count,
              (SELECT COUNT(*)::int FROM files f WHERE f.tenant_id = t.id AND f.is_deleted = FALSE AND f.current_version_id IS NOT NULL) AS file_count
       FROM tenants t
       ORDER BY t.type ASC, t.name ASC`
    );

    res.json({
      tenants: rows.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        type: t.type,
        quotaBytes: Number(t.quota_bytes),
        usedBytes: Number(t.used_bytes),
        reservedBytes: Number(t.reserved_bytes),
        memberCount: t.member_count,
        fileCount: t.file_count,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/tenant/admin/tenants/:tenantId/quota — SUPER_ADMIN quota update */
router.patch("/admin/tenants/:tenantId/quota", requireRole("SUPER_ADMIN"), async (req, res, next) => {
  try {
    const data = quotaSchema.parse(req.body);
    const { tenantId } = req.params;

    const { rows: existing } = await pool.query(
      `SELECT id, name, quota_bytes::bigint, used_bytes::bigint FROM tenants WHERE id = $1`,
      [tenantId]
    );
    if (existing.length === 0) {
      throw new AppError(404, "TENANT_NOT_FOUND", "Tenant not found.");
    }

    const { rows } = await pool.query(
      `UPDATE tenants SET quota_bytes = $2 WHERE id = $1
       RETURNING id, name, slug, type, quota_bytes::bigint AS "quotaBytes", used_bytes::bigint AS "usedBytes", reserved_bytes::bigint AS "reservedBytes"`,
      [tenantId, data.quotaBytes]
    );

    await logAudit({
      tenantId,
      actorId: req.user.id,
      actorLabel: req.user.email,
      action: "QUOTA_UPDATED",
      targetType: "tenant",
      targetId: tenantId,
      metadata: {
        oldQuotaBytes: Number(existing[0].quota_bytes),
        newQuotaBytes: data.quotaBytes,
      },
    });

    const t = rows[0];
    res.json({
      tenant: {
        ...t,
        quotaBytes: Number(t.quotaBytes),
        usedBytes: Number(t.usedBytes),
        reservedBytes: Number(t.reservedBytes),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
