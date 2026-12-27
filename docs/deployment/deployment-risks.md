# HarvestMind (AgriPredict) — Deployment Risks & Verification Status

**Audit Date:** 2026-12-27  
**Status Legend:** **PASS** = verified ready | **FAIL** = blocker that must be fixed before deployment | **NEEDS TESTING** = requires verification/measurement before go-live

---

## 1. Security Blockers (No Secrets Printed Here)

| ID | Component | Severity | Status | Verified Finding | Required Action (Phase 3+) |
| --- | --- | :---: | :---: | --- | --- |
| S1 | GEE Service Account | **CRITICAL** | **FAIL** | Previously exposed GEE private key must be treated as compromised. | Revoke old key in GCP IAM, create new key, store only in Render `GEE_CREDENTIALS_JSON`. Never commit `gee-key.json`. |
| S2 | Twilio Credentials | **CRITICAL** | **FAIL** | Hardcoded Twilio Account SID & Auth Token in `server/routes.ts:1751–1752`. | Rotate immediately in Twilio Console; read from `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` env vars. |
| S3 | Auth Bypass | **CRITICAL** | **FAIL** | `server/replitAuth.ts:32` allows `x-local-dev-user` header to bypass `isAuthenticated` even when `NODE_ENV=production`. | Remove `req.headers['x-local-dev-user']` bypass in production. |
| S4 | Hardcoded Admin Login | **CRITICAL** | **FAIL** | Hardcoded admin email/password in `server/routes.ts:108`. | Remove hardcoded credentials; use hashed DB account. |
| S5 | Plaintext Passwords | **CRITICAL** | **FAIL** | `server/routes.ts:95,121` stores and compares plaintext passwords in `users.profileImageUrl`. | Migrate to `crypto.scrypt` / `bcrypt` hash column (preserving existing accounts during migration) or server-verified Firebase Auth. |
| S6 | Unauthenticated Key API & Client Gemini Call | **HIGH** | **FAIL** | `GET/POST /api/settings/keys` (`server/routes.ts:58–74`) has no auth and exposes `GEMINI_API_KEY`; `client/js/guider-test.js:86,115` calls Gemini directly from browser. | Move Gemini call server-side; disable/protect `/api/settings/keys`; use env vars instead of `api-keys.json`. |
| S7 | DB Fallback Credentials | **HIGH** | **FAIL** | Hardcoded local MySQL fallback URI with password in `server/db.ts:9` and `drizzle.config.ts:11`. | Require `DATABASE_URL` in production; fail fast if unset. |
| S8 | Unverified Identity Headers / No Session Store | **HIGH** | **FAIL** | `server/replitAuth.ts` does **not** use `express-session` or `memorystore` at runtime; trusts unverified `x-user-id` and `Bearer` prefix. | Implement persistent MySQL/TiDB session store (`sessions` table + `express-mysql-session` / Drizzle store) or verify Firebase ID tokens via `firebase-admin`. |
| S9 | `.gitignore` Hygiene | **MEDIUM** | **FAIL** | `.venv/` is not listed in `.gitignore` (only `venv/` and `env/`). `ml-service/.venv` is 1,154.4 MB. | Add `.venv/` to `.gitignore`; verify git history for past secret commits before pushing publicly. |

---

## 2. Database & Railway Recovery Risks

