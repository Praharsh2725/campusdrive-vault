import { Router } from "express";
import { pingDatabase } from "../db/pool.js";
import { pingStorage } from "../services/storage.js";
import { getPublicVariantInfo } from "../config/variant.js";

const router = Router();

/**
 * GET /health — Required live health probe for evaluators & Render
 * Checks PostgreSQL connectivity AND private Supabase Storage bucket reachability.
 */
router.get("/", async (_req, res) => {
  const checks = {
    database: { status: "down", latencyMs: null },
    storage: { status: "down", latencyMs: null },
  };

  let allOk = true;

  try {
    checks.database.latencyMs = await pingDatabase();
    checks.database.status = "connected";
  } catch (err) {
    allOk = false;
    checks.database.error = err.message;
  }

  try {
    checks.storage.latencyMs = await pingStorage();
    checks.storage.status = "connected";
  } catch (err) {
    allOk = false;
    checks.storage.error = err.message;
  }

  res.status(allOk ? 200 : 503).json({
    status: allOk ? "ok" : "degraded",
    service: "campusdrive-api",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks,
    variant: getPublicVariantInfo(),
  });
});

export default router;
