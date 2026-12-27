import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function ensureCsrfToken(req: Request): string {
  if (!req.session) {
    throw new Error("Session middleware must run before CSRF helpers.");
  }
  if (!req.session.csrfToken) {
    req.session.csrfToken = generateCsrfToken();
  }
  return req.session.csrfToken;
}

export function timingSafeTokenEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length === 0 || b.length === 0) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Synchronizer-token CSRF protection middleware for cookie-authenticated mutations.
 * Exempt paths are explicitly non-session-mutating public entrypoints.
 */
export function createCsrfMiddleware(options?: {
  exemptPaths?: Set<string>;
  allowedOrigins?: string[];
}) {
  const exemptPaths =
    options?.exemptPaths ??
    new Set([
      "/health",
      "/api/auth/login",
      "/api/auth/register",
      "/api/messages",
    ]);
  const allowedOrigins = options?.allowedOrigins ?? [];

  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (exemptPaths.has(req.path)) return next();

    // Only enforce token when request carries an authenticated session
    // (unauthenticated calls to protected routes will be rejected with 401 by requireAuth).
    if (!req.session?.userId) return next();

    const origin = req.headers.origin;
    if (origin && allowedOrigins.length > 0) {
      const normalized = origin.replace(/\/+$/, "");
      const reqHost = req.get("host");
      const isSameOrigin =
        reqHost &&
        (normalized === `https://${reqHost}` ||
          (process.env.NODE_ENV !== "production" &&
            normalized === `http://${reqHost}`));
      if (!isSameOrigin && !allowedOrigins.includes(normalized)) {
        return res.status(403).json({ error: "CSRF origin check failed." });
      }
    }

    const headerToken = req.headers["x-csrf-token"];
    const expectedToken = req.session.csrfToken;

    if (!timingSafeTokenEqual(headerToken, expectedToken)) {
      return res.status(403).json({ error: "Invalid or missing CSRF token." });
    }

    return next();
  };
}