| ID | Area | Severity | Status | Risk | Mitigation |
| --- | --- | :---: | :---: | --- | --- |
| D1 | Railway MySQL Volume | **CRITICAL** | **NEEDS TESTING** | Stopped Railway service/volume may eventually be reaped after retention window if left unattended. | Follow [database-recovery-and-migration.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/database-recovery-and-migration.md). **Do NOT delete/overwrite Railway volume.** |
| D2 | Missing Migrations | **HIGH** | **NEEDS TESTING** | `./migrations` folder configured in `drizzle.config.ts` does not exist; `package.json` runs `drizzle-kit push` inside `npm start`. | Remove `drizzle-kit push` from `npm start`; run migrations explicitly only after verifying recovered Railway schema. |
| D3 | TiDB TLS Requirement | **HIGH** | **FAIL** | `server/db.ts` omits `ssl` config; TiDB Cloud Starter mandates TLS. | Add `ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }` (or `?ssl={"rejectUnauthorized":true}` in `DATABASE_URL`). |
| D4 | TiDB 6 MiB Single-Row Limit | **HIGH** | **NEEDS TESTING** | `problems.audioUrl`, `problems.imageUrl`, `solutions.audioUrl` use `MEDIUMTEXT` (MySQL 16 MiB max), but **TiDB enforces a default 6 MiB single-row cap (`txn-entry-size-limit`)**. | Audit `MAX(LENGTH(...))` during Phase 2 backup inspection before importing into TiDB. |
| D5 | TiDB `ON DUPLICATE KEY UPDATE` | **MEDIUM** | **NEEDS TESTING** | `server/storage.ts:135` uses `onDuplicateKeyUpdate` on `users`, which has 3 unique/PK keys (`id`, `firebase_uid`, `email`). TiDB evaluates unique conflicts sequentially. | Test upsert behavior against TiDB when email/firebaseUid/id collide. |
| D6 | Base64 Media vs Storage/Egress | **MEDIUM** | **NEEDS TESTING** | Storing base64 audio/images in DB consumes TiDB 5 GiB row quota, TiDB 50M RUs/mo, and Render's 5 GB/mo outbound bandwidth. | Measure actual table sizes in Phase 2. (Future optimization: external object storage, only if approved with no-card constraint.) |

---

## 3. Ephemeral Filesystem Risks (Render)

| ID | File / Path | Severity | Status | Verified Runtime Write | Mitigation |
| --- | --- | :---: | :---: | --- | --- |
| E1 | `api-keys.json` | **HIGH** | **FAIL** | `server/routes.ts:69` (`fs.writeFile`) — lost on Render sleep/redeploy + security risk. | Remove file writes; read keys exclusively from environment variables. |
| E2 | `ml-service/problem_zones.geojson` | **MEDIUM** | **FAIL** | `ml-service/agri_ndvi_backend.py:279–280` writes GeoJSON on every `/analyze` call. | Return GeoJSON directly in HTTP response (or write only to `/tmp` if strictly needed as scratch). Never rely on persisted disk files on Render. |
| E3 | `sqlite.db` | **LOW** | **PASS** | Unused legacy file in repo root; not read/written by `server/`. | Keep ignored; do not copy into production Docker image. |
| E4 | Offline ML scripts | **LOW** | **PASS** | `train_*.py`, `generate_analytics_data.py`, `update_map.py` write files locally; **not** called at runtime. | Exclude from runtime execution; run locally only. |

---

## 4. Python ML Service & Memory Risks

| ID | Area | Severity | Status | Verified Finding | Mitigation |
| --- | --- | :---: | :---: | --- | --- |
| M1 | 512 MB RAM Limit (Render Free) | **HIGH** | **NEEDS TESTING** | Clean Windows RSS (no debug reloader): **188.2 MB** without `geemap`, **247.9 MB** with `geemap` (+59.7 MB). Windows Private Commit jumps to **861.7–919.5 MB** due to OpenBLAS/virtual arenas. **Docker daemon was stopped locally (`DOCKER_DAEMON_NOT_RUNNING`), so Linux `--memory=512m` cgroup limit is NOT yet verified.** | Start Docker Desktop and test a production Gunicorn container with `--memory=512m` and `OPENBLAS_NUM_THREADS=1`, including live CatBoost, XGBoost, and `/analyze` requests. |
| M2 | Unused `geemap` Import | **HIGH** | **FAIL** | `agri_ndvi_backend.py:14` imports `geemap`, which is never referenced anywhere in `ml-service/`. Adds +59.7 MB RSS and bloats venv to 1,154.4 MB. | Move/remove `geemap` from runtime `requirements.txt` and remove unused import in Phase 3 (with user approval). Keep `lightgbm` in `requirements-train.txt` because `train_fertilizer_model.py:6` uses it offline. |
| M3 | Dev Server & Hardcoded Port | **HIGH** | **FAIL** | `ml-service/main.py:320` uses Flask dev server with `debug=True` and hardcoded `port=5001`. | Run with `gunicorn main:app --bind 0.0.0.0:$PORT --workers 1 --threads 2 --timeout 120` in production; read `PORT` env var for fallback. |
| M4 | Model Reload Per Request | **MEDIUM** | **FAIL** | `main.py:259–282` reloads CatBoost, XGBoost, and 3 `.pkl` encoders on every HTTP call. | Cache loaded models/encoders once per worker (lazy singleton). |
| M5 | Missing Trend Model | **MEDIUM** | **NEEDS TESTING** | `agri_ml.py:12–13` references `crop_model.cbm` and `model_meta.json`, which do **not** exist in `ml-service/`. | Verify fallback behavior of `/predict-trend` and `/analyze` before go-live. |
| M6 | Feature Name Typo | **MEDIUM** | **NEEDS TESTING** | `server/routes.ts:418` sends `"Temperature"` while `Fertilizer Prediction.csv` header is `"Temparature"`. | Confirm whether XGBoost validates feature names and align key if needed. |
| M7 | Pickle Version Warning | **MEDIUM** | **NEEDS TESTING** | `.pkl` encoders pickled with `scikit-learn 1.8.0` (NumPy 2.x `numpy._core.multiarray`); loaded locally with `1.9.1`. | Pin `scikit-learn==1.8.0` and `numpy>=2,<3` in runtime `requirements.txt`. |
| M8 | Duplicate `/health` & Hardcoded GEE Project | **LOW** | **FAIL** | `main.py:21,118` define `/health` twice; `agri_ndvi_backend.py:47` hardcodes `'agri-ndvi-project-492408'`. | Keep single `/health` route; read `GEE_PROJECT_ID` env var (preferring `project_id` in `GEE_CREDENTIALS_JSON`). |

