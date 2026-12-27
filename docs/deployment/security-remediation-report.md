# HarvestMind — Phase 2 Security Remediation Report

**Date:** 2026-12-27  
**Mode:** Read-only audit & remediation design (**no secrets printed; no application code modified yet**)

---

## 1. Secret & Credential Exposure Inventory

### Git History Scan Results
- `.env`, `api-keys.json`, and `gee-key.json`: **NOT found in Git history** (`git log --all -- .env api-keys.json gee-key.json` returned empty).
- **Hardcoded secrets WERE committed to Git history:**
  - Commit `9e2105a` introduced hardcoded **Twilio Account SID & Auth Token** in `server/routes.ts`.
  - Commit `997d0cc` introduced hardcoded **admin email & password** in `server/routes.ts`.
  - If this repository has ever been pushed to a public remote (or shared), **assume every credential below is permanently compromised** even after removing it from `HEAD`.

### Complete Findings

| ID | Asset / Credential | Location | Exposure Type | Severity |
| --- | --- | --- | --- | :---: |
| SEC-1 | **Google Earth Engine (GEE) service-account key** | External / env `GEE_CREDENTIALS_JSON` | Previously exposed (per user report) | **CRITICAL** |
| SEC-2 | **Twilio Account SID & Auth Token** | `server/routes.ts:1751–1752` | Hardcoded in source & committed (`9e2105a`) | **CRITICAL** |
| SEC-3 | **Production auth bypass (`x-local-dev-user`)** | `server/replitAuth.ts:32` | Any request with `x-local-dev-user` bypasses `isAuthenticated` even when `NODE_ENV=production` | **CRITICAL** |
| SEC-4 | **Hardcoded admin email & password** | `server/routes.ts:108` | Hardcoded in source & committed (`997d0cc`) | **CRITICAL** |
| SEC-5 | **Plaintext user passwords in `users.profileImageUrl`** | `server/routes.ts:95,121` | No hashing; stored in wrong column; fetched in bulk via `getAllUsers()` | **CRITICAL** |
| SEC-6 | **Unauthenticated key-read/write endpoints + browser Gemini call** | `server/routes.ts:58–74`, `client/js/admin.js:12,25`, `client/js/guider-test.js:86,115` | `GET /api/settings/keys` serves `api-keys.json` (contains keys for `gemini`, `weather`, `govApi`, `nasaApi`) to any anonymous caller; browser calls Gemini directly | **HIGH** |
| SEC-7 | **Local `api-keys.json` file** | Repo root (gitignored) | Confirmed populated with 4 keys (`gemini`: len 39, `weather`: len 32, `govApi`: len 56, `nasaApi`: len 40 — values NOT printed). Also read as fallback in `server/routes.ts:912,1834` | **HIGH** |
| SEC-8 | **Hardcoded local DB fallback URI** | `server/db.ts:9`, `drizzle.config.ts:11` | Contains default local MySQL password fallback | **HIGH** |
| SEC-9 | **Unverified identity headers** | `server/replitAuth.ts:22–29` | Trusts raw `x-user-id` header and checks only `"Bearer "` prefix with no JWT signature verification | **HIGH** |
| SEC-10 | **`.gitignore` gap** | `.gitignore` | `.venv/` is not ignored (only `venv/` and `env/`). `ml-service/.venv` is 1,154.4 MB | **MEDIUM** |
| SEC-11 | **Hardcoded GCP project fallback** | `ml-service/agri_ndvi_backend.py:47` | Falls back to `'agri-ndvi-project-492408'` | **LOW** |

---

## 2. Credential Rotation Checklist (Perform Manually Before Deployment)

