-- HarvestMind Phase 3C.2 — TiDB Serverless Schema Reconciliation Script
-- Target DB: `agripredict` (TiDB Cloud Serverless)
-- Aligns database 100% with `shared/schema.ts` on branch `cloudfare-deployment` (commit 8121a55).
--
-- SAFETY GUARANTEES:
-- 1. Verified pre-state: all 17 existing tables have 0 rows; 0 foreign keys reference `users`.
-- 2. NEVER drops, removes, or recreates `users` PRIMARY KEY (`id`).
-- 3. Uses `CREATE TABLE IF NOT EXISTS` and `ADD COLUMN IF NOT EXISTS` for idempotency.
-- 4. Does NOT auto-drop legacy `sessions` table (commented out at bottom for optional cleanup).
-- 5. Safe workaround for drizzle-kit@0.31.9 + TiDB clustered PK ER_MULTIPLE_PRI_KEY bug.
--
-- Run in TiDB Cloud SQL Editor against database `agripredict`.

-- ============================================================
-- 1. Reconcile `users` table (DO NOT touch PRIMARY KEY (id))
-- ============================================================
ALTER TABLE `users`
  MODIFY COLUMN `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  MODIFY COLUMN `first_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  MODIFY COLUMN `last_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  MODIFY COLUMN `role` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'farmer',
  MODIFY COLUMN `test_passed` tinyint(1) NOT NULL DEFAULT 0,
  MODIFY COLUMN `test_attempts` int NOT NULL DEFAULT 0,
  MODIFY COLUMN `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY COLUMN `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- Enforce UNIQUE on email (matches shared/schema.ts)
ALTER TABLE `users`
  ADD UNIQUE KEY `users_email_unique` (`email`);

-- ============================================================
-- 2. Create the 5 missing Phase 3C.2 security/account tables
-- ============================================================
CREATE TABLE IF NOT EXISTS `express_sessions` (
  `session_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
  `expires` int unsigned NOT NULL,
  `data` mediumtext COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `token_hash` varchar(64) NOT NULL,
  `expires_at` timestamp NOT NULL,
  `used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `prt_token_hash_unique` (`token_hash`),
  KEY `prt_user_id_idx` (`user_id`),
  CONSTRAINT `prt_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `legacy_users_archive` (
  `legacy_user_id` varchar(36) NOT NULL,
  `legacy_email_sha256` varchar(64) DEFAULT NULL,
  `legacy_first_name` varchar(100) DEFAULT NULL,
  `legacy_last_name` varchar(100) DEFAULT NULL,
  `legacy_phone_last4` varchar(4) DEFAULT NULL,
  `legacy_role` varchar(50) NOT NULL,
  `legacy_test_passed` tinyint(1) DEFAULT 0,
  `archived_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`legacy_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `account_claim_requests` (
  `id` varchar(36) NOT NULL,
  `new_user_id` varchar(36) NOT NULL,
  `legacy_user_id` varchar(36) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `verification_method` varchar(50) DEFAULT NULL,
  `evidence_summary` text,
  `reviewed_by_admin_id` varchar(36) DEFAULT NULL,
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `review_notes` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `acr_new_user_idx` (`new_user_id`),
  KEY `acr_legacy_user_idx` (`legacy_user_id`),
  CONSTRAINT `acr_new_user_fk` FOREIGN KEY (`new_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ownership_audit_log` (
  `id` varchar(36) NOT NULL,
  `table_name` varchar(64) NOT NULL,
  `record_id` varchar(36) NOT NULL,
  `previous_legacy_user_id` varchar(36) DEFAULT NULL,
  `previous_user_id` varchar(36) DEFAULT NULL,
  `new_user_id` varchar(36) DEFAULT NULL,
  `claim_request_id` varchar(36) DEFAULT NULL,
  `actor_admin_id` varchar(36) DEFAULT NULL,
  `action` varchar(32) NOT NULL,
  `reason` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `oal_table_record_idx` (`table_name`, `record_id`),
  KEY `oal_new_user_idx` (`new_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. Reconcile the 11 user-owned domain tables
--    (split into separate ALTER statements for TiDB Cloud SQL Editor compatibility)
-- ============================================================
-- Part A: Make ownership columns nullable & add legacy tracking columns
ALTER TABLE `crops` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `crops` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `predictions` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `predictions` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `chats` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `chats` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `iot_data` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `iot_data` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `problems` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `problems` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `solutions` MODIFY COLUMN `guider_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `solutions` ADD COLUMN IF NOT EXISTS `legacy_guider_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `healthy_crop_data` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `healthy_crop_data` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `crop_listings` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `crop_listings` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `agri_tools` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `agri_tools` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `animal_listings` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `animal_listings` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

ALTER TABLE `pmfby_applications` MODIFY COLUMN `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `pmfby_applications` ADD COLUMN IF NOT EXISTS `legacy_user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL;

-- Part B: Add ON DELETE SET NULL foreign keys referencing users(id)
ALTER TABLE `crops` ADD CONSTRAINT `crops_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `predictions` ADD CONSTRAINT `predictions_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `chats` ADD CONSTRAINT `chats_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `iot_data` ADD CONSTRAINT `iot_data_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `problems` ADD CONSTRAINT `problems_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `solutions` ADD CONSTRAINT `solutions_guider_id_users_fk` FOREIGN KEY (`guider_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `healthy_crop_data` ADD CONSTRAINT `healthy_crop_data_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `crop_listings` ADD CONSTRAINT `crop_listings_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `agri_tools` ADD CONSTRAINT `agri_tools_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `animal_listings` ADD CONSTRAINT `animal_listings_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
ALTER TABLE `pmfby_applications` ADD CONSTRAINT `pmfby_applications_user_id_users_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;

-- ============================================================
-- 4. Optional cleanup (commented out — verified 0 rows):
--    Run separately ONLY after confirming `express_sessions` works in live app.
-- ============================================================
-- DROP TABLE IF EXISTS `sessions`;

-- ============================================================
-- 5. Post-repair verification queries (read-only)
-- ============================================================
-- SELECT table_name FROM information_schema.tables WHERE table_schema = 'agripredict' ORDER BY table_name;
-- SHOW CREATE TABLE `users`;
-- SHOW CREATE TABLE `express_sessions`;
-- SELECT TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME
-- FROM information_schema.KEY_COLUMN_USAGE
-- WHERE TABLE_SCHEMA = 'agripredict' AND REFERENCED_TABLE_NAME = 'users'
-- ORDER BY TABLE_NAME;
