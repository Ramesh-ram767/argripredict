# HarvestMind — Phase 2 Pre-Deployment Recovery & Remediation Plan

**Date:** 2026-12-27  
**Mode:** Investigation complete — **NO application code modified, NO deployment, NO cloud resources created, NO paid services, NO destructive DB operations.**

---

## 1. Execution Status Across All 6 Workstreams

| # | Workstream | Investigation Status | Ready to Edit? | Key Finding |
| :---: | --- | :---: | :---: | --- |
| 1 | **React Source Recovery** | **COMPLETE** (see [react-source-recovery-report.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/react-source-recovery-report.md)) | Awaiting user decision | 72 original React files (`e2fb336`, matches `dist/public/`) are recoverable from Git. Newer `dist/client/` build (`Guider`, `Marketplace`, `PMFBY`, `soil-testing`) source is **not** in this Git repo. |
| 2 | **Railway Database Recovery** | **NEEDS USER ACCESS** | Awaiting Railway check | `railway` CLI is **not installed** locally (`RAILWAY_CLI_NOT_FOUND`). Zero-cost dashboard/TCP proxy check must be done by you first; never delete/overwrite the Railway volume. |
| 3 | **Security Remediation** | **COMPLETE** (see [security-remediation-report.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/security-remediation-report.md)) | Awaiting approval | All exposures catalogued (redacted); Twilio (`9e2105a`) & admin creds (`997d0cc`) found in Git history; GEE key compromised; persistent MySQL/TiDB session design prepared. |
| 4 | **Persistent File Storage** | **COMPLETE** | Awaiting approval | 2 runtime disk writes found (`api-keys.json` & `problem_zones.geojson`). Replacements proposed below. |
| 5 | **TiDB Compatibility** | **LOCAL CHECK EXECUTED** *(Railway/TiDB pending)* | Awaiting approval | Local `MySQL80` audited read-only: 17 app tables + 6 unrelated sample tables; 0 triggers/events/procs/funcs; local max `problems` row = **195 KB** (< 6 MiB). Real bug found in `upsertUser`. |
| 6 | **Python ML 512 MB Test** | **BENCHMARKED ON WINDOWS** *(Docker test script ready, NOT executed)* | Docker daemon stopped | Clean Windows RSS = **188.2 MB** without `geemap`, **247.9 MB** with `geemap`. Docker Desktop daemon is not running (`DOCKER_DAEMON_NOT_RUNNING`), so Linux `--memory=512m` cgroup test is **NOT YET EXECUTED**. |

---

## 2. Workstream 2 — Railway Database Recovery (Zero-Cost First)

Do **not** delete, overwrite, or abandon your stopped Railway MySQL service or volume.

1. **Dashboard check (₹0):** In Railway Dashboard → project → MySQL service, check:
   - Whether the **Volume** is still attached and non-empty.
   - Whether **Backups** has any snapshot.
   - Whether **Settings → Networking → Public Networking / TCP Proxy** exposes `MYSQL_PUBLIC_URL` (host/port).
2. **Optional local CLI install (₹0, read-only check):**
   ```powershell
   npm i -g @railway/cli
   railway login
   railway link
   railway status
   ```
3. **If Railway blocks waking the stopped service without payment:** Stop and decide consciously before approving any temporary upgrade. No paid action is taken automatically.
4. **Once reachable, run the verified SQL backup procedure** documented in [database-recovery-and-migration.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/database-recovery-and-migration.md) (`mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF --default-character-set=utf8mb4 --hex-blob`, SHA256 checksum, table list, row counts, and `MEDIUMTEXT` 6 MiB row-size check).

---

## 3. Workstream 4 — Replacing Runtime Filesystem Dependence

| Current Disk File | Where Written/Read | Problem on Render Ephemeral Disk | Proposed Replacement |
| --- | --- | --- | --- |
| `api-keys.json` | Written: `server/routes.ts:69` (`POST /api/settings/keys`).<br>Read: `routes.ts:60,913,1835` & `client/js/admin.js:12`, `guider-test.js:86`. | Lost on sleep/redeploy + exposes secrets publicly. | **Environment variables** (`GEMINI_API_KEY`, `WEATHER_API_KEY`, `GOV_API_KEY`, `NASA_API_KEY`) configured in Render Dashboard. Remove runtime `fs.readFile`/`fs.writeFile` for `api-keys.json`. |
| `problem_zones.geojson` | Written: `ml-service/agri_ndvi_backend.py:279–280` on every `/analyze` request. | Lost on sleep/redeploy; concurrent requests overwrite each other's file. | **Return GeoJSON directly in the HTTP JSON response** (already returned by `main.py:95`!). Make disk write optional (e.g., only when `SAVE_GEOJSON_DEBUG=true`, writing to `/tmp/`). If historical NDVI analyses must persist, store them in a TiDB table (only after user approves schema addition). |
| Base64 media (`problems.audio_url`, `problems.image_url`, `solutions.audio_url`) | Stored as `MEDIUMTEXT` in MySQL (safe from ephemeral disk). | Counts against TiDB's **6 MiB single-row cap**, **5 GiB storage cap**, **50M RUs/mo**, and Render's **5 GB/mo egress**. | Keep in TiDB for now while rows are small (< 6 MiB). **Future object storage recommendation:** Move uploads to S3-compatible object storage (e.g., Backblaze B2 / Supabase Storage free 1 GB without card — *note: **Cloudflare R2 requires a credit card to enable**, so do NOT enable R2 under strict no-card rules*). Enforce client/server upload size limits (e.g., ≤ 2–3 MB per base64 attachment) so rows never hit TiDB's 6 MiB cap. |

