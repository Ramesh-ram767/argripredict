# HarvestMind — Phase 2B Data Preservation Matrix

**Date:** 2026-12-27  
**Source Inspected:** `shared/schema.ts` (17 tables), `server/storage.ts`, `server/routes.ts`, and local `MySQL80` (`agripredict` — read-only).  
**Important Note:** Local DB row counts reflect your **local dev DB**, **NOT** the stopped Railway production DB (Railway counts are **UNKNOWN** until backed up).

---

## Classification Legend

- **A — Preserve unchanged:** Shared/public or non-user-owned data that migrates directly.
- **B — Preserve, redesign ownership:** Agricultural/user data where `user_id` is migrated to `legacy_user_id` and active `user_id` is set to `NULL` (`ON DELETE SET NULL`) until claimed.
- **C — Preserve unassigned until verified:** Records that may already lack a valid user reference or contain sensitive/third-party claims.
- **D — Retire:** Obsolete authentication/session/credential data (do NOT migrate into active auth tables).
- **E — Requires further investigation:** Contains PII/financial data, unrelated tables, or unclear retention rules.

---

## 1. Complete Inventory of `shared/schema.ts` (17 Tables)

| # | Table | Purpose | Primary Key | Foreign Keys | User Ownership Field | Sensitive Columns | Class | Local Rows | Migration Risks |
| ---: | --- | --- | --- | --- | --- | --- | :---: | ---: | --- |
| 1 | `users` | Accounts, roles (`farmer`/`guider`/`admin`), guider test status | `id` (`varchar(36)`) | None | Self (`id`); unique `email`, unique `firebase_uid` | **`profile_image_url` (stores plaintext passwords!)**, `email`, `phone`, `address` | **D** *(retire active auth; archive sanitized ID/metadata only in `legacy_users_archive`)* | 4 | Must NOT reuse IDs or import plaintext passwords; strip `profile_image_url`; keep `legacy_user_id` mapping only for verified claims. |
| 2 | `sessions` | Legacy unused session table (`sid`, `sess json`, `expire timestamp`) | `sid` (`varchar(255)`) | None | Inside `sess` JSON | Session tokens | **D** | 0 | Incompatible with `express-mysql-session` (`timestamp` vs `int unsigned`). Replace with `express_sessions`. |
| 3 | `crops` | Farmer crop records & field polygons | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | `phone_number` | **B** | 0 | Preserve `field_boundaries` (`JSON`); convert FK to `legacy_user_id` + nullable `user_id` (`SET NULL`). |
| 4 | `predictions` | Yield & ML prediction history | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`), optional `crop_id → crops.id` (`CASCADE`) | `user_id` (NOT NULL) | None | **B** | 6 | `crop_id` can already be `NULL` (quick predictions). Preserve `factors` (`JSON`). |
| 5 | `recommendations` | Irrigation/fertilizer/pest advice tied to crops | `id` (`varchar(36)`) | `crop_id → crops.id` (`CASCADE`) | **Indirect** (via `crops.user_id`) | None | **B** | 0 | Ownership follows parent `crops` row automatically once `crops.user_id` is claimed. Verify no orphaned `crop_id`. |
| 6 | `chats` | Farmer AI chatbot Q&A history | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | Possible PII typed in `question`/`answer` | **B** | 100 | Restrict to owner only after verified claim; never expose unassigned chats publicly. |
| 7 | `weather` | Cached district weather observations | `id` (`varchar(36)`) | None | None | None | **A** | 0 | Shared reference data; preserves cleanly. |
| 8 | `iot_data` | Soil tester / IoT moisture, temp, pH, NPK readings | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | `device_id` | **B** | 0 | Closest existing soil-test table. Useful proof signal during account claiming (`device_id`!). |
| 9 | `problems` | Farmer issue feed (text, audio, image) | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | Base64 `audio_url`, `image_url` (`MEDIUMTEXT`) | **B** | 4 | **TiDB 6 MiB row cap risk!** Local max = 195 KB (PASS), **Railway unknown**. Verify row size before import. |
| 10 | `solutions` | Guider answers to farmer problems | `id` (`varchar(36)`) | `problem_id → problems.id` (`CASCADE`), `guider_id → users.id` (`CASCADE`) | `guider_id` (NOT NULL) | Base64 `audio_url` (`MEDIUMTEXT`) | **B** | 1 | Dual ownership: linked to `problems.id` and guider (`legacy_guider_id` + nullable `guider_id`). Verify row size < 6 MiB. |
| 11 | `messages` | Public landing-page contact form submissions | `id` (`varchar(36)`) | None | None | `email`, `phone` | **A / E** | 7 | Keep admin-only; confirm retention/privacy policy for contact PII. |
| 12 | `healthy_crop_data` | Successful ML crop/NPK reference logs | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | None | **B** | 6 | Valuable anonymized ML training/analytics dataset; keep `legacy_user_id` + nullable `user_id`. |
| 13 | `crop_listings` | Marketplace crop sale posts | `id` (`varchar(36)`) | Optional `user_id → users.id` (`CASCADE`) | `user_id` (**nullable!**) | `seller_name`, `phone`, `location` | **C** | 4 | Can already exist with `user_id = NULL`! **Existing bug:** `PUT`/`DELETE` lack ownership check (`routes.ts:1718–1744`). Confirm whether historical listings stay visible or hidden until claimed. |
| 14 | `agri_tools` | Marketplace tool rent/sale posts | `id` (`varchar(36)`) | Optional `user_id → users.id` (`CASCADE`) | `user_id` (**nullable!**) | `owner_name`, `phone` | **C** | 3 | Same nullable `user_id` & missing `PUT`/`DELETE` ownership check as `crop_listings`. |
| 15 | `animal_listings` | Marketplace cattle & pet posts | `id` (`varchar(36)`) | Optional `user_id → users.id` (`CASCADE`) | `user_id` (**nullable!**) | `seller_name`, `phone` | **C** | 4 | Same nullable `user_id` & missing `PUT`/`DELETE` ownership check. |
| 16 | `ff_seeds` | Shared seed catalog | `id` (`varchar(36)`) | None | None | None | **A** | 3 | Shared catalog; migrates unchanged. |
| 17 | `pmfby_applications` | Crop insurance applications | `id` (`varchar(36)`) | `user_id → users.id` (`CASCADE`) | `user_id` (NOT NULL) | **`bank_details`**, `mobile`, `name` | **E** *(sensitive PII/financial)* | 3 | **Keep strictly restricted (admin/verified owner only).** Never expose in unassigned listings. Confirm whether `bank_details` should be redacted/purged or preserved encrypted. |

---

## 2. Extra Tables Found in Local `MySQL80` Only (NOT in `shared/schema.ts`)

| Table | Local Rows | Classification | Recommendation |
| --- | ---: | :---: | --- |
| `branch`, `branch_supplier`, `client`, `employe`, `studentinfo`, `works_with` | 2, 2, 0, 7, 0, 0 | **D / E** | Unrelated SQL sample/coursework tables. **Exclude from HarvestMind production migration.** Verify Railway does not contain them. |

---

## 3. Domain Data Areas Requested vs Actual Database Reality

| Requested Domain Area | Exists as Dedicated Table? | Actual Location in Code / DB | Verification |
| --- | :---: | --- | :---: |
| Farmer profiles | **No** | Stored inside `users` (`first_name`, `last_name`, `phone`, `age`, `address`, `language`) | **VERIFIED** |
| Admin and guider records | **No** | Stored inside `users` (`role`, `test_passed`, `test_attempts`, `last_test_date`) | **VERIFIED** |
| Soil test records | **No** | Partial readings stored in `iot_data` (`moisture`, `temperature`, `ph`, `npk_index`) | **VERIFIED** |
| Crop records | **Yes** | `crops` (with `field_boundaries` JSON) | **VERIFIED** |
| Yield predictions | **Yes** | `predictions` + `healthy_crop_data` | **VERIFIED** |
| Fertilizer recommendations | **Yes** | `recommendations` (`fertilizer_type`, `fertilizer_amount`) | **VERIFIED** |
| NDVI & satellite analysis history | **No** | Computed live via GEE; last output overwritten to `problem_zones.geojson` on disk (not saved in DB) | **VERIFIED** |
| Weather observations | **Yes** | `weather` (shared district table) | **VERIFIED** |
| Spray planning records | **No** | Returned transiently inside `/analyze` GeoJSON response (`spray_plan`), not saved in DB | **VERIFIED** |
| Drone analysis records | **No** | No DB table exists (`client/drone.html` only) | **VERIFIED** |
| Flood analysis records | **No** | No DB table exists (`client/flood.html` only) | **VERIFIED** |
| Marketplace records | **Yes** | `crop_listings`, `agri_tools`, `animal_listings`, `ff_seeds` | **VERIFIED** |
| Insurance records | **Yes** | `pmfby_applications` | **VERIFIED** |

---

## 4. Summary Counts

- **Total Drizzle tables inspected:** 17 (**+ 6 unrelated local tables noted**)
- **Direct/indirect user-reference tables:** 13 (`users`, `crops`, `predictions`, `recommendations` via `crops`, `chats`, `iot_data`, `problems`, `solutions`, `healthy_crop_data`, `crop_listings`, `agri_tools`, `animal_listings`, `pmfby_applications`)
- **Category A (Preserve unchanged):** 2 (`weather`, `ff_seeds`) + `messages` (A/E)
- **Category B (Preserve, redesign ownership):** 8 (`crops`, `predictions`, `recommendations`, `chats`, `iot_data`, `problems`, `solutions`, `healthy_crop_data`)
- **Category C (Preserve unassigned until verified):** 3 (`crop_listings`, `agri_tools`, `animal_listings`)
- **Category D (Retire):** 2 (`users` active auth/passwords, `sessions`)
- **Category E (Requires further investigation):** 1 (`pmfby_applications` due to `bank_details` PII) + `messages` contact PII + 6 unrelated local sample tables
