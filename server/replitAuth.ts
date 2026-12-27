import type { Request, Response, NextFunction, Express } from "express";
import session from "express-session";
import { storage } from "./storage";
import { poolConnection } from "./db";
import { MySQLSessionStore } from "./security/sessionStore";
import { createCsrfMiddleware } from "./security/csrf";
import type { SafeUser } from "@shared/schema";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    role?: string;
    csrfToken?: string;
    issuedAt?: number;
    guiderExamAnswers?: { id: number; answerIndex: number }[];
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: SafeUser;
}

let activeSessionStore: session.Store | null = null;

export async function revokeAllUserSessions(userId: string): Promise<void> {
  if (
    activeSessionStore &&
    typeof (activeSessionStore as { destroyAllForUser?: (id: string) => Promise<void> })
      .destroyAllForUser === "function"
  ) {
    await (activeSessionStore as { destroyAllForUser: (id: string) => Promise<void> })
      .destroyAllForUser(userId);
  }
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET (>= 32 chars) is required in production.");
  }
  // Require strong SESSION_SECRET in all environments (never use a hardcoded fallback)
  throw new Error("SESSION_SECRET (>= 32 chars) must be set in environment.");
}

export function setupAuth(
  app: Express,
  options?: {
    store?: session.Store;
    secret?: string;
    allowedOrigins?: string[];
  },
) {
  const isProd = process.env.NODE_ENV === "production";
  const secret = options?.secret ?? getSessionSecret();
  const store =
    options?.store ??
    new MySQLSessionStore({
      pool: poolConnection,
      tableName: "express_sessions",
      ttlMs: 7 * 24 * 60 * 60 * 1000,
    });
  activeSessionStore = store;

  // Mandatory behind Render's TLS reverse proxy so secure cookies work
  app.set("trust proxy", 1);

  app.use(
    session({
      name: "hm.sid",
      store,
      secret,
      resave: false,
      saveUninitialized: false,
      rolling: false,
      proxy: true,
      cookie: {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: "/",
      },
    }),
  );

  app.use(
    createCsrfMiddleware({
      allowedOrigins: options?.allowedOrigins ?? [],
    }),
  );
}

/**
 * Strictly requires a verified server-side session matching an active DB user.
 * NEVER trusts raw `x-user-id`, unverified Bearer tokens, or `x-local-dev-user`.
 */
export async function isAuthenticated(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const sessionUserId = req.session?.userId;
    if (!sessionUserId) {
      return res.status(401).json({ error: "Not authenticated." });
    }

    const user = await storage.getUser(sessionUserId);
    if (!user || user.status !== "active") {
      const isProd = process.env.NODE_ENV === "production";
      await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
      res.clearCookie("hm.sid", {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        path: "/",
      });
      return res.status(401).json({ error: "Session expired or account disabled." });
    }

    // Re-sync role from database on every authenticated request
    req.session.role = user.role;
    req.authUser = storage.toSafeUser(user);
    return next();
  } catch (err) {
    console.error("[auth] session verification error:", (err as Error)?.message);
    return res.status(500).json({ error: "Authentication check failed." });
  }
}

export function getAuthenticatedUserId(req: AuthenticatedRequest): string {
  const id = req.authUser?.id ?? req.session?.userId;
  if (!id) {
    throw new Error("getAuthenticatedUserId called on unauthenticated request.");
  }
  return id;
}

/**
 * Server-side RBAC middleware using DB-reverified user role.
 */
export function requireRole(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const role = req.authUser?.role;
    if (!role) {
      return res.status(401).json({ error: "Not authenticated." });
    }
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({ error: "Forbidden: insufficient privileges." });
    }
    return next();
  };
}

/**
 * Enforces object ownership (or admin override) for mutable user-owned records.
 */
export function isOwnerOrAdmin(
  req: AuthenticatedRequest,
  ownerUserId: string | null | undefined,
): boolean {
  const user = req.authUser;
  if (!user) return false;
  if (user.role === "admin") return true;
  if (!ownerUserId) return false; // Unassigned historical records are admin-only
  return ownerUserId === user.id;
}
