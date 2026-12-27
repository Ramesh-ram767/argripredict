# HarvestMind (AgriPredict) — Architecture Audit (Revised)

**Audit Date:** 2026-12-27  
**Workspace:** `c:\Users\rames\OneDrive\Desktop\HarvestMind-html\HarvestMind-1`  
**Phase:** Architecture Review & Correction (read-only — no application code modified)

---

## 1. Component Readiness Summary

| Component | Status | Summary |
| --- | :---: | --- |
| **React + Vite Frontend (`vite.config.ts`, `dist/client/`)** | **NEEDS TESTING** | React + Vite build pipeline and pre-built `dist/client/` SPA bundle are present and preserved. **Critical check:** `client/src/` currently contains only empty directories on disk, so a fresh `vite build` must **not** be run until the React source files in `client/src/` are confirmed/restored (to avoid overwriting `dist/client/`). |
| **Node.js + Express Backend (`server/`)** | **FAIL** *(blockers before prod)* | Preserves Node-to-Python proxy architecture, `process.env.PORT`, and `/health`, but has critical security blockers (hardcoded Twilio/admin creds, `x-local-dev-user` prod bypass, plaintext passwords, unauthenticated `/api/settings/keys`), `throw err;` crash bug, no CORS allowlist, no `fetch()` timeouts, no DB TLS config, and ephemeral `api-keys.json` write. |
| **Authentication / Sessions (`server/replitAuth.ts`)** | **FAIL** *(not prod-ready)* | **Does NOT use in-memory `express-session`/`memorystore` at runtime** (though both packages are installed and a `sessions` table exists in `shared/schema.ts`). Current auth trusts client-supplied `x-user-id`, unverified `Bearer` prefix, and allows `x-local-dev-user` bypass in production. Needs persistent session/JWT auth before public launch. |
| **Python Flask ML + GEE Service (`ml-service/`)** | **NEEDS TESTING** | Preserves CatBoost, XGBoost, NumPy, Pandas, scikit-learn, and Google Earth Engine. Clean Windows RSS benchmark: **188.2 MB RSS** without unused `geemap` (**247.9 MB RSS** with `geemap`). Docker daemon is not running locally, so a hard **Linux 512 MB cgroup** test has not yet been executed. Production fixes needed: Gunicorn, `PORT` env var, model caching, duplicate `/health`, missing `crop_model.cbm`/`model_meta.json`, key rotation. |
| **Database Layer (MySQL → TiDB Cloud Starter)** | **NEEDS TESTING** | `drizzle-orm/mysql2` + `mysql2` are officially compatible with TiDB Cloud Starter over TLS. **Caveats:** TLS config missing in `server/db.ts`, `./migrations` missing, `MEDIUMTEXT` rows limited to **6 MiB** total row size on TiDB, and `users` table `ON DUPLICATE KEY UPDATE` has 3 unique/PK constraints. Railway original DB recovery must happen first. |
| **Ephemeral Filesystem Hygiene** | **FAIL** *(2 runtime writes)* | Runtime writes found: `server/routes.ts:69` (`api-keys.json`) and `ml-service/agri_ndvi_backend.py:279–280` (`problem_zones.geojson`). Both must be eliminated before deploying to Render's ephemeral disk. |
| **Credentials & Secret Management** | **FAIL** | Compromised GEE key must be revoked/replaced; hardcoded Twilio SID/Token, hardcoded admin credentials, hardcoded local DB fallback password, and browser-exposed Gemini key must be removed. |

---

## 2. Preserved Application Architecture

```text
Browser (React + Vite SPA served from Cloudflare Pages, build output: dist/client)
   │  HTTPS requests to backend API (VITE_API_BASE_URL + CORS allowlist)
   │  Zero DB credentials, zero ML credentials, zero Gemini/Weather/GEE secrets in frontend
   ▼
Node.js + Express Backend (Render Free Web Service, process.env.PORT)
   ├── REST API, authentication & persistent session store
   ├── Drizzle ORM + mysql2 pool over TLS (server/db.ts, shared/schema.ts)
   ├── External APIs: Gemini, OpenWeather, Data.gov.in, Twilio (server-side env vars only)
   └── ML Service Proxy (ML_SERVICE_URL):
          /api/ml/health, /api/ml/analyze, /api/ml/weather-timeseries/mock,
          /api/ml/predict-trend/mock, /api/ml-predict, /api/predict-fertilizer
          ▼
Python Flask ML & Satellite Service (Render Free Web Service, Gunicorn, PORT env var)
   ├── CatBoost yield regression (yield_catboost_model.cbm — 225.3 KB)
   ├── XGBoost fertilizer classifier (fertilizer_xgb_model.json — 379.4 KB + 3 .pkl encoders)
   ├── Google Earth Engine NDVI pipeline (agri_ndvi_backend.py — GEE_CREDENTIALS_JSON)
   ├── Open-Meteo archive API (weather timeseries)
   └── Heuristic/ML trend analysis (agri_ml.py)
          ▼
TiDB Cloud Starter (MySQL-compatible, TLS required — after recovering Railway data first)
```

