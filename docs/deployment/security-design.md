# HarvestMind — Revised Authentication & Security Design

**Date:** 2026-12-27  
**Mode:** Design only — **no application code or database schema modified yet**  
**Aligned Strategy:** Phase 2B approves retiring all legacy user accounts and requiring fresh registration for everyone (forced reset/re-registration — never trusting legacy plaintext values in `users.profile_image_url`).

---

## 1. Runtime Verification (VERIFIED)

- **Node.js version installed locally:** `v22.17.0`
- **`AbortSignal.timeout`:** `function` (**VERIFIED** available natively — stable in Node 18+)
- **`crypto.scrypt`:** `function` (**VERIFIED** available natively — no extra native C++ addon like `bcrypt` needed)
- **Existing packages in `package.json`:** `express-session@^1.18.1`, `memorystore@^1.6.7`, `drizzle-orm@^0.45.1`, `mysql2@^3.19.0`, `@types/express-session@^1.18.0`, `@types/node@20.16.11`
- **Packages NOT yet installed (needed on approval):** `cors`, `@types/cors`, `express-mysql-session`, `express-rate-limit` (CSRF can use a lightweight synchronizer token stored in the server session with `crypto.randomBytes` + `crypto.timingSafeEqual`).

---

## 2. Session Table Schema Audit (`sessions` vs `express-mysql-session`)

### Existing Drizzle `sessions` Table (`shared/schema.ts:17–24`) — **INCOMPATIBLE** with `express-mysql-session`!

| Column | Existing Drizzle `sessions` | `express-mysql-session` Default DDL | Compatible? |
| --- | --- | --- | :---: |
| Primary key | `sid VARCHAR(255) NOT NULL` | `session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL` | Name & length mismatch |
| Expiry | `expire TIMESTAMP NOT NULL` | `expires INT(11) UNSIGNED NOT NULL` *(Unix epoch **seconds**)* | **NO — type mismatch** |
| Payload | `sess JSON NOT NULL` | `data MEDIUMTEXT COLLATE utf8mb4_bin` *(JSON string)* | **NO — type mismatch** |

**Conclusion:** Mapping `columnNames` alone does **not** fix the `TIMESTAMP` vs `INT UNSIGNED` incompatibility.

### Proposed Non-Conflicting Session Table (`express_sessions`)
- **Retire** the unused legacy `sessions` table (do not drop it before backup; keep outside active auth).
- **Create** a dedicated `express_sessions` table with `createDatabaseTable: false` in `express-mysql-session` so Drizzle migrations own DDL exclusively (no runtime race or drift with `drizzle-kit`):

```sql
CREATE TABLE `express_sessions` (
  `session_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
  `expires` int unsigned NOT NULL,
  `data` mediumtext COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
```

- Declare the identical `expressSessions` table in `shared/schema.ts` so `drizzle-kit` recognizes and manages it cleanly (never tries to drop it).
- Pass the existing `mysql2/promise` `poolConnection` (with TLS) into `express-mysql-session` with:
  - `schema: { tableName: "express_sessions", columnNames: { session_id: "session_id", expires: "expires", data: "data" } }`
  - `createDatabaseTable: false`
  - `clearExpired: true`, `checkExpirationInterval: 900000` (15 min), `expiration: 604800000` (7 days)
- **TiDB compatibility note:** `MEDIUMTEXT` rows are limited to **6 MiB** (`txn-entry-size-limit`); session payloads store only `{ userId, role, csrfToken, issuedAt }` (~200–400 bytes), far below 6 MiB. Status: **NEEDS TESTING** against TiDB Cloud Starter.

---

## 3. Cross-Site Cookie & CORS Analysis (`*.pages.dev` → `*.onrender.com`)

**Important Constraint:** No custom domain is assumed. Both `pages.dev` and `onrender.com` are on the **Public Suffix List**, so browsers treat `your-app.pages.dev` and `your-api.onrender.com` as **completely separate third-party sites**.

### Cookie Configuration (Behind Render TLS Proxy)
```ts
app.set("trust proxy", 1); // Mandatory on Render so req.secure reflects HTTPS

