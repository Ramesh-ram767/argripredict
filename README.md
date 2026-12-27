# HarvestMind (AgriPredict)

HarvestMind is a full-stack precision agriculture platform combining crop yield prediction (**CatBoost**), fertilizer recommendation (**XGBoost**), satellite NDVI crop-health analysis (**Google Earth Engine**), multilingual AI advisory (**Gemini**), marketplace listings, and PMFBY insurance tracking.

> **⚠️ Current Deployment Status: BLOCKED / NOT YET DEPLOYED**  
> This repository snapshot is a clean staging copy prepared without legacy Git history. **Do not deploy or publish publicly** until the security remediation items listed in `docs/deployment/security-remediation-report.md` are resolved (hardcoded credentials removed & rotated, production auth bypass fixed, session store implemented, and React `client/src/` source recovery confirmed).

---

## Architecture

```text
Frontend (Cloudflare Pages — React + Vite toolchain; client/src recovery pending)
   │  HTTPS + CORS (VITE_API_BASE_URL — no secrets in frontend)
   ▼
Node.js + Express API Gateway (Render Free Web Service, process.env.PORT)
   ├── REST API, Auth & Persistent Session Store (express_sessions)
   ├── Drizzle ORM + mysql2 over TLS (shared/schema.ts)
   ├── External APIs: Gemini, OpenWeather, Data.gov.in, Twilio
   └── ML Proxy (ML_SERVICE_URL)
          ▼
Python Flask ML & Satellite Service (ml-service/main.py)
   ├── CatBoost Yield Model (yield_catboost_model.cbm)
   ├── XGBoost Fertilizer Model (fertilizer_xgb_model.json + .pkl encoders)
   ├── Google Earth Engine Sentinel-2 NDVI Analysis
   └── Open-Meteo Archive Weather Timeseries
          ▼
MySQL / TiDB Cloud Starter (TLS required; Railway recovery pending)
```

## Tech Stack

- **Frontend:** React 18, Vite 5.4, Tailwind CSS, Wouter, React Query, Leaflet (`client/`, `vite.config.ts`)
- **Backend:** Node.js (v22 verified), Express 4, TypeScript, Drizzle ORM, `mysql2` (`server/`)
- **ML / Satellite:** Python 3.11, Flask, Gunicorn, CatBoost, XGBoost, scikit-learn, Pandas, NumPy, `earthengine-api` (`ml-service/`)
- **Database:** MySQL / TiDB Cloud Starter (MySQL-compatible, TLS required)

## Folder Structure

```text
.
├── client/          # Frontend assets, HTML pages, JS/CSS, and client/src/
├── server/          # Express API gateway, Drizzle DB pool, auth, ML proxy
├── shared/          # Drizzle MySQL schema (shared/schema.ts)
├── ml-service/      # Flask ML service, trained models, datasets, requirements
├── docs/deployment/ # Architecture audit, security design, recovery & migration plans
├── .env.example     # Backend environment variable template
└── ml-service/.env.example
```

## Local Setup

### 1. Environment Variables
Copy the example templates and fill them locally (**never commit `.env`**):
```powershell
Copy-Item .env.example .env
Copy-Item ml-service\.env.example ml-service\.env
```

### 2. Database Setup
Ensure MySQL is running and `DATABASE_URL` in `.env` points to your local database, then push schema carefully:
```powershell
npm run db:push
```

### 3. Node.js Backend Startup
```powershell
npm install
npm run dev
# Health check: http://localhost:5000/health
```

### 4. Python ML Service Startup
```powershell
python -m venv ml-service\.venv
ml-service\.venv\Scripts\python.exe -m pip install -r ml-service\requirements.txt
ml-service\.venv\Scripts\python.exe ml-service\main.py
# Health check: http://127.0.0.1:5001/health
```

### 5. Frontend Startup
Currently, Express serves `client/` on `http://localhost:5000`. React/Vite configuration is preserved in `vite.config.ts` (`outDir: "dist/client"`). See `docs/deployment/react-source-recovery-report.md` before running `npm run build`.

## Required Environment Variables

See `.env.example` and `ml-service/.env.example` for the full list:
- **Backend:** `NODE_ENV`, `PORT`, `DATABASE_URL`, `SESSION_SECRET`, `FRONTEND_ORIGIN`, `ML_SERVICE_URL`, `GEMINI_API_KEY`, `WEATHER_API_KEY`, `GOV_API_KEY`, `NASA_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
- **ML Service:** `PORT`, `GEE_CREDENTIALS_JSON`, `GEE_PROJECT_ID`, `OPENBLAS_NUM_THREADS`, `OMP_NUM_THREADS`
- **Frontend (public only):** `VITE_API_BASE_URL`

## Known Limitations & Blockers

1. **Unresolved hardcoded credentials** exist in `server/routes.ts` (Twilio & admin login) and default local DB fallback URIs in `server/db.ts` / `drizzle.config.ts` — must be removed and rotated before pushing publicly.
2. **Authentication overhaul pending:** `x-local-dev-user` production bypass, plaintext password storage in `users.profile_image_url`, and missing persistent `express_sessions` store must be remediated per `docs/deployment/security-design.md`.
3. **Cross-site cookies (`*.pages.dev` → `*.onrender.com`):** Safari ITP blocks third-party cookies by default without a custom domain.
4. **Render Free tier limits:** 512 MB RAM (Linux cgroup test for ML service pending), 15-min sleep (~1 min wake-up), 750 shared hrs/mo, 5 GB/mo egress. Never add a credit card if you want strict hard-stop zero billing.
5. **TiDB Cloud Starter limits:** 5 GiB row storage / 50M RUs/mo per instance; 6 MiB single-row limit (`MEDIUMTEXT` media).
6. **React source recovery pending:** Original 72 Replit React files live in the legacy repo's commit `e2fb336`; the newer `dist/client/` bundle source was not present in the original Git history.
