# HarvestMind — Phase 2B: Fresh User Accounts & Agricultural Data Preservation Plan

**Date:** 2026-12-27  
**Approved Strategy:** Retire all existing user accounts and require everyone to register again, while preserving agricultural application data wherever ownership, integrity, and technical compatibility can be established.  
**Execution Status:** **PLANNING ONLY — no code modified, no SQL executed, no database created, no Railway resources touched.**

---

## 1. Key Findings Summary

- **Total tables in Drizzle schema (`shared/schema.ts`):** **17 tables** (16 active/domain + 1 unused legacy `sessions` table).
- **Additional unrelated tables observed in local `MySQL80` (`agripredict`):** **6 tables** (`branch`, `branch_supplier`, `client`, `employe`, `studentinfo`, `works_with`) — **excluded from production migration**.
- **Tables containing user/account references:** **13 tables** (11 direct `user_id`/`guider_id` FKs + `users` itself + `recommendations` indirectly via `crops.user_id`).
- **Missing domain tables (verified absent in `shared/schema.ts`):** No separate tables exist for **farmer profiles** (merged into `users`), **admin/guider profiles** (merged into `users.role`), **soil tests** (partial IoT fields in `iot_data`), **NDVI/satellite history**, **spray planning**, **drone analysis**, or **flood analysis**.
- **Sensitive columns found:**
  - `users.profile_image_url`: currently stores **plaintext passwords** (lines `95`, `121`, `224` of `server/routes.ts`).
  - `pmfby_applications.bank_details`: optional financial/PII data (must remain restricted).
  - `crop_listings.phone`, `agri_tools.phone`, `animal_listings.phone`, `pmfby_applications.mobile`, `crops.phone_number`, `users.phone`: personal contact data.

See the complete row-by-row breakdown in [data-preservation-matrix.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/data-preservation-matrix.md).

---

## 2. Proposed Fresh User & Security Schema (Target TiDB / MySQL)

**Design rules:**
- Legacy `users` data is archived read-only in `legacy_users_archive` **without plaintext passwords** (drop/redact `profile_image_url` password copies during archive staging — or store an offline encrypted copy only!).
- **Every newly registered user receives a brand-new UUIDv4 `id`** (`legacy_users` IDs are never reused in the active `users` table).
- **Zero client-controlled role assignment** — registration always sets `role = 'farmer'`.

### 2.1 New Active `users` Table
```sql
CREATE TABLE `users` (
  `id` varchar(36) NOT NULL,
  `email` varchar(255) NOT NULL,
  `password_hash` varchar(255) NOT NULL,          -- scrypt$v1$N=16384$r=8$p=1$<salt>$<hash>
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL DEFAULT '',
  `phone` varchar(50) DEFAULT NULL,
  `age` int DEFAULT NULL,
  `address` text,
  `avatar_url` varchar(1024) DEFAULT NULL,        -- clean column name, NEVER holds passwords
  `role` varchar(20) NOT NULL DEFAULT 'farmer',   -- farmer | guider | admin
  `status` varchar(20) NOT NULL DEFAULT 'active', -- active | disabled
  `language` varchar(10) NOT NULL DEFAULT 'en',
  `test_passed` tinyint(1) NOT NULL DEFAULT 0,
  `test_attempts` int NOT NULL DEFAULT 0,
  `last_test_date` timestamp NULL DEFAULT NULL,
  `email_verified_at` timestamp NULL DEFAULT NULL,
  `failed_login_attempts` int NOT NULL DEFAULT 0,
  `locked_until` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_unique` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
