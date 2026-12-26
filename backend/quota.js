import { withTransaction } from "../db/pool.js";
import { removeObjects } from "./storage.js";
import { logAudit } from "./audit.js";
import { VARIANT } from "../config/variant.js";

/**
 * Sweeps stale PENDING upload reservations for a tenant (older than TTL).
 * Releases their reserved bytes AND deletes any orphaned cloud objects.
 *
 * Called opportunistically before reserving new quota so free-tier setups
 * never need a separate paid cron daemon!
 */
export async function sweepStaleReservations(tenantId) {
  const orphanKeys = [];

  await withTransaction(async (client) => {
    // Row-lock the tenant so reserved_bytes stays exact under concurrency
    await client.query(`SELECT id FROM tenants WHERE id = $1 FOR UPDATE`, [tenantId]);

    const { rows: expired } = await client.query(
      `SELECT id, file_id, storage_key, size_bytes
       FROM file_versions
       WHERE tenant_id = $1
         AND status = 'PENDING'
         AND reservation_expires_at IS NOT NULL
         AND reservation_expires_at < NOW()`,
      [tenantId]
    );

    if (expired.length === 0) return;

    let releasedBytes = 0;
    const versionIds = [];
    const fileIds = new Set();

    for (const row of expired) {
      releasedBytes += Number(row.size_bytes);
      versionIds.push(row.id);
      fileIds.add(row.file_id);
      orphanKeys.push(row.storage_key);
    }

    await client.query(
      `UPDATE file_versions
       SET status = 'FAILED', reservation_expires_at = NULL
       WHERE id = ANY($1::uuid[])`,
      [versionIds]
    );

    await client.query(
      `UPDATE tenants
       SET reserved_bytes = GREATEST(0, reserved_bytes - $2)
       WHERE id = $1`,
      [tenantId, releasedBytes]
    );

    // Clean up empty logical file placeholders that never got a committed v1
    await client.query(
      `DELETE FROM files
       WHERE id = ANY($1::uuid[])
         AND current_version_id IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM file_versions fv
           WHERE fv.file_id = files.id AND fv.status = 'COMMITTED'
         )`,
      [Array.from(fileIds)]
    );

    await logAudit(
      {
        tenantId,
        actorLabel: "quota-sweeper",
        action: "RESERVATION_EXPIRED",
        targetType: "tenant",
        targetId: tenantId,
        metadata: { releasedBytes, count: expired.length },
      },
      client
    );
  });

  if (orphanKeys.length > 0) {
    await removeObjects(orphanKeys);
  }
}

/** Returns expiration timestamp for a new pending upload reservation */
export function getReservationExpiry() {
  return new Date(Date.now() + VARIANT.UPLOAD_RESERVATION_TTL_MINUTES * 60 * 1000);
}

/**
 * Computes exact storage bytes billed to a tenant by counting each UNIQUE
 * committed storage_key only once (dedup-aware restore never double-bills!).
 */
export async function recomputeTenantUsedBytes(client, tenantId) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS total_bytes
     FROM (
       SELECT DISTINCT ON (storage_key) storage_key, size_bytes
       FROM file_versions
       WHERE tenant_id = $1 AND status = 'COMMITTED'
       ORDER BY storage_key, version_number ASC
     ) unique_blobs`,
    [tenantId]
  );

  const usedBytes = Number(rows[0].total_bytes);
  await client.query(`UPDATE tenants SET used_bytes = $2 WHERE id = $1`, [tenantId, usedBytes]);
  return usedBytes;
}