---

## 3. Layer-by-Layer Verified Audit

### 3.1 React + Vite Frontend (`client/`, `vite.config.ts`, `dist/`)

- **Toolchain preserved:** `package.json` configures React 18, Vite 5.4, Wouter, React Query (`@tanstack/react-query`), Leaflet, `react-leaflet`, `leaflet-draw`, Tailwind CSS, Radix/shadcn UI, Framer Motion, and Recharts. `vite.config.ts` sets:
  - `root: path.resolve(import.meta.dirname, "client")`
  - `build.outDir: path.resolve(import.meta.dirname, "dist/client")`
  - `build.emptyOutDir: true`
  - `build.assetsDir: "assets"`
- **Existing compiled build artifacts found on disk:**
  - `dist/client/index.html` (727 bytes) — React SPA shell (`<div id="root"></div>`, `/assets/index-BmnAn-7m.js` 474 KB, `/assets/index-qtU8y9qS.css` 26 KB, `/assets/logo-CUGCuQld.png` 240 KB).
  - `dist/public/index.html` (1,951 bytes) — older pre-built React bundle (`index-RJkw-rvm.js` 961 KB, `index-CF5geip3.css` 70 KB, robot mascot PNG 603 KB).
- **Important repository state discrepancy (NEEDS TESTING):**
  - `client/src/` currently contains only **empty directories** (`client/src/components/layout` and `client/src/pages`) — no `.tsx`/`.ts` source files are present inside `client/src/` in this workspace.
  - Meanwhile, `client/` also contains 18 `.html` files and 22 `.js` files (and `client/index.html` currently loads `/js/global-init.js` rather than `/src/main.tsx`).
  - **Action rule:** Do **not** convert or describe the project as a vanilla HTML app, and do **not** run `npm run build` (`vite build` with `emptyOutDir: true`) until you confirm where your latest `client/src/` React sources live — otherwise `vite build` would overwrite the existing React SPA bundle in `dist/client/`.
- **Frontend security & API URL check:**
  - Existing client files use relative `/api/...` and `/api/ml/...` URLs (no hardcoded `localhost`/`127.0.0.1` API URLs found in active client files).
  - **Issue found:** `client/js/guider-test.js:86,115` calls `/api/settings/keys` and sends requests directly to Gemini from the browser. When deployed, **all Gemini calls must go through the Node.js backend** so no secret reaches the browser.
  - For cross-origin Cloudflare Pages → Render hosting, configure a public `VITE_API_BASE_URL` (backend HTTPS URL only — **never** any secret in `VITE_*`).

### 3.2 Node.js + Express Backend (`server/`)

- **Entry point:** `server/index.ts` (bundled by `esbuild` to `dist/index.js`).
- **Port:** `parseInt(process.env.PORT || '5000', 10)` on `0.0.0.0`.
- **Health endpoint:** `GET /health` → `{"status":"Backend running"}`.
- **Body size:** `50mb` JSON and URL-encoded limits (accommodates base64 media payloads in `problems`/`solutions`).
- **Node-to-Python proxy routes (`server/routes.ts:374–503`):**
  - `POST /api/ml-predict` → `${ML_URL}/predict-yield` (`isAuthenticated`)
  - `POST /api/predict-fertilizer` → `${ML_URL}/predict-fertilizer` (`isAuthenticated`)
  - `GET /api/ml/health` → `${ML_URL}/health`
  - `POST /api/ml/analyze` → `${ML_URL}/analyze`
  - `POST /api/ml/weather-timeseries/mock` → `${ML_URL}/weather-timeseries/mock`
  - `POST /api/ml/predict-trend/mock` → `${ML_URL}/predict-trend/mock`
  - Uses `process.env.ML_SERVICE_URL` (defaults to `http://127.0.0.1:5001`). **Missing `AbortSignal.timeout()`**.