---

## 4. Workstream 5 — TiDB Compatibility Verification (Actual Local DB Results)

Executed **read-only** against local `MySQL80` (`agripredict`) on 2026-12-27 (**no data modified; NOT yet migrated to TiDB**):

### 4.1 Tables Found in Local `agripredict`
- **All 17 app tables present:** `users` (4), `crops` (0), `predictions` (6), `recommendations` (0), `chats` (100), `weather` (0), `iot_data` (0), `problems` (4), `solutions` (1), `messages` (7), `healthy_crop_data` (6), `crop_listings` (4), `agri_tools` (3), `animal_listings` (4), `ff_seeds` (3), `pmfby_applications` (3), `sessions` (0).
- **6 unrelated sample tables present in local DB** (likely from SQL coursework): `branch` (2), `branch_supplier` (2), `client` (0), `employe` (7), `studentinfo` (0), `works_with` (0). **Do NOT migrate these to production TiDB.**

### 4.2 `MEDIUMTEXT` 6 MiB Row-Size Check (Local DB Only)

| Table | Columns Checked | Max Combined Row Bytes | Rows > 5.5 MB | Rows > 6 MiB | Status |
| --- | --- | ---: | ---: | ---: | :---: |
| `problems` | `audio_url`, `image_url`, `description` | **200,027 bytes (~195 KB)** | 0 | 0 | **PASS** *(local only)* |
| `solutions` | `audio_url`, `solution_text` | **24 bytes** | 0 | 0 | **PASS** *(local only)* |

*Note: **Railway's stopped MySQL database** MUST be checked with the same query after recovery.*

