import dotenv from "dotenv";

dotenv.config();

const REQUIRED = [
  "DATABASE_URL",
  "JWT_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

const missing = REQUIRED.filter((key) => !process.env[key] || process.env[key].trim() === "");

if (missing.length > 0 && process.env.SKIP_ENV_CHECK !== "true") {
  console.error(
    `[CampusDrive] Missing required environment variables: ${missing.join(", ")}\n` +
      `Copy backend/.env.example to backend/.env and fill in your Supabase & JWT values.`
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
  JWT_SECRET: process.env.JWT_SECRET || "dev-only-secret-change-in-production-32chars",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "12h",
  DATABASE_URL: process.env.DATABASE_URL || "",
  SUPABASE_URL: process.env.SUPABASE_URL || "",
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  SUPABASE_BUCKET: process.env.SUPABASE_BUCKET || "campusdrive-files",
});
