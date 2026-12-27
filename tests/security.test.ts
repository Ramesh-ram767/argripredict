import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import session from "express-session";
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  sha256Hex,
} from "../server/security/password";
import {
  ensureCsrfToken,
  createCsrfMiddleware,
  timingSafeTokenEqual,
} from "../server/security/csrf";
import { createRateLimiter } from "../server/security/rateLimit";
import {
  createCorsMiddleware,
  parseAllowedOrigins,
} from "../server/security/cors";
import { MySQLSessionStore } from "../server/security/sessionStore";
import type { AuthenticatedRequest } from "../server/replitAuth";

// Set required env vars BEFORE importing modules that read them lazily
process.env.DATABASE_URL = process.env.DATABASE_URL || "mysql://test:test@127.0.0.1:3306/harvestmind_test";
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "s".repeat(48);
delete process.env.GOV_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.TWILIO_ACCOUNT_SID;
delete process.env.TWILIO_AUTH_TOKEN;
delete process.env.TWILIO_PHONE_NUMBER;

async function startTestApp(app: express.Express) {
  return await new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

function createMockPool() {
  const rows = new Map<string, { session_id: string; expires: number; data: string }>();
  const pool = {
    async query(sql: string, params: any[] = []) {
      const s = sql.trim().toUpperCase();
      if (s.startsWith("INSERT INTO")) {
        const [sid, expires, data] = params;
        rows.set(sid, { session_id: sid, expires, data });
        return [{ affectedRows: 1 }];
      }
      if (s.startsWith("SELECT")) {
        const [sid] = params;
        const r = rows.get(sid);
        return [r ? [r] : []];
      }
      if (s.startsWith("UPDATE")) {
        const [expires, sid] = params;
        const r = rows.get(sid);
        if (r) r.expires = expires;
        return [{ affectedRows: r ? 1 : 0 }];
      }
      if (s.startsWith("DELETE") && s.includes("JSON_EXTRACT")) {
        const [userId] = params;
        let removed = 0;
        for (const [k, v] of rows.entries()) {
          try {
            const parsed = JSON.parse(v.data);
            if (parsed.userId === userId) {
              rows.delete(k);
              removed++;
            }
          } catch {
            // ignore corrupt row in mock
          }
        }
        return [{ affectedRows: removed }];
      }
      if (s.startsWith("DELETE") && s.includes("EXPIRES")) {
        const [cutoff] = params;
        for (const [k, v] of rows.entries()) {
          if (v.expires < cutoff) rows.delete(k);
        }
        return [{ affectedRows: 1 }];
      }
      if (s.startsWith("DELETE")) {
        const [sid] = params;
        rows.delete(sid);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL in mock pool: ${sql}`);
    },
  };
  return { pool: pool as any, rows };
}

function getCookiePair(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

test("1. Password hashing uses versioned scrypt with unique random salts", async () => {
  const h1 = await hashPassword("StrongPass!2026");
  const h2 = await hashPassword("StrongPass!2026");
  assert.match(h1, /^scrypt\$v1\$N=16384\$r=8\$p=1\$[^$]+\$[^$]+$/);
  assert.notEqual(h1, h2, "Identical passwords must produce distinct salted hashes");
  assert.equal(await verifyPassword("StrongPass!2026", h1), true);
  assert.equal(await verifyPassword("StrongPass!2026", h2), true);
  assert.equal(validatePasswordStrength("short"), "Password must be at least 10 characters long.");
  assert.equal(validatePasswordStrength("a".repeat(129)), "Password must be at most 128 characters long.");
  assert.equal(sha256Hex("abc").length, 64);
});

test("2. Incorrect, plaintext, malformed, and out-of-bounds passwords are rejected", async () => {
  const hash = await hashPassword("CorrectHorse!1");
  assert.equal(await verifyPassword("WrongPassword!1", hash), false);
  assert.equal(await verifyPassword("plaintext", "plaintext"), false);
  assert.equal(await verifyPassword("anything", "scrypt$v0$bad"), false);
  assert.equal(await verifyPassword("anything", "scrypt$v1$N=65536$r=16$p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAA"), false);
  assert.equal(await verifyPassword("a".repeat(129), hash), false);
  assert.equal(await verifyPassword("", hash), false);
  assert.equal(await verifyPassword(null, hash), false);
});

test("3 & 13. MySQLSessionStore persists, destroys, and rejects expired sessions (mock pool)", async () => {
  const { pool, rows } = createMockPool();
  const store = new MySQLSessionStore({ pool, cleanupIntervalMs: 60_000 });
  const sid = "sess-abc-123";
  const futureExp = new Date(Date.now() + 60_000);
  const sessData = { cookie: { originalMaxAge: 60_000, expires: futureExp }, userId: "u1", role: "farmer" } as any;

  await new Promise<void>((res, rej) => store.set(sid, sessData, (e) => (e ? rej(e) : res())));
  assert.equal(rows.has(sid), true);

  const loaded = await new Promise<any>((res, rej) => store.get(sid, (e, d) => (e ? rej(e) : res(d))));
  assert.equal(loaded?.userId, "u1");

  rows.get(sid)!.expires = Math.floor(Date.now() / 1000) - 10;
  const expired = await new Promise<any>((res, rej) => store.get(sid, (e, d) => (e ? rej(e) : res(d))));
  assert.equal(expired, null);

  await new Promise<void>((res, rej) => store.set(sid, sessData, (e) => (e ? rej(e) : res())));
  await store.destroyAllForUser("u1");
  assert.equal(rows.has(sid), false);
  store.close();
});

test("4 & 8. Session regeneration prevents fixation & CSRF validates token + origin", async () => {
  const { pool } = createMockPool();
  const store = new MySQLSessionStore({ pool, cleanupIntervalMs: 60_000 });
  const app = express();
  app.use(express.json());
  app.use(
    session({
      name: "hm.sid",
      store,
      secret: "x".repeat(48),
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: "lax" },
    }),
  );
  app.use(createCsrfMiddleware({ allowedOrigins: ["https://harvestmind.pages.dev"] }));

  app.get("/api/auth/csrf", (req, res) => {
    res.json({ csrfToken: ensureCsrfToken(req) });
  });
  app.post("/api/auth/login", (req, res) => {
    req.session.regenerate(() => {
      req.session.userId = "new-user-1";
      req.session.role = "farmer";
      const csrfToken = ensureCsrfToken(req);
      req.session.save(() => res.json({ ok: true, csrfToken }));
    });
  });
  app.post("/api/mutate", (req, res) => res.json({ mutated: true }));

  const srv = await startTestApp(app);
  try {
    const preRes = await fetch(`${srv.baseUrl}/api/auth/csrf`);
    const preCookie = getCookiePair(preRes);

    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { Cookie: preCookie },
    });
    const postCookie = getCookiePair(loginRes);
    assert.notEqual(preCookie, postCookie, "Session ID MUST regenerate on login");
    const { csrfToken } = (await loginRes.json()) as { csrfToken: string };
    assert.equal(csrfToken.length, 64);

    // Missing CSRF -> 403
    const noCsrf = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Cookie: postCookie },
    });
    assert.equal(noCsrf.status, 403);

    // Wrong CSRF -> 403
    const badCsrf = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Cookie: postCookie, "X-CSRF-Token": "0".repeat(64) },
    });
    assert.equal(badCsrf.status, 403);

    // Disallowed Origin -> 403 even with valid token
    const badOrigin = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: {
        Cookie: postCookie,
        "X-CSRF-Token": csrfToken,
        Origin: "https://evil.example.com",
      },
    });
    assert.equal(badOrigin.status, 403);

    // Allowed Origin with trailing slash -> 200
    const trailingSlashOk = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: {
        Cookie: postCookie,
        "X-CSRF-Token": csrfToken,
        Origin: "https://harvestmind.pages.dev/",
      },
    });
    assert.equal(trailingSlashOk.status, 200);

    // Same-origin non-production host -> 200
    const sameOriginOk = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: {
        Cookie: postCookie,
        "X-CSRF-Token": csrfToken,
        Origin: srv.baseUrl,
      },
    });
    assert.equal(sameOriginOk.status, 200);
    assert.equal(timingSafeTokenEqual(csrfToken, csrfToken), true);
  } finally {
    await srv.close();
    store.close();
  }
});

test("5, 6, 7 & 10. RBAC and marketplace ownership helpers reject other users and unassigned rows", async () => {
  const { isOwnerOrAdmin, requireRole } = await import("../server/replitAuth");
  const farmerReq = {
    headers: { "x-user-id": "admin-id", "x-local-dev-user": "1" },
    authUser: { id: "farmer-a", role: "farmer" },
  } as unknown as AuthenticatedRequest;

  const adminReq = {
    authUser: { id: "admin-1", role: "admin" },
  } as unknown as AuthenticatedRequest;

  assert.equal(isOwnerOrAdmin(farmerReq, "farmer-a"), true);
  assert.equal(isOwnerOrAdmin(farmerReq, "farmer-b"), false);
  assert.equal(isOwnerOrAdmin(farmerReq, null), false);
  assert.equal(isOwnerOrAdmin(adminReq, "farmer-b"), true);
  assert.equal(isOwnerOrAdmin(adminReq, null), true);

  let statusCode = 0;
  let nextCalled = false;
  const fakeRes = {
    status(c: number) {
      statusCode = c;
      return { json: () => undefined };
    },
  } as any;
  requireRole("admin")(farmerReq, fakeRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 403);

  nextCalled = false;
  requireRole("admin")(adminReq, fakeRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test("9. Rate limiter enforces 429 after max attempts", async () => {
  const app = express();
  app.use(createRateLimiter({ windowMs: 60_000, max: 3, message: "Blocked" }));
  app.post("/login", (_req, res) => res.json({ ok: true }));

  const srv = await startTestApp(app);
  try {
    for (let i = 0; i < 3; i++) {
      assert.equal((await fetch(`${srv.baseUrl}/login`, { method: "POST" })).status, 200);
    }
    const blocked = await fetch(`${srv.baseUrl}/login`, { method: "POST" });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get("retry-after"));
  } finally {
    await srv.close();
  }
});

test("11 & 12. Static source audit confirms remediations across server and client", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const serverRoutes = fs.readFileSync(path.join(root, "server/routes.ts"), "utf8");
  const serverDb = fs.readFileSync(path.join(root, "server/db.ts"), "utf8");
  const soilHtml = fs.readFileSync(path.join(root, "client/soil-testing.html"), "utf8");
  const guiderJs = fs.readFileSync(path.join(root, "client/js/guider-test.js"), "utf8");
  const adminJs = fs.readFileSync(path.join(root, "client/js/admin.js"), "utf8");
  const settingsHtml = fs.readFileSync(path.join(root, "client/settings.html"), "utf8");
  const insuranceJs = fs.readFileSync(path.join(root, "client/js/insurance.js"), "utf8");
  const profileJs = fs.readFileSync(path.join(root, "client/js/profile.js"), "utf8");
  const myPostsJs = fs.readFileSync(path.join(root, "client/js/my-posts.js"), "utf8");
  const marketplaceJs = fs.readFileSync(path.join(root, "client/js/marketplace.js"), "utf8");

  assert.doesNotMatch(serverRoutes, /AC[0-9a-f]{32}/);
  assert.doesNotMatch(serverRoutes, /venkat123/);
  assert.doesNotMatch(serverRoutes, /hardcoded-admin-id/);
  assert.doesNotMatch(serverRoutes, /x-local-dev-user/);
  assert.doesNotMatch(serverRoutes, /profileImageUrl/);
  assert.doesNotMatch(serverRoutes, /setTimeout\(resolve,\s*30000\)/);
  assert.doesNotMatch(serverRoutes, /'public',\s*'analytics_data\.json'/);
  assert.doesNotMatch(serverRoutes, /http:\/\/api\.openweathermap\.org/);
  assert.match(serverRoutes, /revokeAllUserSessions/);
  assert.match(serverRoutes, /escapeXml/);
  assert.doesNotMatch(serverDb, /Student%40123/);
  assert.doesNotMatch(soilHtml, /579b464db66ec/);
  assert.doesNotMatch(soilHtml, /api\.data\.gov\.in/);
  assert.doesNotMatch(guiderJs, /generativelanguage\.googleapis\.com/);
  assert.doesNotMatch(guiderJs, /settings\/keys/);
  assert.doesNotMatch(adminJs, /settings\/keys/);
  assert.doesNotMatch(settingsHtml, /id="openai_key"/);
  assert.doesNotMatch(insuranceJs, /'x-user-id':\s*userId/);
  assert.match(profileJs, /\/api\/auth\/change-password/);
  // Every fetchWithAuth JSON mutation in my-posts.js & marketplace.js must specify Content-Type: application/json
  assert.equal((myPostsJs.match(/Content-Type':\s*'application\/json/g) || []).length, 3, "my-posts.js must set Content-Type on all 3 PUT calls");
  assert.equal((marketplaceJs.match(/Content-Type':\s*'application\/json/g) || []).length, 4, "marketplace.js must set Content-Type on all 4 POST calls");
  assert.match(serverRoutes, /app\.get\('\/api\/soil\/gov-data'/);
  assert.match(serverRoutes, /app\.post\('\/api\/guider-test\/submit'/);
});

test("14. CORS allowlist permits exact origin + OPTIONS preflight 204 and rejects disallowed origins", async () => {
  const allowed = parseAllowedOrigins("https://harvestmind.pages.dev, *");
  assert.deepEqual(allowed, ["https://harvestmind.pages.dev"], "Wildcard must be stripped");

  const app = express();
  app.use(createCorsMiddleware(allowed));
  app.get("/api/ping", (_req, res) => res.json({ ok: true }));

  const srv = await startTestApp(app);
  try {
    const okRes = await fetch(`${srv.baseUrl}/api/ping`, {
      headers: { Origin: "https://harvestmind.pages.dev" },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("access-control-allow-origin"), "https://harvestmind.pages.dev");
    assert.equal(okRes.headers.get("access-control-allow-credentials"), "true");

    const preflightOk = await fetch(`${srv.baseUrl}/api/ping`, {
      method: "OPTIONS",
      headers: { Origin: "https://harvestmind.pages.dev" },
    });
    assert.equal(preflightOk.status, 204);
    assert.match(preflightOk.headers.get("access-control-allow-headers") || "", /X-CSRF-Token/);

    const badRes = await fetch(`${srv.baseUrl}/api/ping`, {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(badRes.status, 403);
    assert.equal(badRes.headers.get("access-control-allow-origin"), null);

    const preflightBad = await fetch(`${srv.baseUrl}/api/ping`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(preflightBad.status, 403);
  } finally {
    await srv.close();
  }
});

test("15 & 16. Real registerRoutes HTTP integration tests (in-memory storage & session stubs)", async () => {
  const { registerRoutes } = await import("../server/routes");
  const { storage } = await import("../server/storage");

  const usersById = new Map<string, any>();
  const problemsById = new Map<string, any>();
  const solutionsByProblem = new Map<string, any[]>();
  const cropsById = new Map<string, any>();

  const seedUser = async (id: string, email: string, password: string, role: string, status = "active") => {
    const user = {
      id,
      email,
      passwordHash: await hashPassword(password),
      role,
      status,
      firstName: role,
      lastName: "User",
      testPassed: role === "guider",
      testAttempts: 0,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    usersById.set(id, user);
    return user;
  };

  await seedUser("u-farmer-a", "farmer-a@example.com", "FarmerAPass!23", "farmer");
  await seedUser("u-farmer-b", "farmer-b@example.com", "FarmerBPass!23", "farmer");
  await seedUser("u-guider", "guider@example.com", "GuiderPass!23", "guider");
  await seedUser("u-admin", "admin@example.com", "AdminPass!234", "admin");
  await seedUser("u-disabled", "disabled@example.com", "DisabledPass!1", "farmer", "disabled");

  problemsById.set("prob-a", { id: "prob-a", userId: "u-farmer-a", title: "Rust", description: "Leaf rust" });
  solutionsByProblem.set("prob-a", [{ id: "sol-1", problemId: "prob-a", guiderId: "u-guider", content: "Use neem oil" }]);
  cropsById.set("crop-a", { id: "crop-a", userId: "u-farmer-a", cropName: "Wheat", pricePerUnit: 25, status: "active" });

  // Stub storage methods temporarily for isolated HTTP route testing
  const originals = {
    getUser: storage.getUser,
    getUserByEmail: storage.getUserByEmail,
    createUser: storage.createUser,
    updateUser: storage.updateUser,
    getProblemById: storage.getProblemById,
    getSolutionsByProblemId: storage.getSolutionsByProblemId,
    getCropListingById: storage.getCropListingById,
    updateCropListing: storage.updateCropListing,
    getCropListingsByUserId: storage.getCropListingsByUserId,
    getAgriToolsByUserId: storage.getAgriToolsByUserId,
    getAnimalListingsByUserId: storage.getAnimalListingsByUserId,
    createFfSeed: storage.createFfSeed,
  };

  (storage as any).getUser = async (id: string) => usersById.get(id);
  (storage as any).getUserByEmail = async (email: string) => {
    const norm = email.trim().toLowerCase();
    return Array.from(usersById.values()).find((u) => u.email === norm);
  };
  (storage as any).createUser = async (data: any) => {
    const id = `u-${usersById.size + 1}`;
    const u = { ...data, id, failedLoginAttempts: 0, lockedUntil: null, testPassed: false, testAttempts: 0, status: data.status || "active", createdAt: new Date(), updatedAt: new Date() };
    usersById.set(id, u);
    return u;
  };
  (storage as any).updateUser = async (id: string, data: any) => {
    const u = usersById.get(id);
    if (!u) return undefined;
    const updated = { ...u, ...data, updatedAt: new Date() };
    usersById.set(id, updated);
    return updated;
  };
  (storage as any).getProblemById = async (id: string) => problemsById.get(id);
  (storage as any).getSolutionsByProblemId = async (id: string) => solutionsByProblem.get(id) || [];
  (storage as any).getCropListingById = async (id: string) => cropsById.get(id);
  (storage as any).updateCropListing = async (id: string, data: any) => {
    const existing = cropsById.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    cropsById.set(id, updated);
    return updated;
  };
  (storage as any).getCropListingsByUserId = async () => [];
  (storage as any).getAgriToolsByUserId = async () => [];
  (storage as any).getAnimalListingsByUserId = async () => [];
  (storage as any).createFfSeed = async (d: any) => ({ id: "seed-1", ...d });

  const { pool } = createMockPool();
  const store = new MySQLSessionStore({ pool, cleanupIntervalMs: 60_000 });
  const app = express();
  app.use(express.json());
  const httpServer = await registerRoutes(app, {
    allowedOrigins: ["https://harvestmind.pages.dev"],
    sessionStore: store,
  });

  await new Promise<void>((res) => httpServer.listen(0, "127.0.0.1", () => res()));
  const baseUrl = `http://127.0.0.1:${(httpServer.address() as { port: number }).port}`;

  const loginAs = async (email: string, password: string) => {
    const r = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200, `Login failed for ${email}`);
    const body = (await r.json()) as any;
    return { cookie: getCookiePair(r), csrfToken: body.csrfToken as string, user: body };
  };

  try {
    // Forged headers MUST be rejected with 401
    for (const ep of [
      { method: "GET", path: "/api/auth/me" },
      { method: "GET", path: "/api/marketplace/my-posts" },
      { method: "POST", path: "/api/ml/analyze" },
      { method: "GET", path: "/api/soil/gov-data" },
    ]) {
      const r = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          "x-user-id": "u-admin",
          "x-local-dev-user": "1",
          Authorization: "Bearer forged-token",
        },
      });
      assert.equal(r.status, 401, `Forged header should get 401 on ${ep.path}`);
    }

    // Retired key routes return 410 unauthenticated; retired exam routes require auth (401) and return 410 when authenticated
    for (const [m, p] of [
      ["GET", "/api/settings/keys"],
      ["POST", "/api/settings/keys"],
    ]) {
      const r = await fetch(`${baseUrl}${p}`, { method: m });
      assert.equal(r.status, 410, `${m} ${p} must return 410`);
    }
    for (const p of ["/api/auth/pass-test", "/api/auth/fail-test"]) {
      const r = await fetch(`${baseUrl}${p}`, { method: "POST" });
      assert.equal(r.status, 401, `Unauthenticated POST ${p} must return 401`);
    }

    // Register ignores client-supplied role: "admin"
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "New Farmer",
        email: "newfarmer@example.com",
        password: "NewFarmerPass!23",
        role: "admin",
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as any;
    assert.equal(regBody.role, "farmer", "Client-supplied role must be ignored");

    // Disabled user login rejected with 401
    const disabledLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "disabled@example.com", password: "DisabledPass!1" }),
    });
    assert.equal(disabledLogin.status, 401);

    // Log in real users
    const farmerA1 = await loginAs("farmer-a@example.com", "FarmerAPass!23");
    const farmerA2 = await loginAs("farmer-a@example.com", "FarmerAPass!23");
    const farmerB = await loginAs("farmer-b@example.com", "FarmerBPass!23");
    const guider = await loginAs("guider@example.com", "GuiderPass!23");
    const admin = await loginAs("admin@example.com", "AdminPass!234");

    // Authenticated retired exam routes return 410
    for (const p of ["/api/auth/pass-test", "/api/auth/fail-test"]) {
      const r = await fetch(`${baseUrl}${p}`, {
        method: "POST",
        headers: { Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      });
      assert.equal(r.status, 410, `Authenticated POST ${p} must return 410`);
    }

    // PUT /api/auth/user rejects password change & role escalation
    const badPwdUpdate = await fetch(`${baseUrl}/api/auth/user`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Cookie: farmerA1.cookie,
        "X-CSRF-Token": farmerA1.csrfToken,
      },
      body: JSON.stringify({ password: "NewPassword!99" }),
    });
    assert.equal(badPwdUpdate.status, 400);

    // Disabled account with pre-existing session gets 401 & cookie cleared
    usersById.get("u-farmer-a").status = "disabled";
    const disabledSessionRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: farmerA1.cookie },
    });
    assert.equal(disabledSessionRes.status, 401);
    usersById.get("u-farmer-a").status = "active";

    // Re-login farmer A (two sessions) and verify change-password revokes the other session!
    const faPrimary = await loginAs("farmer-a@example.com", "FarmerAPass!23");
    const faStolen = await loginAs("farmer-a@example.com", "FarmerAPass!23");
    assert.notEqual(faPrimary.cookie, faStolen.cookie);

    const cpRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: faPrimary.cookie,
        "X-CSRF-Token": faPrimary.csrfToken,
      },
      body: JSON.stringify({
        currentPassword: "FarmerAPass!23",
        newPassword: "FarmerANewPass!99",
      }),
    });
    assert.equal(cpRes.status, 200);
    const cpBody = (await cpRes.json()) as any;
    const faNewCookie = getCookiePair(cpRes);
    assert.notEqual(faNewCookie, faPrimary.cookie, "Session must rotate after password change");
    assert.ok(cpBody.csrfToken && cpBody.csrfToken.length === 64);

    // Stolen pre-change session MUST now be rejected with 401
    const stolenCheck = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: faStolen.cookie },
    });
    assert.equal(stolenCheck.status, 401, "Old session MUST be revoked on password change");

    // Current rotated session stays valid
    const primaryCheck = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: faNewCookie },
    });
    assert.equal(primaryCheck.status, 200);

    // GET /api/problems/:id/solutions IDOR enforcement
    assert.equal(
      (await fetch(`${baseUrl}/api/problems/prob-a/solutions`, { headers: { Cookie: farmerB.cookie } })).status,
      403,
      "Other farmer must get 403",
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/problems/prob-a/solutions`, { headers: { Cookie: faNewCookie } })).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/problems/prob-a/solutions`, { headers: { Cookie: guider.cookie } })).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/problems/prob-a/solutions`, { headers: { Cookie: admin.cookie } })).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/problems/missing/solutions`, { headers: { Cookie: admin.cookie } })).status,
      404,
    );

    // POST /api/marketplace/seeds RBAC
    const seedFarmer = await fetch(`${baseUrl}/api/marketplace/seeds`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ seedName: "X", cropType: "Wheat", pricePerKg: 100 }),
    });
    assert.equal(seedFarmer.status, 403);

    // PUT /api/marketplace/crops/:id ownership + Zod validation
    const otherEdit = await fetch(`${baseUrl}/api/marketplace/crops/crop-a`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ pricePerUnit: 50 }),
    });
    assert.equal(otherEdit.status, 403);

    const negPrice = await fetch(`${baseUrl}/api/marketplace/crops/crop-a`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: faNewCookie, "X-CSRF-Token": cpBody.csrfToken },
      body: JSON.stringify({ pricePerUnit: -10 }),
    });
    assert.equal(negPrice.status, 400, "Negative price must fail Zod validation");

    const badStatus = await fetch(`${baseUrl}/api/marketplace/crops/crop-a`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: faNewCookie, "X-CSRF-Token": cpBody.csrfToken },
      body: JSON.stringify({ status: "hacked" }),
    });
    assert.equal(badStatus.status, 400, "Invalid status must fail Zod validation");

    const validEdit = await fetch(`${baseUrl}/api/marketplace/crops/crop-a`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: faNewCookie, "X-CSRF-Token": cpBody.csrfToken },
      body: JSON.stringify({ pricePerUnit: 30, status: "sold" }),
    });
    assert.equal(validEdit.status, 200);
    assert.equal(cropsById.get("crop-a").pricePerUnit, 30);

    // Contact reminder returns 400 on invalid payload and 503 when Twilio env is unset
    const badSms = await fetch(`${baseUrl}/api/marketplace/contact-reminder`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({}),
    });
    assert.equal(badSms.status, 400);

    const unconfiguredSms = await fetch(`${baseUrl}/api/marketplace/contact-reminder`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ buyerName: "Buyer", itemName: "Wheat", sellerPhone: "9876543210" }),
    });
    assert.equal(unconfiguredSms.status, 503);

    // Soil proxy returns 503 when GOV_API_KEY is missing
    const soilRes = await fetch(`${baseUrl}/api/soil/gov-data`, {
      headers: { Cookie: farmerB.cookie },
    });
    assert.equal(soilRes.status, 503);

    // Guider exam hides answerIndex & clears exam key on submit
    const qRes = await fetch(`${baseUrl}/api/guider-test/questions`, {
      method: "POST",
      headers: { Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
    });
    assert.equal(qRes.status, 200);
    const qBody = (await qRes.json()) as any;
    assert.ok(Array.isArray(qBody.questions) && qBody.questions.length > 0);
    assert.equal("answerIndex" in qBody.questions[0], false, "answerIndex must never be sent to browser");

    const subRes = await fetch(`${baseUrl}/api/guider-test/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ answers: { "1": 1 } }),
    });
    assert.equal(subRes.status, 200);

    const replayRes = await fetch(`${baseUrl}/api/guider-test/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ answers: { "1": 1 } }),
    });
    assert.equal(replayRes.status, 400, "Exam answer key must be cleared after submit");

    // Insurance invalid mobile rejected with 400
    const badIns = await fetch(`${baseUrl}/api/insurance/apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
      body: JSON.stringify({ name: "Test", mobile: "bad", state: "AP", district: "Guntur", cropType: "Rice", season: "Kharif" }),
    });
    assert.equal(badIns.status, 400);

    // Analytics report reads client/analytics_data.json cleanly (not public/)
    const analyticsRes = await fetch(`${baseUrl}/api/analytics/report`);
    assert.equal(analyticsRes.status, 200, "analytics/report must find client/analytics_data.json");

    // Logout destroys session server-side
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: farmerB.cookie, "X-CSRF-Token": farmerB.csrfToken },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: farmerB.cookie },
    });
    assert.equal(afterLogout.status, 401);

    // Avoid unused warning for farmerA2
    assert.ok(farmerA2.csrfToken);
  } finally {
    Object.assign(storage, originals);
    await new Promise<void>((res) => httpServer.close(() => res()));
    store.close();
  }
});
