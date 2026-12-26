import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { AppError } from "./errorHandler.js";

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      tenantId: user.tenant_id,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

/**
 * Stateless JWT authentication middleware.
 * Hydrates req.user with live tenant/role metadata from PostgreSQL so
 * revocations or role updates take effect immediately.
 */
export async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
      throw new AppError(401, "AUTH_REQUIRED", "Please sign in to continue.");
    }

    const token = header.slice(7).trim();
    let payload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET);
    } catch {
      throw new AppError(401, "INVALID_TOKEN", "Session expired or invalid. Please sign in again.");
    }

    const { rows } = await pool.query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.role,
              t.name AS tenant_name, t.slug AS tenant_slug, t.type AS tenant_type
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = $1`,
      [payload.sub]
    );

    if (rows.length === 0) {
      throw new AppError(401, "USER_NOT_FOUND", "Account no longer exists.");
    }

    req.user = rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

/** Role-based access control guard */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "AUTH_REQUIRED", "Please sign in to continue."));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(403, "FORBIDDEN", `Requires one of these roles: ${allowedRoles.join(", ")}.`)
      );
    }
    next();
  };
}
