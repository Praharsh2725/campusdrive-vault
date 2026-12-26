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
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (env.ALLOWED_ORIGINS.includes(origin.replace(/\/+$/, ""))) return callback(null, true);
      return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json({ limit: "256kb" }));

app.use("/health", healthRoutes);
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false }), authRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/shares", sharesRoutes);
app.use("/api/public/share", rateLimit({ windowMs: 5 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false }), publicShareRouter);
app.use("/api/tenant", tenantRoutes);
app.get("/", (_req, res) => res.json({ service: "CampusDrive API", status: "running", health: "/health" }));
app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(env.PORT, () => {
  console.log(`[CampusDrive API] Listening on port ${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal) {
  console.log(`[CampusDrive API] Received ${signal}, shutting down...`);
  server.close(async () => { await pool.end(); process.exit(0); });
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));