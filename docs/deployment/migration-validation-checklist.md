# HarvestMind — Phase 2B Migration Validation Checklist

**Date:** 2026-12-27  
**Legend:** **VERIFIED** = directly checked on disk/local DB | **NEEDS TESTING** = must run during recovery/migration/staging | **UNKNOWN** = depends on stopped Railway DB (not yet accessible)

---

## 1. Pre-Migration Gates (ALL Must Pass Before Any TiDB Import)

- [ ] **UNKNOWN** — Original Railway MySQL service status, volume attachment, and backup availability confirmed.
- [ ] **UNKNOWN** — Full Railway SQL dump exported (`backups\harvestmind_railway_backup.sql`) and encrypted offline copy stored outside Git.
- [ ] **UNKNOWN** — SHA256 checksum recorded and dump ends with `-- Dump completed on ...`.
- [ ] **UNKNOWN** — Dump restored cleanly into a **disposable local MySQL database** (`agripredict_staging_audit`, never overwriting `agripredict`).
- [ ] **UNKNOWN** — Railway `SHOW TRIGGERS`, `SHOW EVENTS`, `SHOW PROCEDURE STATUS`, `SHOW FUNCTION STATUS` all return `0` *(local DB: **VERIFIED = 0**)*.
- [ ] **UNKNOWN** — Railway `MEDIUMTEXT` max combined row bytes audited (`problems.audio_url + image_url + description`, `solutions.audio_url + solution_text`): **must be < 5,500,000 bytes** *(local DB: **VERIFIED** — `problems` max `200,027 B`, `solutions` max `24 B`)*.
- [ ] **UNKNOWN** — Confirm no unexpected extra tables in Railway dump *(local DB had 6 unrelated tables: `branch`, `branch_supplier`, `client`, `employe`, `studentinfo`, `works_with` — **VERIFIED excluded**)*.
- [ ] **NEEDS TESTING** — All compromised/hardcoded credentials rotated (GEE, Twilio, Gemini, OpenWeather, Data.gov.in, NASA, Admin password, DB password, `SESSION_SECRET`).
- [ ] **NEEDS TESTING** — React source decision resolved (`e2fb336` vs newer `dist/client/` source) without overwriting `dist/client/`.
- [ ] **NEEDS TESTING** — Python ML container tested under Linux `--memory=512m --memory-swap=512m` (Docker daemon currently stopped locally).

---

## 2. Schema & TiDB Compatibility Checks

- [ ] **VERIFIED** — Node.js version (`v22.17.0`) supports `AbortSignal.timeout` and `crypto.scrypt`.
- [ ] **VERIFIED** — Legacy `sessions` table is incompatible with `express-mysql-session` (`timestamp` vs `int unsigned`).
- [ ] **NEEDS TESTING** — New `express_sessions` table created cleanly on TiDB Cloud Starter with `createDatabaseTable: false`.
- [ ] **NEEDS TESTING** — `mysql2` pool connects to TiDB Cloud Starter over **TLS 1.2+** (`ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }`).
- [ ] **NEEDS TESTING** — Collation compatibility verified (`utf8mb4_0900_ai_ci` from local MySQL 8 vs TiDB Starter `utf8mb4_unicode_ci` / `utf8mb4_bin`).
- [ ] **NEEDS TESTING** — `JSON` columns (`crops.field_boundaries`, `predictions.factors`) round-trip identically on TiDB.
- [ ] **NEEDS TESTING** — Foreign keys (`ON DELETE SET NULL` for historical `user_id`/`guider_id`, `ON DELETE CASCADE` for `recommendations.crop_id`, `password_reset_tokens.user_id`) enforce integrity on TiDB.
- [ ] **NEEDS TESTING** — Fixed `upsertUser` (no ambiguous multi-unique `ON DUPLICATE KEY UPDATE` returning `undefined`) passes unit/integration tests on TiDB.
- [ ] **NEEDS TESTING** — New `users` table contains **zero** plaintext passwords, **zero** `firebase_uid` legacy collisions, and `email` unique index only.
- [ ] **NEEDS TESTING** — `legacy_users_archive` contains **zero** plaintext passwords (`profile_image_url` stripped!).

---

## 3. Data Preservation & Integrity Checks

Run on **both** staging Railway restore (source) and TiDB (target) and require **100% count match**:

