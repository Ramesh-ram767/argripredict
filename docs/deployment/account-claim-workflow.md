# HarvestMind — Phase 2B Historical Data Ownership & Account Claim Workflow

**Date:** 2026-12-27  
**Mode:** Design only — **no code or database changes executed**

---

## 1. Core Security Principles

1. **Old credentials are NEVER migrated.** Plaintext values in legacy `users.profile_image_url` are discarded/redacted during archival.
2. **Legacy user IDs are NEVER reused.** Every new registration receives a fresh UUIDv4 `id` in the active `users` table.
3. **No automatic linking by email address alone.** A new user registering with `farmer@example.com` receives **zero** access to legacy records sharing that email until ownership is independently verified.
4. **Default deny (fail closed):** Unclaimed historical records keep active `user_id = NULL` (`guider_id = NULL` on `solutions`) and remain inaccessible to regular users.
5. **Immutable audit trail:** Every archival, claim link, manual reassignment, or revocation writes a row to `ownership_audit_log`.
6. **Zero cross-farmer leakage:** Every read/write API route enforces `record.user_id === req.session.userId` (or `role === 'admin'`), fixing the existing missing ownership checks in `PUT/DELETE /api/marketplace/:type/:id` (`server/routes.ts:1718–1744`).

---

## 2. End-to-End Verified Claim Workflow

```text
1. Fresh Registration (POST /api/auth/register)
   └─► New UUIDv4 user created with role='farmer', scrypt password hash.
   └─► NO legacy records attached.

2. User Submits Claim Request (POST /api/account-claims)
   └─► Authenticated + CSRF-protected + rate-limited (e.g., max 3 claims/day).
   └─► User provides claim metadata (former email, district/state, crop type,
       approximate sowing date, listing phone last-4, or IoT device_id).
   └─► Row inserted into `account_claim_requests` with status='pending'.
   └─► API does NOT reveal whether a matching legacy account exists (prevents enumeration!).

3. Admin Verification (Manual Review — Role='admin' + Re-verified Against DB)
   └─► Admin compares submitted proof against `legacy_users_archive` + related records:
       • Match legacy_email_sha256 (hashed comparison, no plaintext legacy passwords!)
       • Confirm ≥ 2 independent domain signals (e.g., phone match / OTP verification,
         exact crop + district + sowing date, marketplace listing details, or IoT device_id).
       • Sensitive records (`pmfby_applications` with `bank_details`) require HIGHER proof
         (in-person / verified mobile / official document check outside DB — never store raw ID scans!).

4A. Approved (POST /api/admin/account-claims/:id/approve)
   └─► Runs inside a single DB transaction:
       1. Confirm `legacy_user_id` is NOT already claimed by another active `new_user_id`.
       2. Update matching historical rows WHERE `legacy_user_id = ? AND user_id IS NULL`:
          - `crops`, `predictions`, `chats`, `iot_data`, `problems`, `healthy_crop_data`,
            `crop_listings`, `agri_tools`, `animal_listings`, `pmfby_applications`
            (`solutions.guider_id` ONLY after verifying guider role separately!)
          - Note: `recommendations` automatically follow their parent `crops` row via `crop_id`.
       3. Insert one row per reassigned record (or batch-logged record IDs) into
          `ownership_audit_log` with `action='claim_link'`, `claim_request_id`, `actor_admin_id`, `reason`.
       4. Update `account_claim_requests` to `status='approved'`, `reviewed_by_admin_id`, `reviewed_at`.
       5. DO NOT automatically promote `users.role` to `'admin'` or `'guider'`!
          Guider/Admin roles must be re-granted explicitly (and guiders pass the entrance test again or admin approves).

4B. Rejected (POST /api/admin/account-claims/:id/reject)
   └─► Status updated to `'rejected'` with internal `review_notes`.
   └─► Active `user_id` stays `NULL`.

5. Dispute / Revocation (POST /api/admin/account-claims/:id/revoke)
   └─► Reverts `user_id = NULL` on records tied to that claim (only where `claim_request_id` matches).
   └─► Writes `action='revoke'` to `ownership_audit_log`.
```

---

## 3. Handling Edge Cases

| Edge Case | Required Behavior |
| --- | --- |
| **Orphaned records** (rows whose `legacy_user_id` has no matching row in `legacy_users_archive`) | Keep `legacy_user_id` intact (or `NULL`), keep active `user_id = NULL`. Flag during migration validation. Accessible only to admins for manual review; never attached to arbitrary users. |
| **Nullable marketplace rows** (`crop_listings`, `agri_tools`, `animal_listings` already having `user_id = NULL`) | Remain unassigned (`legacy_user_id = NULL`, `user_id = NULL`). Cannot be edited/deleted by farmers; admin can archive/hide or assign only after verified proof (e.g., phone ownership confirmation). |
| **Duplicate legacy accounts** (two old rows for the same farmer, e.g. different emails or typo) | Each `legacy_user_id` requires its **own** verified `account_claim_requests` entry (one `new_user_id` may claim multiple verified `legacy_user_id`s, **but** one `legacy_user_id` can NEVER be claimed by two different `new_user_id`s simultaneously!). |
| **Deleted legacy users** (records referencing a user missing from Railway `users`) | Keep preserved with `user_id = NULL` and log in migration validation report as orphaned. Do **not** cascade-delete historical agricultural records! |
| **Guider `solutions` records** | Preserve linked to `problems.id` (so farmer's problem thread stays intact!). Set `solutions.guider_id = NULL`, `solutions.legacy_guider_id = <old_id>`. Display author as *"Former Verified Guider"* until claimed and role-reverified. |
| **Legacy admin accounts** | **Never** reclaim `admin` role via claim workflow. Admins are provisioned explicitly via bootstrap/RBAC. |
| **Sensitive `pmfby_applications`** | Keep **strictly hidden** (`user_id = NULL`, admin-only) until high-assurance claim verification completes. Mask/redact `bank_details` in UI and API list responses. |

---

## 4. Access Control Enforcement Matrix

| Record State | Unauthenticated | Regular Farmer (Other) | Claimed Owner (`user_id == session.userId`) | Admin |
| --- | :---: | :---: | :---: | :---: |
| Unassigned `crops` / `predictions` / `chats` / `iot_data` / `pmfby_applications` | Deny (`401`) | Deny (`403`/`404`) | N/A | Read (audited) |
| Claimed `crops` / `predictions` / `chats` / `iot_data` / `pmfby_applications` | Deny (`401`) | Deny (`403`/`404`) | Read/Write | Read (audited) |
| Unassigned `problems` / `solutions` | Decision needed* | Decision needed* | N/A | Read/Manage |
| Unassigned `crop_listings` / `agri_tools` / `animal_listings` | Decision needed (hide phone PII if public!) | Read-only only (NO Edit/Delete!) | N/A | Read/Manage |
| Claimed marketplace listings | Public read (mask PII if desired) | Read-only (NO Edit/Delete!) | Read/Edit/Delete | Read/Edit/Delete |
| `weather`, `ff_seeds` | Read | Read | Read | Read/Write |

*\*Require explicit user decision before Phase 3 implementation.*

---

## 5. Status

| Item | Status |
| --- | :---: |
| Claim workflow & audit-log schema designed | **VERIFIED** (design complete) |
| Cross-farmer ownership check bug identified (`routes.ts:1718–1744`) | **VERIFIED** |
| High-assurance policy for `pmfby_applications` & `guider` solutions | **NEEDS TESTING / APPROVAL** |
| Implementation of claim endpoints & admin UI | **NOT STARTED** (awaiting approval) |
