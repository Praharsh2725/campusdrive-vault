import { pool } from "../db/pool.js";

export async function logAudit(
  { tenantId, actorId = null, actorLabel = "system", action, targetType = null, targetId = null, metadata = {} },
  client = null
) {
  const executor = client || pool;
  try {
    await executor.query(
      `INSERT INTO audit_logs (tenant_id, actor_id, actor_label, action, target_type, target_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [tenantId, actorId, actorLabel, action, targetType, targetId, JSON.stringify(metadata)]
    );
  } catch (err) {
    if (client) throw err;
    console.warn("[Audit] Failed to record event:", err.message);
  }
}