- [ ] **Google Cloud / GEE:** Disable and delete the compromised service-account key in GCP IAM → create a **new** key with minimal Earth Engine permissions → store JSON solely in Render env var `GEE_CREDENTIALS_JSON` → delete local key copy if unused.
- [ ] **Twilio:** Rotate Auth Token (or create a new API Key/Secret) in Twilio Console → verify no unauthorized SMS/Voice usage → set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` as Render backend env vars only.
- [ ] **Gemini API:** Revoke/delete the existing key in Google AI Studio / GCP → generate a new key (restrict to Gemini API) → store solely in Render `GEMINI_API_KEY`.
- [ ] **OpenWeather API:** Regenerate key in OpenWeather dashboard → store solely in Render `WEATHER_API_KEY`.
- [ ] **Data.gov.in (`GOV_API_KEY`):** Regenerate if possible → store solely in Render `GOV_API_KEY`.
- [ ] **NASA API (`nasaApi`):** Regenerate if used → store solely in Render `NASA_API_KEY` (or remove if unused).
- [ ] **Admin Account Password:** Replace hardcoded admin login with a strong unique password hashed in DB.
- [ ] **Database Credentials:** TiDB Cloud Starter will issue a fresh unique password (never reuse local MySQL password!). Change local MySQL password if ever exposed.
- [ ] **Session Secret:** Generate a fresh 64-byte hex random string for `SESSION_SECRET` (store solely in Render env vars).
- [ ] **Git History (Optional if public):** Because `9e2105a` and `997d0cc` contain rotated secrets, after rotation consider rewriting history (`git filter-repo`) only if coordinated carefully — **rotation alone is mandatory first**.

---

## 3. Proposed Authentication & Persistent Session Design (NOT Applied Yet)

### Current State
- `express-session` and `memorystore` are in `package.json`, and `sessions` table exists in `shared/schema.ts`, **but neither is mounted** in `server/index.ts` or `server/replitAuth.ts`.
- Auth currently relies on client `localStorage` (`agri_current_user` → `x-user-id` header) and an unverified `Bearer` prefix.

### Recommended Production Design (Zero Extra Cost, Uses Existing TiDB/MySQL)
1. **Persistent Session Store (`sessions` table):**
   - Mount `express-session` using `express-mysql-session` (reusing the existing `mysql2` `poolConnection` from `server/db.ts` and the `sessions` table) — **zero in-memory session loss on Render sleep/restart**, **zero Redis cost**.
   - Cookie settings:
     - `name: "hm.sid"`
     - `httpOnly: true` (prevents XSS reading session cookie)
     - `secure: true` (in production HTTPS; `app.set("trust proxy", 1)` required behind Render's proxy!)
     - `sameSite: "none"` (required if frontend is on `*.pages.dev` and backend is on `*.onrender.com`) — *or `"lax"` if both share a custom root domain*.
     - `maxAge`: e.g. 7 days.
   - `SESSION_SECRET` required from environment (fail fast if missing in `production`).
2. **Password Hashing & Safe Account Migration:**
   - Add nullable `password_hash VARCHAR(255)` column to `users` (non-destructive additive migration — **preserves all existing farmer rows**).
   - Hash new registrations using Node built-in **`crypto.scrypt`** + 16-byte random salt (`scrypt$<salt>$<hash>`) and verify with `crypto.timingSafeEqual`.
   - Never store plaintext passwords in `profile_image_url`.
   - Remove hardcoded admin credentials from `routes.ts:108`; seed/provision admin securely via env-driven one-time script or direct hashed DB update.
   - **Transition for existing Railway accounts:** On login, if `password_hash` is null and legacy password matches during a controlled migration window, re-hash into `password_hash` and clear the plaintext from `profile_image_url` (OR force password reset — requires your approval).
3. **Authorization Hardening (`server/replitAuth.ts`):**
   - Remove `req.headers['x-local-dev-user']` bypass unconditionally in production.
   - Stop trusting raw `x-user-id` headers in production; read authenticated user strictly from `req.session.userId` (or, if Firebase Auth is later enabled, verify JWT signatures with `firebase-admin`).
   - Add `requireRole("admin")` / `requireRole("guider")` middleware for `/api/admin/*` and guider endpoints.
4. **Move Gemini Call Server-Side:**
   - Add `POST /api/guider-test/evaluate` on Express using `process.env.GEMINI_API_KEY`.
   - Update `client/js/guider-test.js` (and React equivalent once recovered) to call the backend instead of `/api/settings/keys`.
   - Remove public `GET /api/settings/keys` and file-writing `POST /api/settings/keys`.

---

## 4. Proposed Code Changes (Awaiting Your Approval — NOT Modified)

- `server/replitAuth.ts` — remove `x-local-dev-user` prod bypass, enforce session-based auth & role guards.
- `server/index.ts` — add `app.set("trust proxy", 1)`, CORS allowlist (`FRONTEND_ORIGIN`, `credentials: true`), persistent `express-session` middleware, remove `throw err;` at line 52.
- `server/routes.ts` — remove hardcoded Twilio creds & admin password, remove `api-keys.json` read/write routes, add server-side Gemini endpoint for guider test, add `scrypt` hashing in register/login, add `AbortSignal.timeout()` on all proxy `fetch()` calls, deduplicate 6 duplicate route handlers.
- `server/db.ts` & `drizzle.config.ts` — remove hardcoded DB fallback password in production, add TiDB TLS config (`ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }`).
- `server/storage.ts` — fix `upsertUser` returning `undefined` when conflict occurs on `email`/`firebase_uid` with a new random `id`.
- `shared/schema.ts` — additive `password_hash` column on `users` (only after Railway DB backup is complete!).
- `package.json` — add `cors`, `express-mysql-session` (and types), remove `drizzle-kit push &&` from `start` script.
- `.gitignore` — add `.venv/` and `backups/`.
- `ml-service/agri_ndvi_backend.py` — read `GEE_PROJECT_ID` env var instead of hardcoded project fallback.
