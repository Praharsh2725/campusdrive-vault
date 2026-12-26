import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { VARIANT } from "../config/variant.js";
import {
  buildStorageKey,
  createSignedDownloadUrl,
  createSignedUploadUrl,
  getObjectMetadata,
  removeObjects,
} from "../services/storage.js";
import {
  getReservationExpiry,
  recomputeTenantUsedBytes,
  sweepStaleReservations,
} from "../services/quota.js";
import { logAudit } from "../services/audit.js";

const router = Router();
router.use(requireAuth);

const initUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z.number().int().positive().max(VARIANT.MAX_FILE_SIZE_BYTES, {
    message: `File exceeds max single-upload size of ${Math.round(
      VARIANT.MAX_FILE_SIZE_BYTES / (1024 * 1024)
    )} MB.`,
  }),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/, "Valid SHA-256 hex digest is required"),
  fileId: z.string().uuid().optional(),
  note: z.string().trim().max(240).optional(),
});

const renameSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  isDeleted: z.boolean().optional(),
});

/**
 * GET /api/files
 * Paginated, searchable, MIME-filterable tenant-scoped file listing.
 * Storage keys are intentionally NEVER exposed to clients.
 */
router.get("/", async (req, res, next) => {
  try {
    const trash = req.query.trash === "true";
    const q = String(req.query.q || "").trim();
    const category = String(req.query.category || "all").toLowerCase();
    const sort = String(req.query.sort || "updated_desc");
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "20"), 10) || 20));
    const offset = (page - 1) * limit;

    const params = [req.user.tenant_id, trash];
    const where = ["f.tenant_id = $1", "f.is_deleted = $2", "f.current_version_id IS NOT NULL"];

    if (q) {
      params.push(`%${q}%`);
      where.push(`f.name ILIKE $${params.length}`);
    }

    if (category === "documents") {
      where.push(
        `(f.mime_type = 'application/pdf' OR f.mime_type LIKE 'text/%' OR f.mime_type LIKE 'application/vnd.openxmlformats%' OR f.mime_type = 'application/json')`
      );
    } else if (category === "images") {
      where.push(`f.mime_type LIKE 'image/%'`);
    } else if (category === "archives") {
      where.push(`f.mime_type LIKE '%zip%'`);
    }

    const orderMap = {
      updated_desc: "f.updated_at DESC",
      updated_asc: "f.updated_at ASC",
      name_asc: "LOWER(f.name) ASC",
      size_desc: "cv.size_bytes DESC",
    };
    const orderBy = orderMap[sort] || orderMap.updated_desc;

    const whereSql = where.join(" AND ");

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM files f WHERE ${whereSql}`,
      params
    );

    params.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT f.id, f.name, f.mime_type AS "mimeType", f.is_deleted AS "isDeleted",
              f.deleted_at AS "deletedAt", f.created_at AS "createdAt", f.updated_at AS "updatedAt",
              cv.id AS "currentVersionId", cv.version_number AS "versionNumber",
              cv.size_bytes::bigint AS "sizeBytes", cv.sha256, cv.note,
              u.name AS "ownerName",
              (SELECT COUNT(*)::int FROM file_versions fv
               WHERE fv.file_id = f.id AND fv.status = 'COMMITTED') AS "versionCount",
              (SELECT COUNT(*)::int FROM share_links sl
               WHERE sl.file_id = f.id AND sl.revoked_at IS NULL AND sl.expires_at > NOW()) AS "activeShareCount"
       FROM files f
       JOIN file_versions cv ON cv.id = f.current_version_id
       JOIN users u ON u.id = f.owner_id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    const files = rows.map((r) => ({ ...r, sizeBytes: Number(r.sizeBytes) }));

    res.json({
      files,
      pagination: {
        page,
        limit,
        total: countResult.rows[0].total,
        totalPages: Math.max(1, Math.ceil(countResult.rows[0].total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/files/init-upload (Step 1 of Direct-to-Cloud Upload)
 * 1. Sweeps stale pending reservations
 * 2. Locks tenant row (SELECT ... FOR UPDATE) for race-free quota enforcement
 * 3. Reserves quota & creates PENDING version row
 * 4. Returns a short-lived signed Supabase Storage upload URL
 */
router.post(
  "/init-upload",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const data = initUploadSchema.parse(req.body);

      if (!VARIANT.ALLOWED_MIME_TYPES.includes(data.mimeType)) {
        throw new AppError(
          415,
          "UNSUPPORTED_MIME",
          `File type "${data.mimeType}" is not allowed by workspace policy.`
        );
      }

      // Clean expired reservations before checking available space
      await sweepStaleReservations(req.user.tenant_id);

      const result = await withTransaction(async (client) => {
        // Atomic row lock guarantees concurrent uploads cannot bypass quota!
        const { rows: tenantRows } = await client.query(
          `SELECT id, quota_bytes, used_bytes, reserved_bytes
           FROM tenants WHERE id = $1 FOR UPDATE`,
          [req.user.tenant_id]
        );

        const tenant = tenantRows[0];
        const quotaBytes = Number(tenant.quota_bytes);
        const usedBytes = Number(tenant.used_bytes);
        const reservedBytes = Number(tenant.reserved_bytes);
        const availableBytes = Math.max(0, quotaBytes - usedBytes - reservedBytes);

        if (data.sizeBytes > availableBytes) {
          await logAudit(
            {
              tenantId: req.user.tenant_id,
              actorId: req.user.id,
              actorLabel: req.user.email,
              action: "QUOTA_REJECTED",
              targetType: "tenant",
              targetId: req.user.tenant_id,
              metadata: {
                fileName: data.fileName,
                requestedBytes: data.sizeBytes,
                availableBytes,
              },
            },
            client
          );

          throw new AppError(
            413,
            "QUOTA_EXCEEDED",
            `Not enough storage quota. Available: ${(availableBytes / (1024 * 1024)).toFixed(
              2
            )} MB, required: ${(data.sizeBytes / (1024 * 1024)).toFixed(2)} MB.`
          );
        }

        let fileId;
        let nextVersionNumber = 1;
        let isNewFile = true;

        if (data.fileId) {
          const { rows: fileRows } = await client.query(
            `SELECT id, is_deleted FROM files WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
            [data.fileId, req.user.tenant_id]
          );
          if (fileRows.length === 0) {
            throw new AppError(404, "FILE_NOT_FOUND", "Target file not found in your workspace.");
          }
          if (fileRows[0].is_deleted) {
            throw new AppError(409, "FILE_IN_TRASH", "Restore this file from trash before uploading a new version.");
          }

          fileId = fileRows[0].id;
          isNewFile = false;

          const { rows: vRows } = await client.query(
            `SELECT COALESCE(MAX(version_number), 0)::int AS max_v
             FROM file_versions WHERE file_id = $1`,
            [fileId]
          );
          nextVersionNumber = vRows[0].max_v + 1;
        } else {
          const { rows: createdFile } = await client.query(
            `INSERT INTO files (tenant_id, owner_id, name, mime_type)
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [req.user.tenant_id, req.user.id, data.fileName, data.mimeType]
          );
          fileId = createdFile[0].id;
        }

        const storageKey = buildStorageKey(
          req.user.tenant_id,
          fileId,
          nextVersionNumber,
          data.fileName
        );
        const expiresAt = getReservationExpiry();

        const { rows: versionRows } = await client.query(
          `INSERT INTO file_versions
             (file_id, tenant_id, version_number, storage_key, size_bytes, sha256, mime_type, uploaded_by, status, note, reservation_expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9, $10)
           RETURNING id`,
          [
            fileId,
            req.user.tenant_id,
            nextVersionNumber,
            storageKey,
            data.sizeBytes,
            data.sha256.toLowerCase(),
            data.mimeType,
            req.user.id,
            data.note || (isNewFile ? "Initial upload" : `Version ${nextVersionNumber}`),
            expiresAt,
          ]
        );

        await client.query(
          `UPDATE tenants SET reserved_bytes = reserved_bytes + $2 WHERE id = $1`,
          [req.user.tenant_id, data.sizeBytes]
        );

        return {
          fileId,
          versionId: versionRows[0].id,
          versionNumber: nextVersionNumber,
          storageKey,
          reservationExpiresAt: expiresAt.toISOString(),
        };
      });

      // Issue direct-to-cloud signed upload URL (browser uploads directly to Supabase!)
      let upload;
      try {
        upload = await createSignedUploadUrl(result.storageKey);
      } catch (storageErr) {
        // Compensate immediately if signing fails so quota never leaks
        await abortPendingVersion(req.user.tenant_id, result.fileId, result.versionId);
        throw storageErr;
      }

      res.status(201).json({
        fileId: result.fileId,
        versionId: result.versionId,
        versionNumber: result.versionNumber,
        reservationExpiresAt: result.reservationExpiresAt,
        uploadUrl: upload.signedUrl,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/files/:fileId/versions/:versionId/confirm (Step 2 of Upload)
 * Verifies the uploaded blob actually exists in Supabase private storage,
 * commits the version, moves reserved_bytes -> used_bytes, and enforces
 * MAX_VERSIONS_PER_FILE retention cleanly using ref-counted blob deletion.
 */
router.post(
  "/:fileId/versions/:versionId/confirm",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const { fileId, versionId } = req.params;

      const { rows: versionRows } = await pool.query(
        `SELECT id, file_id, tenant_id, version_number, storage_key, size_bytes, mime_type, status
         FROM file_versions
         WHERE id = $1 AND file_id = $2 AND tenant_id = $3`,
        [versionId, fileId, req.user.tenant_id]
      );

      if (versionRows.length === 0) {
        throw new AppError(404, "VERSION_NOT_FOUND", "Pending upload not found.");
      }

      const version = versionRows[0];
      if (version.status === "COMMITTED") {
        return res.json({ status: "already_committed", fileId, versionId });
      }
      if (version.status !== "PENDING") {
        throw new AppError(409, "UPLOAD_EXPIRED", "This upload reservation expired or was aborted.");
      }

      // Verify blob truly exists in Supabase private bucket before committing metadata
      const objectInfo = await getObjectMetadata(version.storage_key);
      if (!objectInfo) {
        await abortPendingVersion(req.user.tenant_id, fileId, versionId);
        throw new AppError(400, "OBJECT_MISSING", "Uploaded file was not found in cloud storage.");
      }

      const actualSize = objectInfo.size > 0 ? objectInfo.size : Number(version.size_bytes);
      const reservedSize = Number(version.size_bytes);

      if (actualSize > VARIANT.MAX_FILE_SIZE_BYTES) {
        await abortPendingVersion(req.user.tenant_id, fileId, versionId);
        await removeObjects([version.storage_key]);
        throw new AppError(413, "FILE_TOO_LARGE", "Uploaded object exceeds the maximum allowed size.");
      }

      const prunedKeys = [];

      const outcome = await withTransaction(async (client) => {
        const { rows: tenantRows } = await client.query(
          `SELECT quota_bytes, used_bytes, reserved_bytes
           FROM tenants WHERE id = $1 FOR UPDATE`,
          [req.user.tenant_id]
        );

        const tenant = tenantRows[0];
        const delta = actualSize - reservedSize;
        if (delta > 0 && Number(tenant.used_bytes) + Number(tenant.reserved_bytes) + delta > Number(tenant.quota_bytes)) {
          throw new AppError(413, "QUOTA_EXCEEDED", "Actual uploaded size exceeded remaining quota.");
        }

        await client.query(
          `UPDATE file_versions
           SET status = 'COMMITTED', size_bytes = $2, reservation_expires_at = NULL
           WHERE id = $1`,
          [versionId, actualSize]
        );

        await client.query(
          `UPDATE files
           SET current_version_id = $2, mime_type = $3
           WHERE id = $1`,
          [fileId, versionId, version.mime_type]
        );

        await client.query(
          `UPDATE tenants
           SET reserved_bytes = GREATEST(0, reserved_bytes - $2)
           WHERE id = $1`,
          [req.user.tenant_id, reservedSize]
        );

        // Enforce MAX_VERSIONS_PER_FILE retention policy (oldest unreferenced blobs pruned)
        if (VARIANT.MAX_VERSIONS_PER_FILE > 0) {
          const { rows: committed } = await client.query(
            `SELECT id, storage_key
             FROM file_versions
             WHERE file_id = $1 AND status = 'COMMITTED'
             ORDER BY version_number DESC`,
            [fileId]
          );

          if (committed.length > VARIANT.MAX_VERSIONS_PER_FILE) {
            const toPrune = committed.slice(VARIANT.MAX_VERSIONS_PER_FILE);
            const pruneIds = toPrune.map((v) => v.id);
            await client.query(`DELETE FROM file_versions WHERE id = ANY($1::uuid[])`, [pruneIds]);

            for (const old of toPrune) {
              const { rows: stillUsed } = await client.query(
                `SELECT 1 FROM file_versions WHERE storage_key = $1 LIMIT 1`,
                [old.storage_key]
              );
              if (stillUsed.length === 0) prunedKeys.push(old.storage_key);
            }
          }
        }

        const usedBytes = await recomputeTenantUsedBytes(client, req.user.tenant_id);

        await logAudit(
          {
            tenantId: req.user.tenant_id,
            actorId: req.user.id,
            actorLabel: req.user.email,
            action: version.version_number === 1 ? "UPLOAD_COMMIT" : "NEW_VERSION_COMMIT",
            targetType: "file",
            targetId: fileId,
            metadata: {
              versionId,
              versionNumber: version.version_number,
              sizeBytes: actualSize,
              prunedVersions: prunedKeys.length,
            },
          },
          client
        );

        return { usedBytes, prunedCount: prunedKeys.length };
      });

      if (prunedKeys.length > 0) {
        await removeObjects(prunedKeys);
      }

      res.json({
        status: "committed",
        fileId,
        versionId,
        versionNumber: version.version_number,
        sizeBytes: actualSize,
        usedBytes: outcome.usedBytes,
        prunedVersions: outcome.prunedCount,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/files/:fileId/versions/:versionId/abort
 * Releases reserved quota and cleans up any partial upload if the user cancels.
 */
router.post(
  "/:fileId/versions/:versionId/abort",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      await abortPendingVersion(req.user.tenant_id, req.params.fileId, req.params.versionId);
      res.json({ status: "aborted" });
    } catch (err) {
      next(err);
    }
  }
);

/** GET /api/files/:fileId/versions — Full immutable version history */
router.get("/:fileId/versions", async (req, res, next) => {
  try {
    const { fileId } = req.params;
    const { rows: fileRows } = await pool.query(
      `SELECT id, name, current_version_id AS "currentVersionId"
       FROM files WHERE id = $1 AND tenant_id = $2`,
      [fileId, req.user.tenant_id]
    );
    if (fileRows.length === 0) {
      throw new AppError(404, "FILE_NOT_FOUND", "File not found in your workspace.");
    }

    const { rows } = await pool.query(
      `SELECT fv.id, fv.version_number AS "versionNumber", fv.size_bytes::bigint AS "sizeBytes",
              fv.sha256, fv.mime_type AS "mimeType", fv.note,
              fv.restored_from_version AS "restoredFromVersion",
              fv.created_at AS "createdAt", u.name AS "uploadedByName"
       FROM file_versions fv
       JOIN users u ON u.id = fv.uploaded_by
       WHERE fv.file_id = $1 AND fv.tenant_id = $2 AND fv.status = 'COMMITTED'
       ORDER BY fv.version_number DESC`,
      [fileId, req.user.tenant_id]
    );

    res.json({
      file: fileRows[0],
      versions: rows.map((v) => ({ ...v, sizeBytes: Number(v.sizeBytes) })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/files/:fileId/versions/:versionId/restore
 * Non-destructive restore: creates version N+1 pointing to the old blob's storage_key!
 * Zero extra cloud bytes consumed and history stays completely immutable.
 */
router.post(
  "/:fileId/versions/:versionId/restore",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const { fileId, versionId } = req.params;

      const restored = await withTransaction(async (client) => {
        const { rows: fileRows } = await client.query(
          `SELECT id, name, is_deleted FROM files WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
          [fileId, req.user.tenant_id]
        );
        if (fileRows.length === 0) {
          throw new AppError(404, "FILE_NOT_FOUND", "File not found.");
        }
        if (fileRows[0].is_deleted) {
          throw new AppError(409, "FILE_IN_TRASH", "Restore the file from trash first.");
        }

        const { rows: sourceRows } = await client.query(
          `SELECT id, version_number, storage_key, size_bytes, sha256, mime_type
           FROM file_versions
           WHERE id = $1 AND file_id = $2 AND tenant_id = $3 AND status = 'COMMITTED'`,
          [versionId, fileId, req.user.tenant_id]
        );
        if (sourceRows.length === 0) {
          throw new AppError(404, "VERSION_NOT_FOUND", "Target version not found.");
        }
        const src = sourceRows[0];

        const { rows: maxRows } = await client.query(
          `SELECT COALESCE(MAX(version_number), 0)::int AS max_v
           FROM file_versions WHERE file_id = $1`,
          [fileId]
        );
        const newVersionNumber = maxRows[0].max_v + 1;

        const { rows: created } = await client.query(
          `INSERT INTO file_versions
             (file_id, tenant_id, version_number, storage_key, size_bytes, sha256, mime_type, uploaded_by, status, restored_from_version, note)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'COMMITTED', $9, $10)
           RETURNING id, version_number AS "versionNumber", size_bytes::bigint AS "sizeBytes", sha256, restored_from_version AS "restoredFromVersion", note, created_at AS "createdAt"`,
          [
            fileId,
            req.user.tenant_id,
            newVersionNumber,
            src.storage_key,
            src.size_bytes,
            src.sha256,
            src.mime_type,
            req.user.id,
            src.version_number,
            `Restored from v${src.version_number}`,
          ]
        );

        await client.query(
          `UPDATE files SET current_version_id = $2, mime_type = $3 WHERE id = $1`,
          [fileId, created[0].id, src.mime_type]
        );

        await logAudit(
          {
            tenantId: req.user.tenant_id,
            actorId: req.user.id,
            actorLabel: req.user.email,
            action: "VERSION_RESTORE",
            targetType: "file",
            targetId: fileId,
            metadata: { restoredFrom: src.version_number, newVersion: newVersionNumber },
          },
          client
        );

        return { ...created[0], sizeBytes: Number(created[0].sizeBytes) };
      });

      res.status(201).json({ version: restored });
    } catch (err) {
      next(err);
    }
  }
);

