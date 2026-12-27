# HarvestMind — Phase 2 React Source Recovery Report

**Date:** 2026-12-27  
**Mode:** Read-only investigation (no files modified, `dist/client/` and `dist/public/` untouched)  
**Git executable located:** `C:\Program Files\Git\cmd\git.exe` *(not currently on PowerShell `PATH`)*

---

## 1. Why `client/src/` Contains Empty Directories

Git history explains this completely:

| Commit | Date | Author | What Happened |
| --- | --- | --- | --- |
| `e2fb336` (`5665cd9d^`, also on `replit-agent`) | Pre-Apr 2026 | — | Full original React + Vite SPA exists (`client/src/**` — **72 files, 8,205 lines**). |
| **`5665cd9d`** | **Apr 5, 2026** | Ramesh-ram767 | Commit *"Upload full project codebase"* **deleted all 72 files inside `client/src/`** and replaced the frontend with standalone HTML/JS files. Empty directories `client/src/components/layout` and `client/src/pages` remained on disk. |
| `2dbb4c3` | May 27, 2026 | Ramesh-ram767 | *"feat: complete mobile UI redesign and PWA setup"* (reset out of HEAD via reflog, still reachable in commit object `2dbb4c3`). Also contains `ml-service/crop_model.cbm` (529,412 bytes). |
| `79133cb` (`HEAD -> ramesh-2`, `origin/ramesh-2`) | May 30, 2026 | Ramesh-ram767 | *"Fix database CASCADE constraints and restore HTML application architecture"* (copied 22 JS files into `client/_legacy/js/`). |

### Branches Found
- Local: `main` (`367c0f6`), `ramesh-2` (`79133cb`, current `HEAD`), `replit-agent` (`cb86d26` — contains `e2fb336` React SPA!)
- Remote: `origin/main` (`1216365`), `origin/ramesh-2` (`79133cb`)

---

## 2. What Is Recoverable From Git (`e2fb336` / `replit-agent`)

All **72 deleted React + Vite files** are 100% intact inside commit **`e2fb336`** (`5665cd9d^`), including:
- Entry & config: `client/src/main.tsx`, `client/src/App.tsx`, `client/src/index.css`
- Pages: `landing.tsx`, `home.tsx`, `farmer-dashboard.tsx`, `admin-dashboard.tsx`, `MapView.tsx`, `not-found.tsx`
- Feature components: `components/chatbot/ai-chatbot.tsx`, `components/dashboard/{recommendation-cards,weather-widget,yield-chart}.tsx`, `components/layout/navbar.tsx`
- UI kit: 45 shadcn/Radix components in `client/src/components/ui/*`
- Hooks & libs: `use-mobile.tsx`, `use-toast.ts`, `useAuth.ts`, `authUtils.ts`, `i18n.ts`, `queryClient.ts`, `utils.ts`
- Locales: `en.json`, `hi.json`, `od.json`, `te.json`

`App.tsx` (in `e2fb336`) uses `wouter`, `@tanstack/react-query`, `react-i18next`, and routes `/`, `/dashboard`, `/admin`.

---

## 3. Comparison Against Existing `dist/` Production Builds

| Build Artifact | Size | Contents / Strings Verified | Matches `e2fb336` Git Source? |
| --- | ---: | --- | :---: |
| **`dist/public/index.html`** + `assets/index-RJkw-rvm.js` | 961 KB JS, 70 KB CSS, 603 KB mascot PNG | Contains `AgriPredict`, `Agricultural_robot` | **YES** — matches the older Replit React SPA in `e2fb336`. |
| **`dist/client/index.html`** + `assets/index-BmnAn-7m.js` | 474 KB JS, 26 KB CSS, 240 KB `logo.png` | `<div id="root"></div>`, contains `AgriPredict`, **`Guider`**, **`Marketplace`**, **`PMFBY`**, **`soil-testing`** | **NO** — this is a **newer** React + Vite build whose `client/src/` source files were **never committed to this Git repository**. |

### Critical Implication
- **Do NOT run `npm run build`** in this workspace (`vite.config.ts` sets `emptyOutDir: true` on `dist/client`), or you will permanently overwrite `dist/client/`'s newer compiled React bundle.
- **Check your other local folders / backups** (e.g., outside this workspace, note a separate desktop folder named `HarvestMind-1` was seen running on port 5000 earlier) to see whether the newer React source containing `Guider`, `Marketplace`, `PMFBY`, and `soil-testing` exists there.

---

## 4. Safest Restoration Method (Do Not Execute Until Approved)

Choose the option that matches which frontend you want to deploy:

- **Option 1 (Safest — Non-Destructive Inspection of `e2fb336`):**
  Extract the old React source into a **separate folder** (never touching `client/`, `dist/client/`, or `dist/public/`):
  ```powershell
  mkdir recovery\replit-react-src
  & "C:\Program Files\Git\cmd\git.exe" archive e2fb336 client/src | tar -x -C recovery\replit-react-src
  ```
  Then inspect it, compare features against your requirements (note: `e2fb336` lacks `Guider`, `Marketplace`, `PMFBY`, `soil-testing`), and decide whether to port those features in or locate the newer source.

- **Option 2 (If newer React source exists in another copy/branch):**
  Back up both `dist/client/` and `dist/public/` first (`Copy-Item -Recurse dist backups\dist-backup`), then restore the newer `client/src/` from that copy onto a dedicated branch (`git checkout -b feat/restore-react-src`).

- **Option 3 (Bonus ML Artifact Check):**
  Verify whether `ml-service/crop_model.cbm` (529,412 bytes) in commit **`2dbb4c3`** should be extracted to a scratch path for testing `agri_ml.py` (do NOT overwrite existing models without testing first).

---

## 5. Status

| Check | Status |
| --- | :---: |
| Git history located & inspected | **PASS** |
| Original Replit React SPA (`e2fb336`, 72 files) confirmed recoverable | **PASS** |
| Newer `dist/client/` React source located in this Git repo | **FAIL** *(not committed here; check other local copies/backups)* |
| Existing `dist/client/` & `dist/public/` assets preserved untouched | **PASS** |
