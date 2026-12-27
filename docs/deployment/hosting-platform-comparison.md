# HarvestMind (AgriPredict) — Hosting Platform Comparison (Verified Official Docs)

**Evaluation Date:** 2026-12-27  
**Strict Target:** ₹0 hosting cost, no credit card, no mandatory billing account, no paid trial.

> **Free Deployment ≠ Guaranteed Zero-Cost Operation.**
> Providers reserve the right to alter free quotas, billing policies, or retirement timelines (e.g., Aiven retired free MySQL in late 2026; Hugging Face gated new Docker Spaces behind PRO). In addition, **if a credit card is ever saved to a workspace (e.g., Render), overages beyond free quotas are billed automatically.** Zero-dollar protection relies on keeping **no payment method on file** and accepting service suspension/throttling when quotas are exhausted.

*(Unverified providers such as SnapDeploy have been **removed** from this comparison because current official limits/billing documentation was not directly verified.)*

---

## 1. Provider Evaluation Matrix

### 1.1 React + Vite Frontend Hosting

| Provider | Card Required? | Mandatory Billing? | Verified Free Tier Limits (Official Docs) | Exhaustion / Sleep Behavior | Component Status |
| --- | :---: | :---: | --- | --- | :---: |
| **Cloudflare Pages** *(Recommended)* | **No** | **No** | **Unlimited** static bandwidth & static requests; **500 builds/month**; **1 concurrent build**; **20 min** build timeout; **20,000 files/deployment**; **25 MiB max per file**.<br>*(Pages Functions/SSR use Workers Free: **100,000 req/day**, **10 ms CPU/req**.)* | Static assets never sleep. Functions hit daily cap until UTC reset. | **PASS** *(once `client/src/` source confirmed)* |
| **Vercel (Hobby)** | **No** | **No** | 100 GB Fast Data Transfer/mo; 10 GB Fast Origin Transfer/mo; 1M CDN req/mo; 1M function invocations/mo; 4 CPU-hrs; 360 GB-hrs; 300s max duration; 100 deploys/day; 1 hr log retention. **Strictly non-commercial personal use.** | Hard stop/pause until 30-day cycle resets. | **PASS** *(personal/non-commercial only)* |
| **Netlify (Free)** | **No** | **No** | **300 shared credits/mo** (20 credits/GB ≈ 15 GB max if spent solely on bandwidth; 15 credits/prod deploy; 2 credits/10k req; 10 credits/GB-hr compute). | Hard stop: site unavailable until monthly reset. | **NEEDS TESTING** *(tight shared credit pool)* |
| **Hugging Face Static Spaces** | No | No | Free static HTML/JS/CSS hosting. | Static only; not optimized for Vite SPA routing/API configs. | **FAIL** *(poor fit vs CF Pages)* |

#### Cloudflare Pages Configuration for React + Vite (Preserving Existing Toolchain)
- **Build command:** `npm run build` *(Wait: verify `client/src/` before triggering a rebuild — `vite.config.ts` has `emptyOutDir: true`!)*
- **Build output directory:** `dist/client` (matches `vite.config.ts:33`)
- **SPA fallback rule** (create `client/public/_redirects` in Phase 3 so Vite copies it to `dist/client/_redirects`):
  ```text
  /* /index.html 200
  ```
- **Backend API URL:** Set public env var `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com` (never put any secrets in `VITE_*`!).
- **API communication strategy:** Direct HTTPS from browser to Render backend with an explicit CORS allowlist (`FRONTEND_ORIGIN`) rather than Cloudflare Pages Functions proxying, because Pages Functions impose a **10 ms CPU/req** limit and **100k req/day** cap that are poorly suited to `50mb` JSON bodies and 60s Render cold starts.

---

### 1.2 Node.js + Express Backend (`server/`)

| Provider | Card Required? | Mandatory Billing? | Verified Free Tier Limits (Official Docs) | Sleep / Overage Billing Behavior | Component Status |
| --- | :---: | :---: | --- | --- | :---: |
| **Render (Free Web Service)** *(Recommended)* | **No** | **No** | **512 MB RAM**; **<1 CPU (~0.1 CPU)**; ephemeral disk; **750 free instance hours/month per workspace** *(shared across ALL free web services)*; **5 GB included outbound bandwidth/month** on Hobby workspace. | Sleeps after **15 min inactivity**; **~1 min wake-up**. Sleeping services do **NOT** consume free hours.<br>**IMPORTANT BILLING POLICY:**<br>• **With card on file:** Bandwidth above 5 GB **IS billed at $0.15/GB**.<br>• **Without card on file:** Free services are **suspended** for the remainder of the month when 5 GB or 750 hrs are exhausted. | **PASS** *(after Phase 3 security/TLS/CORS fixes)* |
| **Vercel (Serverless Functions)** | No | No | 1M invocations/mo, 4 CPU-hrs/mo, 300s max duration, non-commercial Hobby ToS. | Hard pause on limit. | **FAIL** *(requires rewriting Express + breaks `50mb` body limit)* |
| **Cloudflare Workers** | No | No | 100k req/day, 10 ms CPU/req. | Hard daily cap. | **FAIL** *(incompatible with Express/`mysql2`/`50mb` bodies)* |
| **Koyeb (Free)** | Restricted / often requires card verification | Verification gates on new signups | Previously 512 MB RAM, 0.1 vCPU. | Scales to zero. | **FAIL** *(does not guarantee no-card signup)* |