- **CORS:** Not currently installed or configured (`cors` not in `package.json`). Required for Cloudflare Pages → Render cross-origin requests.
- **Error handling bug:** `server/index.ts:52` calls `throw err;` after sending the HTTP response — crashes the Node process in production.
- **Duplicate routes in `server/routes.ts`:** `/api/admin/users`, `/api/admin/predictions`, `/api/predict` (POST), `/api/predictions` (GET), `/api/problems` (POST), `/api/problems/user` (GET) are each defined twice (Express runs only the first handler).
- **Startup script risk:** `package.json:9` runs `"start": "drizzle-kit push && node dist/index.js"`. Schema migrations must be decoupled from server startup.
- **Ephemeral filesystem write:** `server/routes.ts:69` writes `api-keys.json` on disk via unauthenticated `POST /api/settings/keys`.

### 3.3 Authentication & Session Audit (`server/replitAuth.ts`, `server/routes.ts`)

- **Does Express use in-memory sessions today?** **No.** Although `express-session` and `memorystore` appear in `package.json` and a `sessions` table is defined in `shared/schema.ts`, **neither middleware is mounted in `server/index.ts` or `server/replitAuth.ts`**.
- **Current mechanism (NOT production-safe):**
  - `POST /api/auth/register` stores plaintext passwords inside `users.profileImageUrl` (`server/routes.ts:95`).
  - `POST /api/auth/login` checks a hardcoded admin email/password (`server/routes.ts:108`) or compares plaintext `profileImageUrl` across `storage.getAllUsers()` (`server/routes.ts:120–121`).
  - `isAuthenticated` (`server/replitAuth.ts:15–37`) accepts:
    1. `req.isAuthenticated()` (only populated in non-prod dev mock or Replit header),
    2. unverified client header `x-user-id`,
    3. unverified `Authorization: Bearer ...` prefix (no JWT signature check),
    4. **production bypass:** `req.headers['x-local-dev-user']` bypasses auth even when `NODE_ENV === "production"` (`server/replitAuth.ts:32`).
- **Recommended persistent solution (for Phase 3 approval):**
  - Mount `express-session` backed by **MySQL/TiDB** (reusing the existing `mysql2` pool and `sessions` table via `express-mysql-session` or a small custom Drizzle store) with `SESSION_SECRET` from env vars, `cookie: { httpOnly: true, secure: true, sameSite: 'none' }` (for cross-origin Cloudflare Pages → Render over HTTPS, or `'lax'` if same-site custom subdomain).
  - Hash passwords with Node's built-in `crypto.scrypt` + per-user random salt (requires a planned `password_hash` column migration preserving existing accounts).
  - **Alternative if Firebase Auth is activated:** Verify Firebase ID tokens server-side with `firebase-admin` instead of trusting raw `Bearer` prefixes or `x-user-id`.

### 3.4 Python Flask ML Service (`ml-service/`) — Complete Source Import Audit

Every `.py` file in `ml-service/` was scanned for `import` / `from` statements:

| File | Role | Imported Third-Party Packages |
| --- | --- | --- |
| `main.py` | **Runtime (Flask entry)** | `flask`, `flask_cors`, `ee` (`earthengine-api`), `catboost`, `pandas`, `xgboost`, `joblib` |
| `agri_ndvi_backend.py` | **Runtime (GEE/NDVI)** | `ee`, **`geemap` (line 14 — imported, NEVER referenced in file or anywhere in `ml-service/`)**, `google.oauth2.service_account` (`google-auth`), `requests`, `numpy` |
| `agri_ml.py` | **Runtime (trend/issue)** | `catboost` (attempts to load missing `crop_model.cbm` + `model_meta.json`), `pandas`, `numpy` |
| `train_fertilizer_model.py` | Offline training | `pandas`, `numpy`, `sklearn`, `xgboost`, **`lightgbm` (line 6)**, `joblib` |
| `train_model.py` | Offline training | `pandas`, `numpy`, `catboost`, `sklearn` |
| `train_yield_model.py` | Offline training | `pandas`, `catboost` |
| `predict_fertilizer.py` | Offline CLI test | `pandas`, `xgboost`, `joblib` |
| `predict_yield.py` | Offline CLI test | `pandas`, `catboost` |
| `generate_analytics_data.py` | Offline script | `pandas` |
| `update_map.py` | Offline patch script | stdlib only (`re`, `os`) |

