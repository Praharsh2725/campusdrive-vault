import dotenv from "dotenv";

dotenv.config();

const REQUIRED = ["DATABASE_URL", "JWT_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
const missing = REQUIRED.filter((key) => !process.env[key] || process.env[key].trim() === "");
const invalid = [];
const skipChecks = process.env.SKIP_ENV_CHECK === "true" && process.env.NODE_ENV !== "production";

function isPlaceholder(value) {
  return /<[^>]+>|replace_with_|aws-0-example/i.test(String(value || ""));
}

const databaseUrl = process.env.DATABASE_URL || "";
if (databaseUrl && (!/^postgres(?:ql)?:\/\//i.test(databaseUrl) || isPlaceholder(databaseUrl))) {
  invalid.push("DATABASE_URL must be the real PostgreSQL connection string from Supabase (not an example hostname or placeholder).");
}

const jwtSecret = process.env.JWT_SECRET || "";
if (jwtSecret && (jwtSecret.length < 32 || isPlaceholder(jwtSecret))) {
  invalid.push("JWT_SECRET must be a unique secret containing at least 32 characters.");
}

const supabaseUrl = process.env.SUPABASE_URL || "";
if (supabaseUrl) {
  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:" || isPlaceholder(supabaseUrl)) {
      invalid.push("SUPABASE_URL must be the real HTTPS project URL.");
    }
  } catch {
    invalid.push("SUPABASE_URL must be a valid HTTPS URL.");
  }
}

if (!skipChecks && (missing.length > 0 || invalid.length > 0)) {
  console.error(
    "[CampusDrive] Environment configuration is incomplete or invalid.\n" +
      (missing.length ? `Missing: ${missing.join(", ")}\n` : "") +
      (invalid.length ? invalid.map((message) => `- ${message}`).join("\n") + "\n" : "") +
      "Use the actual values from your Supabase project settings. Never commit .env files."
  );
  process.exit(1);
}

const rawOrigins = process.env.FRONTEND_URL || "http://localhost:5173";
const allowedOrigins = rawOrigins
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export const env = Object.freeze({
  PORT: Number(process.env.PORT) || 4000,
  NODE_ENV: process.env.NODE_ENV || "development",
  IS_PROD: process.env.NODE_ENV === "production",
  ALLOWED_ORIGINS: allowedOrigins,
  REGISTRATION_INVITE_CODE: process.env.REGISTRATION_INVITE_CODE || "",
  JWT_SECRET: process.env.JWT_SECRET || "dev-only-secret-change-in-production-32chars",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "12h",
  DATABASE_URL: databaseUrl,
  SUPABASE_URL: supabaseUrl,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  SUPABASE_BUCKET: process.env.SUPABASE_BUCKET || "campusdrive-files",
});