---

### 1.3 Python Flask ML + GEE Service (`ml-service/`)

| Provider | Card Required? | Mandatory Billing? | Verified Free Tier Limits (Official Docs) | Sleep / Compatibility Notes | Component Status |
| --- | :---: | :---: | --- | --- | :---: |
| **Render (Free Web Service)** *(Recommended — conditional on 512 MB Linux test)* | **No** | **No** | **512 MB RAM**; **<1 CPU (~0.1 CPU)**; ephemeral disk; **shares workspace's 750 free hrs/mo & 5 GB/mo bandwidth** with the Node.js backend. Supports Docker & Python (`pip`), unrestricted outbound HTTPS (GEE, Open-Meteo). | Sleeps after **15 min inactivity**; **~1 min wake-up**. OOM-kills if RSS > 512 MB. **Clean Windows RSS = 188.2 MB** without `geemap` (**247.9 MB** with `geemap`), **but Linux 512 MB cgroup test still pending.** | **NEEDS TESTING** |
| **Hugging Face Spaces (Docker / Gradio)** | No (account) | **YES — PRO ($9/mo) required for NEW Docker & standard Gradio Spaces** | CPU Basic hardware (2 vCPU / 16 GB RAM) sleeps after 48 hrs. *(Free personal accounts can still create Static Spaces and up to 2 ZeroGPU Gradio Spaces, NOT general Docker Flask containers.)* | Blocked for new free accounts. | **FAIL** *(requires paid PRO plan for new Docker Spaces)* |
| **PythonAnywhere (Free)** | No | No | No Docker; 1 free web app; low CPU/RAM; **outbound internet restricted to allowlist**; manual renewal every 3 months. | Blocks un-allowlisted external APIs (risk to GEE / Open-Meteo). | **FAIL** *(no Docker + outbound allowlist)* |
| **Google Cloud Run / Oracle Cloud / Fly.io** | **Yes** | **Yes** (mandatory card / billing account) | Higher RAM options exist on always-free quotas. | Requires payment method on file. | **FAIL** *(violates strict no-card / no-billing rule)* |

---

### 1.4 MySQL Database

| Provider | Card Required? | Mandatory Billing? | Verified Free Tier Limits (Official Docs) | Exhaustion / Compatibility Notes | Component Status |
| --- | :---: | :---: | --- | --- | :---: |
| **TiDB Cloud Starter** *(formerly Serverless — Recommended)* | **No** | **No** | **MySQL-compatible** (TCP port 4000, **TLS required**).<br>• **Per-instance free quota:** **5 GiB row storage** + **5 GiB columnar storage** + **50 million Request Units (RUs)/month**.<br>• **Organization-wide free quota:** Up to **5 free instances** → pooled max **25 GiB row** + **25 GiB columnar** + **250M RUs/month**.<br>• Adding more than 5 instances or raising spending limit requires a credit card. | **No 30-day expiry.** If quota hit without a card: **new connections denied** and **existing connections throttled** until next calendar month.<br>Compat caveats: **6 MiB max single-row size** (`txn-entry-size-limit`), `ON DUPLICATE KEY UPDATE` with multiple unique keys, no stored procs/triggers/UDFs/events. | **NEEDS TESTING** *(best no-card MySQL-compatible option)* |
| **Aiven MySQL** | **Yes** | **Yes ($5/mo Developer)** | **Free MySQL tier retired in late 2026.** (Only PostgreSQL/OpenSearch/Valkey have free plans.) | Paid plan required for MySQL. | **FAIL** *(no longer free)* |
| **Supabase (Free)** | No | No | **PostgreSQL only** (500 MB DB, 1 GB storage, 5 GB egress/mo, 2 active projects). | Pauses after **7 days** of inactivity (data kept, manual resume). Wrong engine (requires rewriting Drizzle MySQL → PG). | **FAIL** *(PostgreSQL only, not MySQL)* |
| **Render Postgres (Free)** | No | No | **PostgreSQL only**, 1 GB storage, 256 MB RAM. | **Expires after 30 days** (+14-day grace, then deleted). | **FAIL** *(expires + PostgreSQL only)* |
| **Filess.io (Free)** | No | No | True MySQL, 2 DBs, **10 MB/DB**, 5 connections, weekly backups. | Deleted after 30 days idle. 10 MB too small for `MEDIUMTEXT` media. | **FAIL** *(10 MB too small)* |
| **Clever Cloud (DEV MySQL)** | No (basic) | No | True MySQL, **~10 MB** dev cap. | Too small for app data + media. | **FAIL** *(~10 MB too small)* |
| **FreeSQLDatabase / db4free** | No | No | Small/ad-supported or explicit **testing-only** sandbox. | Unreliable / risk of data loss. | **FAIL** *(not for farmer data)* |