/** GET /api/files/:fileId/download?versionId=... — Issues 60s signed download URL */
router.get("/:fileId/download", async (req, res, next) => {
  try {
    const { fileId } = req.params;
    const versionId = req.query.versionId ? String(req.query.versionId) : null;

    const query = versionId
      ? `SELECT f.name, fv.id AS version_id, fv.storage_key, fv.version_number
         FROM files f
         JOIN file_versions fv ON fv.file_id = f.id AND fv.id = $3
         WHERE f.id = $1 AND f.tenant_id = $2 AND fv.status = 'COMMITTED'`
      : `SELECT f.name, fv.id AS version_id, fv.storage_key, fv.version_number
         FROM files f
         JOIN file_versions fv ON fv.id = f.current_version_id
         WHERE f.id = $1 AND f.tenant_id = $2 AND fv.status = 'COMMITTED'`;

    const params = versionId ? [fileId, req.user.tenant_id, versionId] : [fileId, req.user.tenant_id];
    const { rows } = await pool.query(query, params);

    if (rows.length === 0) {
      throw new AppError(404, "FILE_NOT_FOUND", "File or version not found.");
    }

    const row = rows[0];
    const downloadUrl = await createSignedDownloadUrl(
      row.storage_key,
      row.name,
      VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS
    );

    await logAudit({
      tenantId: req.user.tenant_id,
      actorId: req.user.id,
      actorLabel: req.user.email,
      action: "FILE_DOWNLOADED",
      targetType: "file",
      targetId: fileId,
      metadata: { versionNumber: row.version_number },
    });

    res.json({
      downloadUrl,
      fileName: row.name,
      versionNumber: row.version_number,
      expiresInSeconds: VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS,
    });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/files/:fileId — Rename file or restore from trash */
router.patch(
  "/:fileId",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const data = renameSchema.parse(req.body);
      const { fileId } = req.params;

      const { rows: existing } = await pool.query(
        `SELECT id, name, is_deleted FROM files WHERE id = $1 AND tenant_id = $2`,
        [fileId, req.user.tenant_id]
      );
      if (existing.length === 0) {
        throw new AppError(404, "FILE_NOT_FOUND", "File not found.");
      }

      const nextName = data.name ?? existing[0].name;
      const nextDeleted = data.isDeleted ?? existing[0].is_deleted;

      const { rows } = await pool.query(
        `UPDATE files
         SET name = $3,
             is_deleted = $4,
             deleted_at = CASE WHEN $4 THEN COALESCE(deleted_at, NOW()) ELSE NULL END
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, name, is_deleted AS "isDeleted", deleted_at AS "deletedAt", updated_at AS "updatedAt"`,
        [fileId, req.user.tenant_id, nextName, nextDeleted]
      );

      await logAudit({
        tenantId: req.user.tenant_id,
        actorId: req.user.id,
        actorLabel: req.user.email,
        action: data.isDeleted === false ? "FILE_RESTORED" : "FILE_RENAMED",
        targetType: "file",
        targetId: fileId,
        metadata: { oldName: existing[0].name, newName: nextName },
      });

      res.json({ file: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/files/:fileId
 * Default: soft delete to Trash (preserves quota & versions until emptied).
 * ?permanent=true: hard-deletes file, removes unreferenced cloud blobs, reclaims exact quota.
 */
router.delete(
  "/:fileId",
  requireRole("SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"),
  async (req, res, next) => {
    try {
      const { fileId } = req.params;
      const permanent = req.query.permanent === "true";

      if (!permanent) {
        const { rows } = await pool.query(
          `UPDATE files SET is_deleted = TRUE, deleted_at = NOW()
           WHERE id = $1 AND tenant_id = $2
           RETURNING id, name`,
          [fileId, req.user.tenant_id]
        );
        if (rows.length === 0) {
          throw new AppError(404, "FILE_NOT_FOUND", "File not found.");
        }

        await logAudit({
          tenantId: req.user.tenant_id,
          actorId: req.user.id,
          actorLabel: req.user.email,
          action: "FILE_TRASHED",
          targetType: "file",
          targetId: fileId,
          metadata: { fileName: rows[0].name },
        });

        return res.json({ status: "trashed", fileId });
      }

      const blobKeysToRemove = [];
      const usedBytes = await withTransaction(async (client) => {
        await client.query(`SELECT id FROM tenants WHERE id = $1 FOR UPDATE`, [req.user.tenant_id]);

        const { rows: fileRows } = await client.query(
          `SELECT id, name FROM files WHERE id = $1 AND tenant_id = $2`,
          [fileId, req.user.tenant_id]
        );
        if (fileRows.length === 0) {
          throw new AppError(404, "FILE_NOT_FOUND", "File not found.");
        }

        const { rows: versions } = await client.query(
          `SELECT storage_key, size_bytes, status FROM file_versions WHERE file_id = $1`,
          [fileId]
        );

        const pendingBytes = versions
          .filter((v) => v.status === "PENDING")
          .reduce((acc, v) => acc + Number(v.size_bytes), 0);

        const uniqueKeys = [...new Set(versions.map((v) => v.storage_key))];

        await client.query(`DELETE FROM files WHERE id = $1`, [fileId]);

        for (const key of uniqueKeys) {
          const { rows: stillUsed } = await client.query(
            `SELECT 1 FROM file_versions WHERE storage_key = $1 LIMIT 1`,
            [key]
          );
          if (stillUsed.length === 0) blobKeysToRemove.push(key);
        }

        if (pendingBytes > 0) {
          await client.query(
            `UPDATE tenants SET reserved_bytes = GREATEST(0, reserved_bytes - $2) WHERE id = $1`,
            [req.user.tenant_id, pendingBytes]
          );
        }

        const nextUsed = await recomputeTenantUsedBytes(client, req.user.tenant_id);

        await logAudit(
          {
            tenantId: req.user.tenant_id,
            actorId: req.user.id,
            actorLabel: req.user.email,
            action: "FILE_PERMANENTLY_DELETED",
            targetType: "file",
            targetId: fileId,
            metadata: { fileName: fileRows[0].name, removedObjects: blobKeysToRemove.length },
          },
          client
        );

        return nextUsed;
      });

      await removeObjects(blobKeysToRemove);

      res.json({ status: "deleted", fileId, usedBytes });
    } catch (err) {
      next(err);
    }
  }
);

/** Helper to safely abort a pending upload reservation & clean orphan objects */
async function abortPendingVersion(tenantId, fileId, versionId) {
  let orphanKey = null;

  await withTransaction(async (client) => {
    await client.query(`SELECT id FROM tenants WHERE id = $1 FOR UPDATE`, [tenantId]);

    const { rows } = await client.query(
      `SELECT id, storage_key, size_bytes, status
       FROM file_versions
       WHERE id = $1 AND file_id = $2 AND tenant_id = $3 FOR UPDATE`,
      [versionId, fileId, tenantId]
    );
    if (rows.length === 0 || rows[0].status !== "PENDING") return;

    const v = rows[0];
    orphanKey = v.storage_key;

    await client.query(
      `UPDATE file_versions SET status = 'FAILED', reservation_expires_at = NULL WHERE id = $1`,
      [versionId]
    );
    await client.query(
      `UPDATE tenants SET reserved_bytes = GREATEST(0, reserved_bytes - $2) WHERE id = $1`,
      [tenantId, Number(v.size_bytes)]
    );

    // Delete empty logical file if v1 never committed
    await client.query(
      `DELETE FROM files
       WHERE id = $1 AND current_version_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM file_versions WHERE file_id = $1 AND status = 'COMMITTED')`,
      [fileId]
    );
  });

  if (orphanKey) {
    await removeObjects([orphanKey]);
  }
}

export default router;
