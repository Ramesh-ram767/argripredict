# HarvestMind (AgriPredict) — Railway MySQL Recovery & TiDB Migration Procedure

**Status:** **NEEDS TESTING** (Preparation only — no Railway or TiDB operations have been executed yet.)  
**Golden Rule:** **DO NOT delete, reset, overwrite, or abandon the existing Railway project or MySQL volume.** Complete recovery and verified SQL backup *before* touching any target database.

---

## 1. Safety Principles

- Treat the stopped Railway MySQL volume as the **source of truth** for existing farmer accounts, crops, predictions, marketplace listings, problems/solutions, and PMFBY applications.
- Keep Railway resources untouched until:
  1. A full SQL dump is downloaded locally.
  2. Backup integrity and record counts are verified.
  3. TiDB import is completed and record counts match 100%.
  4. Production app reads/writes against TiDB are verified.
- Never paste database passwords or connection strings into git, docs, or chat logs.

---

## 2. Step-by-Step Recovery & Migration Checklist

### Step 1 — Inspect & Recover the Original Railway MySQL Service
1. Open the **Railway Dashboard** → locate the existing **HarvestMind / AgriPredict** project → select the **MySQL service**.
2. Record (privately, outside git):
   - Service status (`Paused` / `Stopped` / `Removed`).
   - Whether the **persistent Volume** is still attached and shows non-zero used disk size.
   - Database name, username, password, and port from the **Variables** tab (`MYSQL_PUBLIC_URL`, `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLDATABASE`).
   - Check the **Backups** tab for any existing automated volume snapshots.