- **Dependency finding:**
  - `geemap` is imported on `agri_ndvi_backend.py:14` but **never called** anywhere. It pulls in Jupyter/IPython/ipywidgets/plotly/matplotlib/folium and adds **+59.7 MB RSS** at runtime. Keep or remove **only after your Phase 3 approval** (no source files changed in Phase 1).
  - `lightgbm` **IS used** in `train_fertilizer_model.py:6` (offline training), **NOT** at runtime. Best practice: keep `lightgbm` in `requirements-train.txt` and exclude it from runtime `requirements.txt`.
- **Clean single-process Windows memory benchmark (no Flask `debug=True` reloader):**
  - Run using `ml-service\.venv\Scripts\python.exe` (Python 3.11.8, NumPy 2.4.6, Pandas 3.1.2, scikit-learn 1.9.1, CatBoost 1.2.10, XGBoost 3.2.0, `earthengine-api` 1.7.57, `geemap` 0.37.2):

  | Benchmark Stage | Physical RSS (MB) | Windows Private Commit (MB)* | VMS (MB)* |
  | --- | ---: | ---: | ---: |
  | `0_python_baseline` | **17.3** | 9.4 | 9.4 |
  | `1_flask_requests_ee` | **59.7** | 49.6 | 49.6 |
  | `2_numpy_pandas_sklearn` | **159.0** | 839.9 | 839.9 |
  | `3_catboost_loaded_predicted` (`yield_pred: 27.44`) | **181.1** | 855.8 | 855.8 |
  | `4_xgb_loaded_predicted` (`fert_pred: Urea`) | **188.2** | 861.7 | 861.7 |
  | `5_with_geemap` | **247.9** | 919.5 | 919.5 |

  *\*On Windows, NumPy/SciPy/OpenBLAS reserve large virtual/private address arenas (~790 MB jump at stage 2) that are mostly not resident in physical RAM. Actual Linux cgroup memory under Render's **512 MB** limit **must still be tested in Docker** — Docker Desktop daemon was not running locally (`DOCKER_DAEMON_NOT_RUNNING`).*
- **Model files (top-level `ml-service/` total ~691 KB):**
  - `yield_catboost_model.cbm` (225.3 KB)
  - `fertilizer_xgb_model.json` (379.4 KB)
  - `le_crop.pkl` (582 B), `le_fert.pkl` (535 B), `le_soil.pkl` (512 B) — pickled with **`scikit-learn 1.8.0`** and **NumPy 2.x** (`numpy._core.multiarray`).
  - Missing files referenced by `agri_ml.py:12–13`: `crop_model.cbm`, `model_meta.json`.
- **Runtime filesystem write:** `agri_ndvi_backend.py:279–280` writes `problem_zones.geojson` to disk on every `/analyze` call. In production on Render's ephemeral disk, return the GeoJSON directly in the JSON response without relying on persistent disk files.
- **Additional runtime findings:**
  - `main.py:320` hardcodes `port=5001` and `debug=True`. Needs `gunicorn` reading `$PORT`.
  - `main.py:259–282` reloads CatBoost, XGBoost, and `.pkl` files on **every request**. Cache once per worker.
  - `main.py:21,118` define duplicate `@app.route("/health")`.
  - `server/routes.ts:418` sends `"Temperature"` while `Fertilizer Prediction.csv` uses `"Temparature"`.
  - `venv site-packages` size (with `geemap` + `lightgbm`): **1,154.4 MB**.

### 3.5 Database & TiDB Compatibility Audit (`shared/schema.ts`, `server/db.ts`, `server/storage.ts`)

All **17 tables** in `shared/schema.ts` and all queries in `server/storage.ts` were checked against official Drizzle ORM and TiDB Cloud documentation:

