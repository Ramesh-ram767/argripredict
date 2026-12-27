# HarvestMind — Phase 2B Migration Rollback Plan

**Date:** 2026-12-27  
**Core Safety Guarantee:** The original **Railway project and MySQL volume are NEVER deleted, reset, or overwritten** during migration. At least one encrypted, SHA256-verified offline SQL backup (`harvestmind_railway_backup.sql`) is preserved outside Git before any write occurs on TiDB.

---

## 1. Rollback Scenarios & Exact Recovery Steps

### Scenario A — Failure During Backup or Local Staging Verification (Before TiDB Write)
- **Impact:** Zero production impact. TiDB untouched.
- **Action:**
  1. Keep Railway project/volume untouched.
  2. Drop only the **temporary local staging DB** (`agripredict_staging_audit` — never `agripredict`!) if re-running verification.
  3. Inspect exact error logs (e.g., `MEDIUMTEXT` > 6 MiB, collation mismatch, network timeout), adjust procedure, re-run verification.

### Scenario B — Failure During TiDB Schema Creation or Historical Data Import (Before Cutover)
- **Impact:** Zero live-user impact (Render still points nowhere new / not yet cut over).
- **Action:**
  1. Capture exact TiDB error output & failed SQL statement (redact credentials!).
  2. Fix DDL/sanitization issue (e.g., collation normalization, row > 6 MiB extraction).
  3. Create a fresh clean schema/database on the TiDB Starter instance (or reset the *empty target* TiDB DB only — **never** touch Railway!).
  4. Re-import from the **original untouched, SHA256-verified** `harvestmind_railway_backup.sql` copy.
  5. Re-run every query in [migration-validation-checklist.md](file:///c:/Users/rames/OneDrive/Desktop/HarvestMind-html/HarvestMind-1/docs/deployment/migration-validation-checklist.md).

### Scenario C — Application Bugs / Auth / Cookie Failures After Cutover (No Data Loss)
- **Impact:** Live users encounter errors (`500`, `401`, CORS, Safari cookie block).
- **Action:**
  1. Immediately revert the Render backend deployment to the previous known-good release (Render Dashboard → **Events / Rollback**).
  2. If cross-site cookies fail on Safari/Firefox and same-origin hosting is chosen instead, switch Cloudflare Pages / Render config without altering TiDB data.
  3. Keep `express_sessions` / `users` / preserved agricultural tables intact — **do not drop tables**.

### Scenario D — Bad Claim Approval / Wrong Ownership Link (Post-Cutover)
- **Impact:** Specific historical records linked to the wrong fresh user account.
- **Action:**
  1. Call `POST /api/admin/account-claims/:id/revoke` (or run an audited admin SQL transaction referencing `ownership_audit_log` for that `claim_request_id`):
     - Set active `user_id = NULL` (`guider_id = NULL` on `solutions`) strictly for rows changed by that claim.
     - Insert `action = 'revoke'` entries in `ownership_audit_log`.
     - Revoke/destroy active sessions of the affected user if unauthorized PII was exposed.
  2. Rotate any exposed PII/sensitive state and notify affected user if needed.

### Scenario E — TiDB Quota Exhaustion or Severe Target DB Issue (After Cutover)
- **Impact:** TiDB Starter denies new connections after hitting 50M RUs/mo or 5 GiB row storage (with no card attached).
- **Action:**
  1. Keep application read-only / maintenance mode cleanly (zero crash loops).
  2. Export a fresh `mysqldump` snapshot from TiDB (once throttled window resets or via existing connection) so any new post-cutover registrations/records are preserved.
  3. Do **not** blindly fall back to the stale Railway DB without reconciling new post-cutover writes first — document exact delta rows!
  4. If reverting to Railway permanently, manually reconcile post-cutover data before switching `DATABASE_URL`.

### Scenario F — Unrecoverable Railway Volume (Worst Case)
- **Impact:** Stopped Railway volume cannot be started or was already reaped by Railway's retention window.
- **Action:**
  1. Explicitly record and report what data is unrecoverable (never pretend old data was migrated!).
  2. Check local sources read-only:
     - Any existing `*.sql` backups on local machine / cloud drives.
     - Local `MySQL80` `agripredict` dev database (counts verified earlier: 4 users, 6 predictions, 100 chats, 4 problems, 1 solution, 3 PMFBY, etc. — **confirm whether this is dev test data only or contains real records**!).
     - Legacy `sqlite.db` (69 KB) in repo root (read-only inspection).
  3. Initialize TiDB cleanly with the new fresh-user schema, clearly marking historical data availability honestly.

---

## 2. Retention & Decommissioning Rules

- Retain encrypted offline `harvestmind_railway_backup.sql` + SHA256 checksum for **minimum 90 days** after successful cutover.
- Keep the original **Railway project & volume untouched** for at least **30 days** post-cutover (zero deletes until you give explicit written approval!).
- Never store backups, `.sql` dumps, or credentials inside Git or public cloud folders.

---

## 3. Status

| Item | Status |
| --- | :---: |
| Rollback paths A–F documented | **VERIFIED** (plan complete) |
| Original Railway backup available | **UNKNOWN** (pending Phase 2 Railway check) |
| Automated post-cutover TiDB backup schedule | **NEEDS TESTING** (e.g., encrypted scheduled `mysqldump` in GitHub Actions after approval — ₹0) |
