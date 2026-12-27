-- HarvestMind Phase 3C.2 — Prepared SQL Migration (DO NOT EXECUTE AUTOMATICALLY!)
-- Target: Fresh MySQL / TiDB Cloud Starter database AFTER verified Railway SQL backup.
-- Aligns with Phase 2B Fresh-User & Agricultural Data Preservation strategy.
--
-- IMPORTANT:
-- 1. Never run this against the stopped Railway MySQL database.
-- 2. Never reuse legacy user IDs or import plaintext passwords from legacy users.profile_image_url.
-- 3. Historical agricultural rows keep `legacy_user_id` with active `user_id = NULL` until verified claim.

-- 1. Dedicated persistent session table (compatible with express-mysql-session)
CREATE TABLE IF NOT EXISTS `express_sessions` (
  `session_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
  `expires` int unsigned NOT NULL,
  `data` mediumtext COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- 2. Fresh active users table (no plaintext passwords, no firebase_uid collision, email unique only)
CREATE TABLE IF NOT EXISTS `users` (
  `id` varchar(36) NOT NULL,
  `email` varchar(255) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL DEFAULT '',
  `phone` varchar(50) DEFAULT NULL,
  `age` int DEFAULT NULL,
  `address` text,
  `avatar_url` varchar(1024) DEFAULT NULL,
  `role` varchar(20) NOT NULL DEFAULT 'farmer',
  `status` varchar(20) NOT NULL DEFAULT 'active',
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

-- 3. Password reset tokens (SHA-256 hash only, never raw tokens)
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

-- 4. Sanitized archive of retired legacy accounts (NO passwords/tokens!)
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

-- 5. Verified account-claim workflow requests (no auto-linking by email!)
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

-- 6. Immutable audit trail for every ownership reassignment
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

-- 7. Preserved historical agricultural/domain table ownership pattern:
--    Each preserved table gets `legacy_user_id VARCHAR(36) NULL` and nullable active `user_id`
--    with ON DELETE SET NULL so historical records are NEVER deleted on account retirement.
--    (Example ALTER statements for existing preserved tables when restoring from staging dump:)
--
-- ALTER TABLE `crops`
--   ADD COLUMN `legacy_user_id` varchar(36) DEFAULT NULL,
--   MODIFY COLUMN `user_id` varchar(36) DEFAULT NULL,
--   ADD CONSTRAINT `crops_user_id_fk_setnull` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;
--
-- Repeat similarly for: predictions, chats, iot_data, problems, solutions (guider_id/legacy_guider_id),
-- healthy_crop_data, crop_listings, agri_tools, animal_listings, pmfby_applications.
