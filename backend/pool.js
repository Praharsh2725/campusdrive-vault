import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;

// Render + Supabase requires SSL on external connections
const needsSsl =
  env.DATABASE_URL.includes("supabase.com") ||
  env.DATABASE_URL.includes("supabase.co") ||
  env.IS_PROD;

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 12,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
});

pool.on("error", (err) => {
  console.error("[DB] Unexpected idle client error:", err.message);
});

/**
 * Runs a callback inside an atomic PostgreSQL transaction.
 * Automatically commits on success and rolls back on any error.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("[DB] Rollback failed:", rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function pingDatabase() {
  const start = Date.now();
  await pool.query("SELECT 1");
  return Date.now() - start;
}
