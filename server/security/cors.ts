import type { Request, Response, NextFunction } from "express";

export function parseAllowedOrigins(raw = process.env.FRONTEND_ORIGIN): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o.length > 0 && o !== "*");
}

/**
 * Explicit allowlist CORS middleware:
 * - Never combines wildcard "*" with Access-Control-Allow-Credentials: true.
 * - Rejects disallowed browser origins cleanly on preflight & API requests.
 */
export function createCorsMiddleware(allowedOrigins: string[]) {
  const allowSet = new Set(allowedOrigins);

  return (req: Request, res: Response, next: NextFunction) => {
    const originHeader = req.headers.origin;
    if (!originHeader) {
      return next(); // Same-origin non-CORS or server-to-server requests
    }

    const normalized = originHeader.replace(/\/+$/, "");
    res.setHeader("Vary", "Origin");

    // Always allow exact same-origin host
    const reqHost = req.get("host");
    const isSameOrigin =
      reqHost &&
      (normalized === `https://${reqHost}` ||
        (process.env.NODE_ENV !== "production" &&
          normalized === `http://${reqHost}`));

    if (isSameOrigin || allowSet.has(normalized)) {
      res.setHeader("Access-Control-Allow-Origin", normalized);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, X-CSRF-Token",
      );
      res.setHeader("Access-Control-Max-Age", "600");

      if (req.method === "OPTIONS") {
        return res.status(204).end();
      }
      return next();
    }

    if (req.method === "OPTIONS") {
      return res.status(403).json({ error: "CORS origin denied." });
    }
    return res.status(403).json({ error: "CORS origin denied." });
  };
}