---

## 2. Recommended Architecture & Quota Math

| Layer | Platform | Card / Billing | Key Status |
| --- | --- | :---: | :---: |
| **Frontend (React + Vite)** | **Cloudflare Pages** (`dist/client`, `_redirects`) | None | **NEEDS TESTING** *(confirm `client/src/` first)* |
| **Backend (Node.js + Express)** | **Render Free Web Service** (512 MB, 15m sleep) | None *(keep NO card on file!)* | **FAIL** *(until Phase 3 fixes)* |
| **ML + GEE Service (Python Flask)** | **Render Free Web Service** (512 MB, 15m sleep, Gunicorn) | None *(same Render workspace)* | **NEEDS TESTING** *(512 MB Linux cgroup test)* |
| **Database (MySQL-compatible)** | **TiDB Cloud Starter** (5 GiB row, 50M RUs/mo per instance) | None | **NEEDS TESTING** *(Railway backup first + TLS + 6 MiB check)* |

### Render Shared Free Hours Reality Check
- Workspace pool = **750 free instance hours/calendar month**, shared across **both** the Node.js service and Python ML service.
- A 31-day month has **744 hours**.
  - Keeping **both** awake 24/7 (e.g., via uptime pingers) would consume **1,488 hrs/mo** → **both services suspend mid-month (~day 15)**.
  - With natural **15-minute idle sleep**, sleeping services consume **0 hours**, so light-to-moderate usage stays well under 750 hrs/mo.
- **Cold-start UX:** If both services are sleeping when a user opens an NDVI analysis page, worst-case wake-up is ~1 minute (Node) + ~1 minute (Python) if woken sequentially.

---

## 3. Final Decision: Does This Architecture Strictly Meet Your Requirements?

| Requirement | Met? | Honest Explanation |
| --- | :---: | --- |
| **₹0 hosting cost** | **CONDITIONAL YES** | Possible on free tiers **only** while traffic stays within Render (750 shared hrs/mo, 5 GB egress/mo), TiDB Starter (5 GiB row, 50M RUs/mo/instance), and Cloudflare Pages (unlimited static, 500 builds/mo). **Not guaranteed permanently zero-cost** if providers change free tiers or you exceed quotas. |
| **No credit card** | **YES** | Cloudflare Pages, Render Free, and TiDB Cloud Starter (up to 5 free instances) do **not** require a credit card. **Critical:** Do **NOT** attach a card to Render, or >5 GB bandwidth incurs $0.15/GB charges. |
| **No mandatory billing account** | **YES** | None of the 3 chosen platforms require a paid billing account for the free tiers described above. |
| **No paid trial** | **YES** | None rely on a time-limited trial (unlike Render Postgres's 30-day expiry or Railway's exhausted trial). |

### Remaining Limitations You Must Accept Before Approval
1. **Sleep & Cold Starts:** Render Free services sleep after **15 min idle** with **~1 min wake-up**.
2. **Shared 750 Hours:** Both Node.js and Python ML share one workspace's 750 hrs/mo — no 24/7 keep-alive pingers allowed.
3. **5 GB/mo Render Bandwidth Cap:** Dynamic API responses (especially `50mb` payloads / base64 audio & images) count toward Render's 5 GB/mo outbound bandwidth. Hitting it suspends both backend services until next month (without a card).
4. **512 MB RAM Risk on ML Service:** Windows RSS is **188.2 MB** without `geemap` (**247.9 MB** with `geemap`), which looks promising, **but** peak Linux cgroup RSS under live CatBoost/XGBoost/GEE requests has **NOT** yet been tested. If it exceeds 512 MB on Linux, no verified no-card host offers more free RAM for Docker/Flask.
5. **TiDB Row Limit (6 MiB) & Quirks:** Large base64 `MEDIUMTEXT` rows (>6 MiB) will fail on TiDB; `users` `ON DUPLICATE KEY UPDATE` needs testing; TiDB is MySQL-compatible rather than official Oracle MySQL.
6. **React Source Verification:** `client/src/` currently contains empty directories on disk while `dist/client/` holds a pre-built React + Vite bundle; confirm your React source location before running `vite build` on Cloudflare Pages.
7. **Railway Data Recovery Dependency:** Recovering your existing MySQL data from the stopped Railway service may require Railway TCP proxy / CLI access or a temporary manual upgrade decision (do **not** assume recovery works until Phase 2 checks are completed).
8. **External API Quotas:** Gemini, OpenWeather, Data.gov.in, Twilio, and Google Earth Engine have their own usage/billing/non-commercial limits outside hosting. *(Note: Twilio SMS/Voice is not free at production scale.)*
9. **No Guarantees of Permanence:** Any provider may deprecate or restrict its free tier in the future.