| Feature Used in Repo | Location | TiDB Cloud Starter Compatibility | Status |
| --- | --- | --- | :---: |
| `drizzle-orm/mysql2` + `mysql2` driver | `server/db.ts` | Officially supported by Drizzle docs for TiDB over TCP (`port 4000`, TLS required). | **PASS** *(once TLS enabled)* |
| TLS connection config | `server/db.ts:11–16` | **Missing** `ssl: { rejectUnauthorized: true }` (or `?ssl={"rejectUnauthorized":true}` in `DATABASE_URL`). | **FAIL** *(fix in Phase 3)* |
| `MEDIUMTEXT` columns | `problems.audioUrl`, `problems.imageUrl`, `solutions.audioUrl` | Supported type, **but TiDB enforces a default 6 MiB single-row size limit (`txn-entry-size-limit`)**, compared to MySQL's 16 MiB `MEDIUMTEXT` max. Any row whose combined columns exceed 6 MiB will fail insert/import! | **NEEDS TESTING** |
| `JSON` columns | `sessions.sess`, `crops.fieldBoundaries`, `predictions.factors` | Supported natively in TiDB; counts toward the 6 MiB single-row limit. | **PASS** *(subject to 6 MiB row cap)* |
| `FOREIGN KEY ... ON DELETE CASCADE` | 12 child tables | Supported by TiDB (adds cross-node validation overhead on writes). Disable/order FK checks cleanly during restore. | **PASS** |
| `ON DUPLICATE KEY UPDATE` | `server/storage.ts:135` (`upsertUser`) | `users` has **3 unique/PK keys** (`id`, `firebase_uid`, `email`). Official TiDB docs warn this behaves sequentially and can differ from MySQL if multiple unique keys collide in one statement. | **NEEDS TESTING** |
| Stored procedures, triggers, events, UDFs, `FULLTEXT`, `SPATIAL` | — | **None used** in `shared/schema.ts` or `server/storage.ts`. | **PASS** |
| Migrations directory (`./migrations`) | `drizzle.config.ts:7` | Directory **does not exist** on disk. Schema was pushed with `drizzle-kit push`. | **NEEDS TESTING** |
| Hardcoded local DB fallback | `server/db.ts:9`, `drizzle.config.ts:11` | Contains default local credentials (redacted). Must require `DATABASE_URL` in production. | **FAIL** *(fix in Phase 3)* |

### 3.6 Environment Variables Verified in Code

| Variable | Layer | Required | Status |
| --- | --- | --- | --- |
| `DATABASE_URL` | Node.js / Drizzle | Yes | Must include TiDB TLS params (`?ssl={"rejectUnauthorized":true}`). |
| `PORT` | Node.js & Python ML | Yes (host-injected) | Read by Express; **not** currently read by `ml-service/main.py`. |
| `NODE_ENV` | Node.js | Yes (`production`) | Must remove `x-local-dev-user` bypass. |
| `ML_SERVICE_URL` | Node.js | Yes | Server-side only; never exposed to frontend. |
| `SESSION_SECRET` | Node.js | Yes (once sessions wired) | Not currently read in code. |
| `GEMINI_API_KEY` | Node.js | Optional | Server-side only; stop sending via `/api/settings/keys`. |
| `WEATHER_API_KEY` | Node.js | Optional | Falls back to mock weather if missing. |
| `GOV_API_KEY` | Node.js | Optional | Market prices API (currently falls back to `api-keys.json`). |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | Node.js | Optional | SID/Token currently hardcoded — must move to env vars & rotate. |
| `GEE_CREDENTIALS_JSON` | Python ML | Yes (live NDVI) | Must use a **newly generated** service-account key (old key compromised). |
| `GEE_PROJECT_ID` | Python ML | Optional | Replaces hardcoded `'agri-ndvi-project-492408'` fallback. |
| `VITE_API_BASE_URL` | Frontend (build-time) | Yes (if cross-origin) | Public backend HTTPS URL **only** — no secrets. |
| `FRONTEND_ORIGIN` | Node.js (CORS) | Yes (if cross-origin) | Allowed Cloudflare Pages origin(s) for CORS. |

---

## 4. Hygiene Notes

- `.gitignore` excludes `.env`, `api-keys.json`, `gee-key.json`, `sqlite.db`, `venv/`, `env/`, **but does NOT exclude `.venv/`**. Add `.venv/` before pushing.
- `sqlite.db` (69 KB) exists in repo root (unused legacy artifact).
- No application source files were modified, and no cloud or Railway resources were created, altered, or deleted.
