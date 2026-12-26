import { ZodError } from "zod";

export class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: err.errors[0]?.message || "Invalid request payload.",
        details: err.errors.map((e) => ({ field: e.path.join("."), message: e.message })),
      },
    });
  }

  // Postgres unique violation / invalid UUID
  if (err?.code === "23505") {
    return res.status(409).json({
      error: { code: "CONFLICT", message: "A record with that unique value already exists." },
    });
  }
  if (err?.code === "22P02") {
    return res.status(400).json({
      error: { code: "INVALID_ID", message: "Invalid identifier format." },
    });
  }

  console.error("[Server Error]", err);
  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Something went wrong on the server. Please try again.",
    },
  });
}
