import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import healthRoutes from "./routes/health.js";
import authRoutes from "./routes/auth.js";
import filesRoutes from "./routes/files.js";
import sharesRoutes, { publicShareRouter } from "./routes/shares.js";
import tenantRoutes from "./routes/tenant.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

const app = express();

// Required when running behind Render / Vercel reverse proxies for accurate rate-limit IPs
app.set("trust proxy", 1);

// Security headers
app.use(helmet());

// Strict CORS allowlist (local dev + deployed Vercel domain)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true); // allow curl / health checks
      const normalized = origin.replace(/\/+$/, "");
      if (env.ALLOWED_ORIGINS.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "256kb" }));

// Rate limits protect free-tier resources & prevent brute-forcing passwords/tokens
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many auth attempts. Please wait a bit." } },
});

const sharePublicLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many share requests. Try again shortly." } },
});

// Root friendly banner
app.get("/", (_req, res) => {
  res.json({
    service: "CampusDrive API",
    status: "running",
    health: "/health",
  });
});

// Core routes
app.use("/health", healthRoutes);
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/shares", sharesRoutes);
app.use("/api/public/share", sharePublicLimiter, publicShareRouter);
app.use("/api/tenant", tenantRoutes);

// 404 & centralized error formatter
app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(env.PORT, () => {
  console.log(`[CampusDrive API] Listening on port ${env.PORT} (${env.NODE_ENV})`);
  console.log(`[CampusDrive API] Allowed origins: ${env.ALLOWED_ORIGINS.join(", ")}`);
});

// Graceful shutdown for Render zero-downtime restarts
function shutdown(signal) {
  console.log(`[CampusDrive API] Received ${signal}, shutting down cleanly...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