### 4.3 DDL, Triggers, Routines, JSON, FKs & Collation (Local DB)
- `SHOW TRIGGERS`: **0** | `SHOW EVENTS`: **0** | `SHOW PROCEDURE STATUS`: **0** | `SHOW FUNCTION STATUS`: **0** → **PASS** for TiDB.
- `JSON` columns (`crops.field_boundaries`, `predictions.factors`, `sessions.sess`): supported natively in TiDB (subject to 6 MiB row cap).
- `FOREIGN KEY ... ON DELETE CASCADE` (`problems`, `solutions`, `crops`, etc.): supported in TiDB.
- **Collation check:** Local MySQL tables use `CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`. Verify TiDB Cloud Starter accepts `utf8mb4_0900_ai_ci` during import (otherwise normalize DDL copy to `utf8mb4_bin` or TiDB's supported collation).
- **`ON DUPLICATE KEY UPDATE` bug found (`server/storage.ts:130–153`):**
  - `users` has **3 unique/primary keys**: `PRIMARY KEY (id)`, `UNIQUE (firebase_uid)`, `UNIQUE (email)`.
  - If `upsertUser` is called without `id` matching an existing row's `email` or `firebase_uid`, it generates a **new random UUID**, updates the existing row on the unique collision, and then queries `WHERE id = <new_random_id>` — **returning `undefined`**.
  - On TiDB, official docs additionally warn that `ON DUPLICATE KEY UPDATE` evaluates multiple unique constraints sequentially.
  - **Fix proposed:** Look up by `email` / `firebaseUid` / `id` first in `upsertUser`, then run explicit `UPDATE` or `INSERT`.
- **TLS config missing (`server/db.ts`):** Must add `ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }` for non-local connections.

---

## 5. Workstream 6 — Reproducible Linux 512 MB ML Memory Test

### Status
- **Windows clean single-process RSS benchmark (already executed):**
  - `flask + requests + ee`: **59.7 MB RSS**
  - `+ numpy + pandas + sklearn + joblib`: **159.0 MB RSS** (839.9 MB Windows virtual/private arena)
  - `+ CatBoost` (`yield_catboost_model.cbm` → `27.44`): **181.1 MB RSS**
  - `+ XGBoost + 3 .pkl` (`fert_pred: Urea`): **188.2 MB RSS**
  - `+ unused geemap`: **247.9 MB RSS** (+59.7 MB)
- **Linux `--memory=512m` cgroup test: NOT YET EXECUTED** because Docker Desktop daemon is currently stopped (`DOCKER_DAEMON_NOT_RUNNING`).

### Reproducible Test Procedure (Run After Starting Docker Desktop & Approving Phase 3)
1. Use a slim runtime `requirements-prod.txt` (verified against `main.py`, `agri_ndvi_backend.py`, `agri_ml.py` — **excluding** unused `geemap` and training-only `lightgbm`, keeping `lightgbm` in `requirements-train.txt`):
   ```text
   flask>=3.1
   flask-cors>=6.0
   gunicorn>=22.0
   requests>=2.31
   numpy>=2,<3
   pandas>=2.2.2
   scikit-learn==1.8.0
   joblib>=1.4
   catboost>=1.2
   xgboost>=3.0
   earthengine-api>=1.5
   google-auth>=2.0
   ```
2. Build a Linux test image (`python:3.11-slim` + `OPENBLAS_NUM_THREADS=1`, `OMP_NUM_THREADS=1`, `gunicorn main:app --bind 0.0.0.0:5001 --workers 1 --threads 2 --timeout 120`).
3. Run strictly capped at **512 MB with NO extra swap** (matching Render Free hard OOM behavior):
   ```powershell
   docker run --rm -d --name hm-ml-512m --memory=512m --memory-swap=512m --cpus=0.5 `
     -p 5002:5001 `
     -e OPENBLAS_NUM_THREADS=1 -e OMP_NUM_THREADS=1 `
     -e GEE_CREDENTIALS_JSON="<NEW_KEY_JSON_OR_OMIT_FOR_MOCK>" `
     hm-ml-test
   ```
4. Exercise endpoints sequentially and record `docker stats --no-stream hm-ml-512m` + `docker inspect hm-ml-512m --format "{{.State.OOMKilled}}"` after each call:
   - `GET /health`
   - `POST /predict-yield` (CatBoost)
   - `POST /predict-fertilizer` (XGBoost + `.pkl`)
   - `POST /predict-trend/mock` (`agri_ml.py`)
   - `POST /weather-timeseries/mock`
   - `POST /analyze/mock`
   - `POST /analyze` *(with **new** rotated `GEE_CREDENTIALS_JSON`)*
5. **PASS criterion:** Peak Linux cgroup memory **≤ 430 MB** (leaving ~80 MB headroom below 512 MB) and `OOMKilled == false`.

---

## 6. Uncommitted Local Changes Observed (Left Untouched)

`git diff` shows pre-existing uncommitted modifications in this workspace:
- `ml-service/agri_ndvi_backend.py`: date range changed `30` → `180` days, cloud filter `<20%` → `<30%`.
- `server/routes.ts`: added mock weather fallback when `WEATHER_API_KEY` is unset.
- `ml-service/problem_zones.geojson` & `problem_zones.geojson`: generated output artifacts.

*(Review whether to keep or revert these before committing any Phase 3 changes.)*

---

## 7. Summary of All Proposed Code Changes (Waiting for Approval — Nothing Edited)

1. **Frontend recovery:** Choose Option 1 (`e2fb336` old React SPA) or locate the newer `dist/client/` React source before enabling Cloudflare Pages builds.
2. **Backend (`server/`):** Security remediation (auth bypass, hardcoded creds, `scrypt` password hashing, `express-session` + MySQL/TiDB `sessions` store, server-side Gemini endpoint, remove `api-keys.json`), TiDB TLS config, fix `upsertUser`, remove `throw err;`, add CORS allowlist, add `AbortSignal.timeout()`, remove duplicate routes, remove `drizzle-kit push` from `npm start`.
3. **ML service (`ml-service/`):** Remove unused `geemap` import from `agri_ndvi_backend.py` (keep `lightgbm` in `requirements-train.txt`), create slim `requirements-prod.txt` pinned to `scikit-learn==1.8.0`, cache models once per worker, read `PORT` & `GEE_PROJECT_ID` env vars, consolidate duplicate `/health`, stop mandatory runtime write to `problem_zones.geojson`, run via Gunicorn, optionally restore `crop_model.cbm` from `2dbb4c3`.
4. **Hygiene:** Add `.venv/` and `backups/` to `.gitignore`; add `.env.example` (placeholders only); add `Dockerfile` / `render.yaml` only after 512 MB Docker test passes.

**Stopping here for your explicit approval before modifying any application code.**
