import { Router } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { env } from "../config/env.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { logAudit } from "../services/audit.js";

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  tenantId: z.string().uuid("Please choose a valid ABES club or department"),
  inviteCode: z.string().min(16).max(256),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

router.get("/tenants", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT id, name, slug, type FROM tenants ORDER BY type ASC, name ASC`);
    res.json({ tenants: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/register", async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const configuredCode = env.REGISTRATION_INVITE_CODE;
    const submittedCode = Buffer.from(data.inviteCode, "utf8");
    const expectedCode = Buffer.from(configuredCode, "utf8");
    if (!configuredCode || submittedCode.length !== expectedCode.length || !crypto.timingSafeEqual(submittedCode, expectedCode)) {
      throw new AppError(403, "REGISTRATION_INVITE_REQUIRED", "Registration requires a valid workspace invitation code. Contact your workspace administrator.");
    }
    const { rows: tenantRows } = await pool.query(
      `SELECT id, name, slug, type FROM tenants WHERE id = $1`,
      [data.tenantId]
    );
    if (tenantRows.length === 0) {
      throw new AppError(404, "TENANT_NOT_FOUND", "Selected club or department does not exist.");
    }
    const existing = await pool.query(`SELECT id FROM users WHERE email = $1`, [data.email]);
    if (existing.rows.length > 0) {
      throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists.");
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const { rows } = await pool.query(
      `INSERT INTO users (tenant_id, name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, 'MEMBER', TRUE)
       RETURNING id, tenant_id, name, email, role, created_at`,
      [data.tenantId, data.name, data.email, passwordHash]
    );

    const user = rows[0];
    const tenant = tenantRows[0];
    const token = signToken(user);

    await logAudit({
      tenantId: user.tenant_id,
      actorId: user.id,
      actorLabel: user.email,
      action: "USER_REGISTERED",
      targetType: "user",
      targetId: user.id,
      metadata: { role: user.role },
    });

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenant_id,
        tenantName: tenant.name,
        tenantSlug: tenant.slug,
        tenantType: tenant.type,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.password_hash, u.role,
              t.name AS tenant_name, t.slug AS tenant_slug, t.type AS tenant_type
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE u.email = $1 AND u.is_active = TRUE`,
      [data.email]
    );
    if (rows.length === 0) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");
    }
    const user = rows[0];
    const ok = await bcrypt.compare(data.password, user.password_hash);
    if (!ok) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");
    }
    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenant_id,
        tenantName: user.tenant_name,
        tenantSlug: user.tenant_slug,
        tenantType: user.tenant_type,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, (req, res) => {
  const u = req.user;
  res.json({
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      tenantId: u.tenant_id,
      tenantName: u.tenant_name,
      tenantSlug: u.tenant_slug,
      tenantType: u.tenant_type,
    },
  });
});

export default router;