session({
  name: "hm.sid",
  store: mysqlSessionStore,
  secret: process.env.SESSION_SECRET, // Required; fail fast in production if missing
  resave: false,
  saveUninitialized: false,
  rolling: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    path: "/",
  },
});
```

### Credentialed CORS Configuration
```ts
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true); // server-to-server / curl / health checks
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error("CORS origin denied"));
  },
  credentials: true, // NEVER combine with Access-Control-Allow-Origin: *
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "X-CSRF-Token"],
}));
```
All frontend `fetch()` calls must send `credentials: "include"` and include `X-CSRF-Token` on state-changing requests.

### Browser Compatibility Matrix (No Custom Domain)

| Browser | `SameSite=None; Secure` Across `*.pages.dev` → `*.onrender.com` | Practical Risk |
| --- | :---: | --- |
| **Chrome / Edge (default settings)** | **Works** *(NEEDS TESTING in live deploy)* | Blocked if user enables *"Block third-party cookies"*. |
| **Firefox (Standard ETP)** | **Usually works** *(NEEDS TESTING)* | Blocked under **Strict ETP** or private browsing tracking protection. |
| **Safari (macOS & iOS — ITP)** | **BLOCKED BY DEFAULT** | Intelligent Tracking Protection blocks third-party cookies across `pages.dev` and `onrender.com`. |
| **Brave / Privacy Browsers** | **Blocked by default** | Shields block cross-site cookies unless lowered by user. |

### Contingency Options (Without Paid Custom Domains)
1. **Recommended test first:** Verify `SameSite=None; Secure` + credentialed CORS in Chrome/Firefox/Edge during staging.
2. **If Safari/iOS users must work without a custom domain:** Either:
   - Serve the built React app (`dist/client/`) **same-origin** from the Render backend (`SameSite=Lax`, zero third-party cookie blocking — tradeoff: uses Render's 5 GB/mo bandwidth), **OR**
   - Use short-lived **server-backed opaque session tokens** in `Authorization: Bearer <opaque-token>` (still validated against `express_sessions` / DB, never raw client `x-user-id` and avoiding cross-site cookie blocking — tradeoff: XSS exposure risk mitigated by strict CSP & zero inline scripts).
3. *No custom domain purchase is assumed or required.*

---

## 4. Password Hashing (`crypto.scrypt` — Versioned Format)

Use Node's built-in `crypto.scrypt` (zero native dependencies, works identically on Windows & Linux):

- **Stored format:** `scrypt$v1$N=16384$r=8$p=1$<salt_b64url>$<hash_b64url>`
- **Salt:** 16 random bytes (`crypto.randomBytes(16)`) per password.
- **Derived key length:** 64 bytes (`keylen = 64`).
- **Memory cost check (Render 512 MB RAM):** `N=16384, r=8, p=1` uses **`128 × N × r ≈ 16 MB` RAM per concurrent hash** (`maxmem: 32 * 1024 * 1024`). Safe even under 512 MB RAM when paired with login rate limiting.
- **Verification:** Parse parameters from stored string → recompute `scrypt` → compare derived buffer using `crypto.timingSafeEqual` (checking equal byte length first). Never return `password_hash` or `profile_image_url` in any API response!

---

## 5. Authentication & Authorization Flows

### 5.1 Registration Flow (`POST /api/auth/register`)
1. Validate email (normalized lowercase/trimmed), password strength (min 10 chars, max 128 chars), name, phone (optional).
2. Rate limit registration (e.g., 10 attempts / 15 min / IP).
3. **Force role server-side to `"farmer"`** — ignore any client-supplied `role` field! (`guider` and `admin` roles can only be granted server-side by an existing admin or bootstrap script.)
4. Check if email already exists in `users` (new table): return generic `409` or safe message without exposing internal fields.
5. Hash password with versioned `crypto.scrypt`.
6. Insert new row with a **brand-new UUIDv4 `id`** (never reusing legacy `users` IDs).
7. Regenerate session (`req.session.regenerate(...)`), set `{ userId, role: "farmer", csrfToken: random32Bytes }`, save session, return safe user DTO (`id, email, firstName, lastName, role, language, testPassed` — NO hash, NO legacy fields).

### 5.2 Login Flow (`POST /api/auth/login`)
1. Rate limit strictly (e.g., **5 failed attempts / 15 min per IP + normalized email** using `express-rate-limit` + account lock/backoff counter).
2. Normalize email; look up user in `users`.
3. **Never check hardcoded admin creds and never check `profile_image_url` plaintext.**
4. If user exists with `status === 'active'` and non-null `password_hash`, verify via `crypto.timingSafeEqual`. Always run a dummy `scrypt` check when user is missing to reduce timing side-channels.
5. On invalid credentials: return generic `401 Invalid email or password`.
6. On success:
   - Call **`req.session.regenerate(...)`** (prevents session fixation).
   - Set `req.session.userId = user.id`, `req.session.role = user.role`, `req.session.csrfToken = crypto.randomBytes(32).toString("hex")`.
   - Call `req.session.save(...)` before sending response.
   - Return safe user DTO + `csrfToken`.

### 5.3 Logout Flow (`POST /api/auth/logout`)
1. Verify CSRF token + active session.
2. Call **`req.session.destroy(...)`** (deletes row from `express_sessions` in TiDB/MySQL).
3. Call **`res.clearCookie("hm.sid", { httpOnly: true, secure: isProd, sameSite: isProd ? "none" : "lax", path: "/" })`**.
4. Return `200 { success: true }`.

### 5.4 Password Reset Flow (`POST /api/auth/forgot-password` & `POST /api/auth/reset-password`)
**Aligned with Phase 2B:** All legacy accounts are retired and **everyone re-registers fresh**. Legacy plaintext passwords in `legacy_users.profile_image_url` are **never trusted, never imported into `users`, and never accepted for login**.
For ongoing fresh accounts (post-launch):
1. `POST /api/auth/forgot-password`: Rate limited (3 req / 15 min / IP + email). Always return generic `200` message (prevent account enumeration).
2. Generate 32-byte random reset token → store **SHA-256 hash** of token in `password_reset_tokens` table with `expires_at` (30 min) and `used_at` (nullable).
3. Delivery note (₹0 constraint): Requires a free email provider (e.g., manual/verified email service or admin-issued one-time reset code until an email provider is chosen — **do not silently add a paid email API**).
4. `POST /api/auth/reset-password`: Validate SHA-256 token hash, check expiry & unused, hash new password with `scrypt`, mark `used_at = NOW()`, **invalidate all active sessions for that user**.

### 5.5 Current User & Session Bootstrap (`GET /api/auth/me` / `GET /api/auth/user`)
- Read `userId` strictly from `req.session.userId` (never from `x-user-id`, query params, or unverified `Bearer` prefix).
- Return safe user DTO + current `csrfToken` (or dedicated `GET /api/auth/csrf`).

### 5.6 Role-Based Authorization (RBAC) — Server-Side Only
- `requireAuth`: requires valid `req.session.userId` matching an `active` row in `users`. **Zero `x-local-dev-user` bypass anywhere in production.**
- `requireRole(...roles)`: checks `req.session.role` **re-verified against DB `users.role`** on sensitive admin/guider routes (prevents stale role privilege after demotion!).
  - `admin`: `/api/admin/*`, claim review/approval endpoints, guider role grants.
  - `guider`: `/api/problems/:id/solutions` (verify `test_passed === true`), `/api/guider/stats`.
  - `farmer`: own `crops`, `predictions`, `chats`, `problems`, `pmfby_applications`, own marketplace posts.
- **Object-level ownership check (fixes existing bug in `server/routes.ts:1718–1744`):** Every `PUT`/`DELETE` on `marketplace/:type/:id`, `crops/:id`, `problems/:id`, etc. must check `record.userId === req.session.userId || req.session.role === "admin"`.

### 5.7 CSRF Protection
- **Mechanism:** Server-stored **Synchronizer Token Pattern** (no deprecated `csurf` package needed):
  - Generate `csrfToken = crypto.randomBytes(32).toString("hex")` in `req.session.csrfToken` on login/session creation (`GET /api/auth/csrf`).
  - Frontend reads `csrfToken` from JSON response (in memory) and sends it in header `X-CSRF-Token` on **every** `POST`, `PUT`, `PATCH`, `DELETE` request when cookie-authenticated.
  - Server compares `req.headers["x-csrf-token"]` against `req.session.csrfToken` with `crypto.timingSafeEqual`. Missing/mismatch → `403 Forbidden`.
  - Also verify `Origin` header matches `allowedOrigins` when present (defense in depth).
  - Exempt only unauthenticated endpoints that don't rely on existing cookies (`/api/auth/login`, `/api/auth/register`, `/api/messages`, `/health`).

### 5.8 Production Auth Bypass Removal Checklist
- Remove `if (process.env.NODE_ENV !== "production" || req.headers['x-local-dev-user'])` (`server/replitAuth.ts:32`).
- Remove hardcoded `admin` login check (`server/routes.ts:108`).
- Remove `x-user-id` header trust across all routes.
- Remove unverified `Authorization: Bearer ` prefix pass-through (`server/replitAuth.ts:27–29`).
- Remove `"local-user-id"` seeding/fallback in production (`server/routes.ts:42–54,205,216`).
- Remove `GET/POST /api/settings/keys` and `api-keys.json` fallback reads; read **Gemini**, **Twilio**, **OpenWeather**, and **Data.gov.in** credentials **strictly** from server-side `process.env.*`.
- Fix `server/index.ts:52` (`throw err;` crash bug).
- Guard `crypto.scrypt` / `POST /api/marketplace/contact-reminder` / Gemini proxy routes with `requireAuth` + rate limits.

---

## 6. Database Migration & Rollback Strategy Summary

- **Pre-condition:** Zero changes to `users` or any table until the **original Railway MySQL database has been backed up and SHA256-verified** (see [migration-rollback-plan.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/migration-rollback-plan.md)).
- Full fresh-account migration sequence is detailed in [fresh-user-migration-plan.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/fresh-user-migration-plan.md).
- Rollback keeps original Railway DB & offline SQL dump untouched and restores `legacy_*` archive tables untouched (zero destructive drops during cutover).

---

## 7. Status

| Security Control | Status |
| --- | :---: |
| Node.js `v22.17.0` `AbortSignal.timeout` & `crypto.scrypt` | **VERIFIED** |
| Existing `sessions` vs `express-mysql-session` mismatch | **VERIFIED (INCOMPATIBLE)** |
| Dedicated `express_sessions` schema compatibility with TiDB | **NEEDS TESTING** |
| `SameSite=None; Secure` cross-site cookies (`pages.dev` → `onrender.com`) | **NEEDS TESTING** (blocked in Safari ITP by default) |
| Implementation of all auth/CSRF/rate-limit/RBAC fixes | **NOT STARTED** (awaiting approval) |