- [ ] `weather` row count matches (Category A).
- [ ] `ff_seeds` row count matches (Category A).
- [ ] `messages` row count matches (Category A/E).
- [ ] `crops` row count matches (Category B) — all `user_id IS NULL`, `legacy_user_id` populated.
- [ ] `predictions` row count matches (Category B) — all `user_id IS NULL`, `legacy_user_id` populated, nullable `crop_id` preserved.
- [ ] `recommendations` row count matches (Category B) — zero orphaned `crop_id`.
- [ ] `chats` row count matches (Category B) — all `user_id IS NULL`.
- [ ] `iot_data` row count matches (Category B) — all `user_id IS NULL`.
- [ ] `problems` row count matches (Category B) — all `user_id IS NULL`, media checksums match.
- [ ] `solutions` row count matches (Category B) — all `guider_id IS NULL`, `problem_id` FKs intact.
- [ ] `healthy_crop_data` row count matches (Category B) — all `user_id IS NULL`.
- [ ] `crop_listings`, `agri_tools`, `animal_listings` row counts match (Category C) — all `user_id IS NULL`, pre-existing nulls preserved.
- [ ] `pmfby_applications` row count matches (Category E) — all `user_id IS NULL`, restricted access verified.
- [ ] `users` (new active table) contains **only** the freshly bootstrapped admin account (0 legacy rows imported!).
- [ ] `ownership_audit_log` contains initial `action='archive'` records matching archived entities.
- [ ] **Orphan check SQL** returns expected baseline (record any pre-existing orphans without deleting):
  ```sql
  SELECT 'recommendations_orphan_crop' AS chk, COUNT(*) AS cnt
  FROM recommendations r LEFT JOIN crops c ON r.crop_id = c.id WHERE c.id IS NULL
  UNION ALL
  SELECT 'predictions_orphan_crop', COUNT(*)
  FROM predictions p LEFT JOIN crops c ON p.crop_id = c.id WHERE p.crop_id IS NOT NULL AND c.id IS NULL
  UNION ALL
  SELECT 'solutions_orphan_problem', COUNT(*)
  FROM solutions s LEFT JOIN problems p ON s.problem_id = p.id WHERE p.id IS NULL;
  ```

---

## 4. Security, Authentication & Authorization Checks

- [ ] **NEEDS TESTING** — `x-local-dev-user` header returns `401` when `NODE_ENV=production`.
- [ ] **NEEDS TESTING** — Raw `x-user-id` header without valid session cookie returns `401`.
- [ ] **NEEDS TESTING** — Fake `Authorization: Bearer anything` returns `401`.
- [ ] **NEEDS TESTING** — Hardcoded admin email/password returns `401`.
- [ ] **NEEDS TESTING** — Legacy user plaintext password returns `401`.
- [ ] **NEEDS TESTING** — `POST /api/auth/register` with `role: "admin"` creates a **`farmer`** account (ignores client role).
- [ ] **NEEDS TESTING** — Password stored strictly in `scrypt$v1$...` format; never returned in API JSON.
- [ ] **NEEDS TESTING** — Login regenerates session ID (`hm.sid` value changes before vs after login).
- [ ] **NEEDS TESTING** — Logout deletes row from `express_sessions` and clears cookie.
- [ ] **NEEDS TESTING** — Missing/invalid `X-CSRF-Token` on `POST`/`PUT`/`DELETE` returns `403`.
- [ ] **NEEDS TESTING** — Login rate limiter blocks brute-force attempts (`429`).
- [ ] **NEEDS TESTING** — Farmer A cannot read/edit/delete Farmer B's `crops`, `predictions`, `pmfby_applications`, or marketplace listings (`403`/`404`).
- [ ] **NEEDS TESTING** — Registering a new user with a legacy farmer's email grants **zero** access to legacy records until admin approves a claim.
- [ ] **NEEDS TESTING** — Cross-site cookie test (`*.pages.dev` → `*.onrender.com`, `SameSite=None; Secure`, credentialed CORS) documented across Chrome, Firefox, and Safari (expected Safari ITP block noted).
- [ ] **NEEDS TESTING** — `GET/POST /api/settings/keys` removed or locked down; zero Gemini/Twilio/Weather/GEE secrets appear in browser network responses or `VITE_*` bundle.

---

## 5. Approval Sign-Off Gate

Production cutover is **BLOCKED** until every pre-migration, schema, data-parity, and security item above is verified `PASS` and explicitly approved by you.