*(No `firebase_uid` column required unless Firebase Admin verification is approved later — keeping only 1 secondary unique key `email` also avoids TiDB's multi-unique `ON DUPLICATE KEY UPDATE` caveat!)*

### 2.2 New Persistent `express_sessions` Table
Matches `express-mysql-session` **exactly** (`createDatabaseTable: false`):
```sql
CREATE TABLE `express_sessions` (
  `session_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
  `expires` int unsigned NOT NULL,
  `data` mediumtext COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
```

### 2.3 New `password_reset_tokens` Table
```sql
CREATE TABLE `password_reset_tokens` (
  `id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `token_hash` varchar(64) NOT NULL,              -- SHA-256 hex digest only
  `expires_at` timestamp NOT NULL,
  `used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `prt_token_hash_unique` (`token_hash`),
  KEY `prt_user_id_idx` (`user_id`),
  CONSTRAINT `prt_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 2.4 New Historical Ownership Preservation & Audit Tables
```sql
-- Preserves retired accounts ONLY as ownership lookup references (NO passwords/tokens!)
CREATE TABLE `legacy_users_archive` (
  `legacy_user_id` varchar(36) NOT NULL,
  `legacy_email_masked` varchar(255) DEFAULT NULL,  -- optional or salted hash for admin verification
  `legacy_email_sha256` varchar(64) DEFAULT NULL,   -- allows non-plaintext comparison
  `legacy_first_name` varchar(100) DEFAULT NULL,
  `legacy_last_name` varchar(100) DEFAULT NULL,
  `legacy_phone_last4` varchar(4) DEFAULT NULL,     -- never expose full old PII publicly
  `legacy_role` varchar(50) NOT NULL,
  `legacy_test_passed` tinyint(1) DEFAULT 0,
  `archived_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`legacy_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Verified account-claim requests (manual admin review — NO automatic linking by email!)
CREATE TABLE `account_claim_requests` (
  `id` varchar(36) NOT NULL,
  `new_user_id` varchar(36) NOT NULL,
  `legacy_user_id` varchar(36) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',  -- pending | approved | rejected | revoked
  `verification_method` varchar(50) DEFAULT NULL,   -- phone_otp | field_details | admin_in_person
  `evidence_summary` text,                          -- redacted proof notes (never raw ID/bank docs!)
  `reviewed_by_admin_id` varchar(36) DEFAULT NULL,
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `review_notes` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `acr_new_user_idx` (`new_user_id`),
  KEY `acr_legacy_user_idx` (`legacy_user_id`),
  CONSTRAINT `acr_new_user_fk` FOREIGN KEY (`new_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Immutable audit trail for EVERY historical record ownership reassignment
CREATE TABLE `ownership_audit_log` (
  `id` varchar(36) NOT NULL,
  `table_name` varchar(64) NOT NULL,
  `record_id` varchar(36) NOT NULL,
  `previous_legacy_user_id` varchar(36) DEFAULT NULL,
  `previous_user_id` varchar(36) DEFAULT NULL,
  `new_user_id` varchar(36) DEFAULT NULL,
  `claim_request_id` varchar(36) DEFAULT NULL,
  `actor_admin_id` varchar(36) DEFAULT NULL,
  `action` varchar(32) NOT NULL,                    -- archive | claim_link | admin_reassign | revoke
  `reason` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `oal_table_record_idx` (`table_name`, `record_id`),
  KEY `oal_new_user_idx` (`new_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 2.5 Ownership Column Pattern on Preserved Historical Tables (Categories B & C)
On preserved agricultural tables (`crops`, `predictions`, `chats`, `iot_data`, `problems`, `solutions`, `healthy_crop_data`, `crop_listings`, `agri_tools`, `animal_listings`, `pmfby_applications`):
- Keep `legacy_user_id VARCHAR(36) NULL` (immutable reference to `legacy_users_archive.legacy_user_id`, or `NULL` if orphaned/unowned).
- Make active `user_id VARCHAR(36) NULL` (`guider_id` on `solutions`) referencing new `users(id)` with **`ON DELETE SET NULL`** instead of `ON DELETE CASCADE`! *(Prevents accidental deletion of historical agricultural records if an account is ever removed!)*
- Until a claim is **verified and approved**, active `user_id` remains **`NULL`**, so **no newly registered user can read or modify historical records** simply by matching an email address.

---

## 3. TiDB Cloud Starter Compatibility Evaluation

| Aspect | Finding | Status |
| --- | --- | :---: |
| MySQL protocol & `drizzle-orm/mysql2` | Officially supported by Drizzle docs over TCP port `4000` with TLS. | **VERIFIED** |
| `mysql2` TLS configuration | `server/db.ts` currently omits `ssl`. Must add `ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }`. | **FAIL** *(fix in Phase 3)* |
| Foreign keys (`ON DELETE SET NULL` / `CASCADE`) | Supported in TiDB (adds cross-node validation overhead on writes). | **VERIFIED** *(docs)* / **NEEDS TESTING** |
| `JSON` columns (`crops.field_boundaries`, `predictions.factors`) | Supported natively; counts toward 6 MiB single-row limit. | **VERIFIED** *(docs)* |
| Unique constraints | Supported. New `users` table uses only `PRIMARY KEY (id)` + `UNIQUE (email)`. | **VERIFIED** |
| `ON DUPLICATE KEY UPDATE` | Existing `server/storage.ts:135` (`upsertUser`) has a bug when `id` is generated fresh against `users_email_unique` / `users_firebase_uid_unique`, plus TiDB evaluates multiple unique conflicts sequentially. Replace with explicit `SELECT` → `UPDATE`/`INSERT`. | **FAIL** *(fix in Phase 3)* |
| Max row size & `MEDIUMTEXT` | TiDB default `txn-entry-size-limit` is **6 MiB** (MySQL allows 16 MiB `MEDIUMTEXT`). Local DB max: `problems` = **195 KB**, `solutions` = **24 B**. **Railway DB row sizes remain UNKNOWN until backed up.** | **NEEDS TESTING** |
| Collation (`utf8mb4_0900_ai_ci` vs `utf8mb4_unicode_ci` / `utf8mb4_bin`) | Local MySQL 8 uses `utf8mb4_0900_ai_ci`. Verify TiDB Starter accepts it or normalize dump copy during import. | **NEEDS TESTING** |
| Stored procedures, triggers, events, UDFs | Local DB has **0** of each. Verify Railway dump too. | **VERIFIED** *(local)* / **UNKNOWN** *(Railway)* |
| Transactions & migrations | TiDB supports optimistic/pessimistic transactions. Remove `drizzle-kit push` from `npm start`; run explicit versioned migrations only after backup verification. | **NEEDS TESTING** |

---

## 4. Ordered, Safe Migration Sequence (Do NOT Execute Yet)

1. **Pre-migration Railway recovery & backup:** Recover stopped Railway MySQL service via zero-cost checks first (Dashboard Volume/Backups/TCP Proxy → `@railway/cli`). Obtain full `mysqldump`. Do **not** delete/overwrite Railway volume.
2. **Offline backup preservation & checksum:** Store encrypted offline copy + SHA256 hash outside Git.
3. **Local disposable restore & audit:** Restore dump into a **temporary local DB** (e.g., `agripredict_staging_audit`, never overwriting `agripredict`!). Record exact table counts, FK orphans, `MAX(LENGTH(...))` for all `MEDIUMTEXT` columns, triggers/procs/events, and collation.
4. **Gate check (explicit user approval required):** Stop if any row ≥ 6 MiB, any unexpected table exists, or Railway data cannot be recovered.
5. **Target TiDB Cloud Starter provisioning (no credit card):** Create 1 Starter instance (5 GiB row, 5 GiB columnar, 50M RUs/mo). No card attached.
6. **New schema creation on empty TiDB:** Apply reviewed DDL (new `users`, `express_sessions`, `password_reset_tokens`, `legacy_users_archive`, `account_claim_requests`, `ownership_audit_log`, plus preserved 15 agricultural/shared tables with nullable active `user_id` + `legacy_user_id` + `ON DELETE SET NULL`).
7. **Sanitized historical data load (Staging → TiDB):**
   - Load `legacy_users_archive` **excluding plaintext passwords (`profile_image_url`)**.
   - Load Category A shared tables (`weather`, `ff_seeds`, `messages`) directly.
   - Load Category B/C agricultural tables with `legacy_user_id` populated and active `user_id = NULL` (unassigned!).
   - Log initial `action = 'archive'` entries in `ownership_audit_log`.
   - Do **not** migrate legacy `sessions` or unrelated local sample tables (`branch`, `employe`, etc.).
8. **Foreign-key & data integrity validation:** Execute every query in [migration-validation-checklist.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/migration-validation-checklist.md). Confirm 100% row-count parity for every preserved table.
9. **Fresh account initialization & admin bootstrap:** Register the initial admin account via a one-time CLI/env script with a strong unique password hashed with `crypto.scrypt` (zero hardcoded credentials). Regular farmers and guiders register fresh via `/api/auth/register`.
10. **Authentication, CSRF, RBAC & claim-workflow testing:** Test registration, login, session regeneration, logout destruction, rate limiting, CSRF rejection, RBAC denial, cross-farmer isolation, and one verified claim end-to-end.
11. **Cutover & 30-day safety hold:** Point backend `DATABASE_URL` to TiDB. Keep Railway project/volume untouched for at least 30 days as rollback insurance.

---

## 5. Approval Gates Before Execution

No migration or code edit may begin until you approve:
1. This fresh-user schema & `legacy_users_archive` design.
2. Whether `crop_listings`/`agri_tools`/`animal_listings` with `user_id = NULL` remain publicly readable (without seller phone/PII exposed until login or claimed).
3. Whether `messages` (public contact form) should retain name/email/phone or be restricted to admin-only access.
4. Whether to keep `pmfby_applications.bank_details` encrypted/restricted (recommended: **never return `bank_details` in list endpoints** and consider removing raw bank details if no longer needed).
5. Your **React source recovery** choice and **credential rotation** status.
6. Confirmation that a real **Railway SQL backup** has been recovered and verified before creating/migrating TiDB.