---

## 5. Frontend, Backend & Platform Billing Risks

| ID | Area | Severity | Status | Verified Finding | Mitigation |
| --- | --- | :---: | :---: | --- | --- |
| F1 | Missing `client/src/` Source Files | **CRITICAL** | **NEEDS TESTING** | `client/src/` currently contains empty directories while `dist/client/` and `dist/public/` contain pre-built React + Vite bundles. Running `vite build` (`emptyOutDir: true`) right now could overwrite `dist/client/`. | Confirm/restore React sources in `client/src/` before deploying Cloudflare Pages builds. |
| F2 | CORS & API Base URL | **HIGH** | **FAIL** | `server/` has no CORS middleware; frontend calls relative `/api/*`. Cross-origin Cloudflare Pages → Render will fail without CORS + `VITE_API_BASE_URL`. | Add `cors` allowlist (`FRONTEND_ORIGIN`, `credentials: true` if cookies used) and configure `VITE_API_BASE_URL` (public URL only). |
| F3 | Express Crash After Error | **HIGH** | **FAIL** | `server/index.ts:52` runs `throw err;` after sending JSON error response. | Log error safely and remove `throw err;`. |
| F4 | Missing Proxy Timeouts | **HIGH** | **FAIL** | No `AbortSignal.timeout()` on `fetch()` calls to ML service, Gemini, or OpenWeather. | Add timeouts (e.g., 120s for ML `/analyze` to tolerate Render cold start + GEE; 15–30s for Gemini/Weather). |
| F5 | Duplicate Express Routes | **MEDIUM** | **FAIL** | 6 routes registered twice in `server/routes.ts` (Express uses only the first). | Reconcile and remove dead duplicates in Phase 3. |
| F6 | Render Bandwidth Overage Billing | **HIGH** | **PASS** *(if no card saved)* | Render Hobby includes 5 GB/mo egress; **with a card on file, overages bill at $0.15/GB**. Without a card, services suspend instead of billing. | Keep **NO credit card / payment method** attached to Render workspace. |
| F7 | Render Shared 750 Hours & Sleep | **MEDIUM** | **NEEDS TESTING** | Two services share 750 hrs/mo; 15-min idle sleep with ~1 min wake-up. | Do **not** run 24/7 keep-alive pingers on both services. Monitor monthly hour dashboard. |
| F8 | External API / Non-Free Quotas | **MEDIUM** | **NEEDS TESTING** | Gemini, OpenWeather, Data.gov.in, Twilio, and GEE carry separate terms/quotas (Twilio SMS/Voice is paid in production). | Keep secrets server-side; verify free/non-commercial quotas for each API. |