3. **Attempt recovery paths in order (strictly zero-cost first):**
   - **Path A (TCP Proxy, ₹0):** Check **Settings → Networking → Public Networking / TCP Proxy**. If a public TCP proxy endpoint is already active and reachable (note: stopped services normally won't accept connections, so test quickly with `mysqldump` below), export directly.
   - **Path B (Railway CLI check, ₹0):**
     ```powershell
     npm i -g @railway/cli
     railway login
     railway link
     railway status
     ```
     Confirm project/volume status and check if logs or variables are accessible.
   - **Path C (If service refuses to start due to exhausted free allowance):**
     - Railway locks stopped services when free/trial limits are exhausted until funds/plan are added.
     - **STOP and decide consciously** before spending any money: upgrading temporarily (e.g., Railway Hobby / credit) to wake the volume, immediately run `mysqldump`, verify backup, then cancel/downgrade if desired. **I will NOT initiate any paid upgrade without your explicit approval.**
   - **Path D (If volume is confirmed deleted/expired by Railway):**
     - Clearly document which tables/records were unrecoverable.
     - Check whether any local backup exists (e.g., `*.sql` exports on your machine; note `sqlite.db` in repo root is a 69 KB legacy SQLite artifact — inspect it read-only before assuming it has current data).
     - Never fabricate or silently pretend old records were migrated.

### Step 2 — Export Full SQL Backup (`mysqldump`)
Once the Railway MySQL endpoint is reachable (replace placeholders locally, never commit the `.sql` file):

```powershell
mkdir backups
mysqldump `
  --host=<RAILWAY_PROXY_HOST> `
  --port=<RAILWAY_PROXY_PORT> `
  --user=<RAILWAY_USER> `
  --password `
  --single-transaction `
  --routines `
  --triggers `
  --set-gtid-purged=OFF `
  --default-character-set=utf8mb4 `
  --hex-blob `
  <RAILWAY_DB_NAME> > backups\harvestmind_railway_backup.sql
```

*(Note: also capture row counts directly from Railway BEFORE exporting or immediately after, while connected read-only — see Step 7 query below.)*

### Step 3 — Verify Backup Integrity & TiDB Compatibility **Before** Import
1. **File sanity & checksum:**
   ```powershell
   Get-Item backups\harvestmind_railway_backup.sql | Select-Object Name,Length,LastWriteTime
   Get-FileHash backups\harvestmind_railway_backup.sql -Algorithm SHA256
   ```
   Confirm the file is non-empty, ends cleanly (e.g., `-- Dump completed on ...`), and store an offline copy outside the git repo.
2. **Verify table definitions present in dump:**
   ```powershell
   Select-String -Path backups\harvestmind_railway_backup.sql -Pattern "^CREATE TABLE"
   ```
   Compare against all 17 expected tables in `shared/schema.ts`:
   `sessions`, `users`, `crops`, `predictions`, `recommendations`, `chats`, `weather`, `iot_data`, `problems`, `solutions`, `messages`, `healthy_crop_data`, `crop_listings`, `agri_tools`, `animal_listings`, `ff_seeds`, `pmfby_applications`.
3. **Check for TiDB-unsupported constructs** (triggers, stored procedures, events, UDFs, `FULLTEXT`, `SPATIAL`):
   ```powershell
   Select-String -Path backups\harvestmind_railway_backup.sql -Pattern "CREATE TRIGGER|CREATE PROCEDURE|CREATE FUNCTION|CREATE EVENT|FULLTEXT|SPATIAL"
   ```
4. **CRITICAL — Check `MEDIUMTEXT` / total row sizes against TiDB's 6 MiB limit:**
   Run read-only against the source Railway DB (or a temporary local MySQL restore):
   ```sql
   SELECT 'problems' AS tbl,
          COUNT(*) AS row_count,
          MAX(COALESCE(LENGTH(audio_url),0) + COALESCE(LENGTH(image_url),0) + COALESCE(LENGTH(description),0)) AS max_row_bytes
   FROM problems
   UNION ALL
   SELECT 'solutions',
          COUNT(*),
          MAX(COALESCE(LENGTH(audio_url),0) + COALESCE(LENGTH(solution_text),0))
   FROM solutions;
   ```
   - **PASS threshold:** `max_row_bytes < 5,500,000` (safe margin under TiDB's 6 MiB `txn-entry-size-limit`).
   - **If any row ≥ 6 MiB:** Do **not** blindly import; that row will fail on TiDB and must be extracted/compressed/moved to external storage before migration.
5. **Test-restore into a local disposable MySQL database first** (optional but strongly recommended using your local `MySQL80` into a separate DB name like `agripredict_verify` — never overwrite `agripredict`!).

### Step 4 — Provision Target Database (TiDB Cloud Starter — No Credit Card)
1. Sign up at TiDB Cloud (no credit card required for up to 5 free Starter instances).
2. Create **1 TiDB Cloud Starter** instance:
   - Per-instance free quota: **5 GiB row storage**, **5 GiB columnar storage**, **50M RUs/month**.
   - Select the region closest to your Render backend region to minimize query latency and RU overhead.
3. **Do NOT add a credit card or raise the spending limit** (guarantees throttling/connection denial instead of accidental billing if quotas are hit).
4. Copy the TLS connection string from **Connect → Node.js / Drizzle**:
   ```env
   DATABASE_URL="mysql://<USER>:<PASSWORD>@<HOST>:4000/<DB>?ssl={\"rejectUnauthorized\":true}"
   ```
   *(Store in Render backend env vars only — never in frontend `VITE_*` or git.)*

### Step 5 — Schema Migration (Inspect First, No Blind Auto-Push)
1. Point `DATABASE_URL` in your local terminal session (do not overwrite `.env` permanently) to the **new empty TiDB instance**.
2. Create schema using one of:
   - **Preferred when importing full Railway dump:** let the reviewed `CREATE TABLE` statements from `harvestmind_railway_backup.sql` create the exact tables **so existing columns/types match 100%**, OR
   - **Schema-first via Drizzle** (if dump was exported with `--no-create-info` data-only):
     ```powershell
     npx drizzle-kit generate   # creates ./migrations baseline
     npx drizzle-kit push       # inspect SQL diff carefully before confirming!
     ```
3. **Never** run `drizzle-kit push` inside `npm start` on Render.

### Step 6 — Data Import Into TiDB Cloud Starter
```powershell
mysql `
  --host=<TIDB_HOST> `
  --port=4000 `
  --user=<TIDB_USER> `
  --password `
  --ssl-mode=REQUIRED `
  --default-character-set=utf8mb4 `
  <TIDB_DB_NAME> < backups\harvestmind_railway_backup.sql
```
*(If foreign-key insertion ordering causes errors, prepend `SET FOREIGN_KEY_CHECKS=0;` and append `SET FOREIGN_KEY_CHECKS=1;` on a **copy** of the backup file — keep the original `harvestmind_railway_backup.sql` untouched!)*

### Step 7 — Record-Count & Data Integrity Verification
Run this exact query on **both** Railway (source) and TiDB (target), and compare side-by-side:

```sql
SELECT 'sessions' AS tbl, COUNT(*) AS cnt FROM sessions
UNION ALL SELECT 'users', COUNT(*) FROM users
UNION ALL SELECT 'crops', COUNT(*) FROM crops
UNION ALL SELECT 'predictions', COUNT(*) FROM predictions
UNION ALL SELECT 'recommendations', COUNT(*) FROM recommendations
UNION ALL SELECT 'chats', COUNT(*) FROM chats
UNION ALL SELECT 'weather', COUNT(*) FROM weather
UNION ALL SELECT 'iot_data', COUNT(*) FROM iot_data
UNION ALL SELECT 'problems', COUNT(*) FROM problems
UNION ALL SELECT 'solutions', COUNT(*) FROM solutions
UNION ALL SELECT 'messages', COUNT(*) FROM messages
UNION ALL SELECT 'healthy_crop_data', COUNT(*) FROM healthy_crop_data
UNION ALL SELECT 'crop_listings', COUNT(*) FROM crop_listings
UNION ALL SELECT 'agri_tools', COUNT(*) FROM agri_tools
UNION ALL SELECT 'animal_listings', COUNT(*) FROM animal_listings
UNION ALL SELECT 'ff_seeds', COUNT(*) FROM ff_seeds
UNION ALL SELECT 'pmfby_applications', COUNT(*) FROM pmfby_applications;
```

- **PASS criteria:** Every table's count on TiDB matches Railway **100%**, spot-checked user/crop/prediction/marketplace rows match identically, and foreign-key relationships resolve properly.
- **If any discrepancy occurs:** Do **not** cut over production traffic or declare migration successful. Investigate error output, fix, and re-run against a clean target DB.

### Step 8 — Application Connection & Compatibility Testing Against TiDB
Verify (in Phase 5/7):
1. TLS handshake succeeds from Render Node.js backend via `mysql2` pool (`ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }`).
2. `upsertUser` (`ON DUPLICATE KEY UPDATE` on `users` with 3 unique/PK keys: `id`, `firebase_uid`, `email`) works correctly on both insert and conflict update cases without unexpected row overwrites.
3. CRUD smoke test across `crops`, `predictions`, `problems` (including base64 media < 6 MiB), `marketplace`, `pmfby_applications`, and persistent `sessions`.
4. Existing farmer accounts can log in cleanly (note: verify password-hash migration strategy preserves existing logins before altering `users`!).

### Step 9 — Rollback Instructions
- Because **Railway is kept untouched** during migration, rollback before decommissioning Railway is immediate:
  1. Restore `DATABASE_URL` on Render back to the previous MySQL instance (if online) or to a verified restore target.
  2. Re-run `backups\harvestmind_railway_backup.sql` (SHA256-verified) into a clean MySQL/TiDB instance if TiDB data becomes corrupted.
  3. Keep `backups\harvestmind_railway_backup.sql` encrypted offline (e.g., password-protected archive) and never commit it to Git.
  4. **Never delete the Railway project/volume** until TiDB has been stable in production for at least 30 days and you have automated recurring backups configured.

---

## 3. Component Status

| Step | Status | Notes |
| --- | :---: | --- |
| Railway volume inspection & export | **NEEDS TESTING** | Requires your Railway dashboard/CLI check. |
| TiDB `MEDIUMTEXT` 6 MiB row-size audit | **NEEDS TESTING** | Run Step 3 query once backup is accessible. |
| `drizzle-kit generate` baseline (`./migrations`) | **NEEDS TESTING** | Folder does not exist yet. |
| TiDB TLS `mysql2` connection (`server/db.ts`) | **FAIL** *(not yet patched)* | Will add in Phase 3 after approval. |
| `users` `ON DUPLICATE KEY UPDATE` compatibility | **NEEDS TESTING** | Test directly against TiDB in Phase 5. |
| Full record-count verification | **NEEDS TESTING** | Pending Steps 2–7. |
