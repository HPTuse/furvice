# Furvice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Furvice, a multi-owner cattery web platform hosting Hannya Cattery with a no-login public kitten catalog & meetup terms, strict co-owner isolation, GCash-style cash-flow management with litter/activity expense splitting, cat/litter records, owner-managed reservations, live reminders, and strict `DESIGN.md` + `logo.jpg` styling.

**Architecture:** Zero-dependency Node.js (`v26` built-in `node:sqlite`, `node:http`, `node:crypto`) REST API paired with a modular ES-module single-page frontend and inline SVG charts. Every business rule, role guard, privacy filter, and file check is enforced on the backend and backed by SQLite WAL constraints + an audit log.

**Tech Stack:** Node.js v26 (`node:sqlite`, `node:http`, `node:crypto`, `node:test`), HTML5, CSS3, Vanilla ES Modules, Inline SVG.

**Spec:** [2026-12-13-furvice-design.md](file:///home/tpond14s/Desktop/Furvice/docs/superpowers/specs/2026-12-13-furvice-design.md)

## Global Constraints

- Node.js `>=22.0.0` (built-in `node:sqlite`), `"type": "module"`, zero third-party npm packages.
- Strictly enforce `DESIGN.md`: no gradients, glowing blobs, neon accents, glassmorphism (`backdrop-filter`), heavy drop shadows, floating eyebrow pills, pulsing dots, `01/02/03` step badges, rounded-square icon boxes, `Inter`/`Roboto`-only typography, emojis in headings/bullets, cliché copy, stacked 3-column card grids, or `rounded-2xl` cards.
- Palette anchored on `logo.jpg` + `DESIGN.md`: `--bg-canvas: #FAF9F6`, `--bg-header: #FAF4E8`, `--bg-surface: #FFFFFF`, `--ink-primary: #141413`, `--ink-muted: #57534E`, `--border-hairline: #E7E5E4`, `--accent: #AE5932`, `--accent-hover: #8F4523`, `--ink-positive: #2D6A4F`, `--ink-negative: #991B1B`, `--chart-secondary: #BD8E59`.
- Typography: `'Newsreader'` serif headings (`-0.02em` tracking, `1.1` line-height) + `'Plus Jakarta Sans'` body (`1.6` line-height, `65ch` measure) + `tabular-nums` for currency/dates.
- All unphotographed cats render as `#FFFFFF` `1px solid #E7E5E4` boxes (`0px` radius) with centered plain text (`Photo Placeholder — [Name]`). Zero fake/generated cat imagery.
- `Restrictions.pdf` rules (Option A): hidden public prices, no buyer login/chat, no weight logs, optional buyer contact, superuser blocked from all owner-private routes (`403 Forbidden`), price locked once reservation is `Confirmed`, price & medical notes excluded from cat exports.

## Review Focus

1. **Cross-owner ID tampering:** Passing another co-owner's `breed_id`, `litter_id`, `cat_id`, or `cat_ids[]` in POST/PATCH endpoints must return `403`/`404` and never leak or corrupt the other owner's records.
2. **Centavo rounding on split expenses & balance math:** Splitting odd amounts (e.g., `₱400.00` across 3 cats) must allocate integer centavos (`133.34 + 133.33 + 133.33`) so total allocated costs always equal the transaction amount to the exact centavo.
3. **Local calendar date validation:** Invalid calendar dates (`2026-02-30`), future birth/health/transaction dates, and `YYYY-MM-DD` timezone drift near midnight must be rejected or computed using local calendar date consistently.
4. **File upload spoofing & path traversal:** A `.jpg` containing HTML/text bytes must fail magic-byte validation (`400`), payloads `> 5 MB` must return `413`, and `/uploads/..` traversal must return `403`/`404`.
5. **Double-verify & double-refund idempotency:** Re-verifying an already verified payment or calling `refund-cancel` twice on the same reservation must fail cleanly (`409 Conflict`) without creating duplicate transactions.

---

### Task 1: Project Scaffold, Validators, SQLite Schema, Auth & HTTP Helpers
**Files:**
- Create: `package.json`, `src/validators.js`, `src/db.js`, `src/auth.js`, `src/http.js`

**Interfaces:**
- Produces: `createDb(dbPath)`, `withTransaction(db, fn)`, `logAudit(db, entry)`, `hashPassword`, `verifyPassword`, `createSession`, `destroySession`, `getSessionUser`, `requireAuth`, `requireOwner`, `requireSuperuser`, `readJsonBody`, `sendJson`, `sendError`, `sendStaticFile`, and date/money/image validators.

- [ ] **Step 1:** Create `package.json` with `"type": "module"`, `start`, and `test` scripts.
- [ ] **Step 2:** Create `src/validators.js` with category/status enums, `todayIso`, `isValidIsoDate`, `daysBetween`, `computeAge`, `roundMoney`, `splitAmountEvenly`, `detectImageType`, and `isAllowedExtension`.
- [ ] **Step 3:** Create `src/db.js` with all 12 tables, WAL mode, foreign keys ON, unique indexes (`idx_breeds_owner_name`, `idx_one_active_res_per_cat`), `withTransaction`, and `logAudit`.
- [ ] **Step 4:** Create `src/auth.js` (`scrypt` + `timingSafeEqual`, 14-day `HttpOnly; SameSite=Lax` sessions, role guards) and `src/http.js`.

### Task 2: Public, Auth, Admin, Breeds, Litters & Cats Routes
**Files:**
- Create: `src/routes/auth.js`, `src/routes/admin.js`, `src/routes/public.js`, `src/routes/breeds.js`, `src/routes/litters.js`, `src/routes/cats.js`

**Interfaces:**
- Consumes: `src/db.js`, `src/auth.js`, `src/validators.js`, `src/http.js`
- Produces: Route registrars for auth, superuser co-owner provisioning, public sanitized catalog/detail/terms, breeds, litters, cats, photo uploads (`<= 5 MB` + magic bytes), health logs (no weight), and price-excluded exports.

- [ ] **Step 1:** Implement `auth.js`, `admin.js`, and `public.js` (ensuring `price_php` and `medical_notes` never appear on public routes).
- [ ] **Step 2:** Implement `breeds.js`, `litters.js`, and `cats.js` (ownership checks, age & parent validation, health date bounds, magic-byte photo upload, price-excluded export).

### Task 3: Reservations, Finances, Reminders, Settings, Seed & Server Entrypoint
**Files:**
- Create: `src/routes/reservations.js`, `src/routes/finances.js`, `src/routes/reminders.js`, `src/routes/settings.js`, `src/seed.js`, `server.js`

**Interfaces:**
- Consumes: `src/db.js`, `src/auth.js`, `src/validators.js`, `src/http.js`
- Produces: `createAppServer({ dbPath, uploadsDir })` in `server.js` and idempotent `seedDatabase(db)` in `src/seed.js`.

- [ ] **Step 1:** Implement `reservations.js` (creation, schedule update, payment logging with balance guard, atomic verify -> single income tx, void payment -> atomic tx void, Complete Handover, Refund & Cancel).
- [ ] **Step 2:** Implement `finances.js` (GCash balance & D/W/M summary, category breakdown, 6-month comparison, Litter & Activity split allocations, per-litter profitability without double-counting, duplicate guard, audit log, 409 lock on reservation-linked entries).
- [ ] **Step 3:** Implement `reminders.js`, `settings.js`, `seed.js`, and `server.js`.

### Task 4: Automated Backend Restriction & Math Test Suite
**Files:**
- Create: `tests/restrictions.test.js`

- [ ] **Step 1:** Write comprehensive `node --test` integration tests covering Auth/Role Isolation, Public Privacy & Export, Cat/Breed/Health/Upload rules, Reservation/Payment/Handover/Refund lifecycle, Finance grouping/centavo split/negative profit/audit log, Live Reminders, and all 5 Review Focus cases.
- [ ] **Step 2:** Run `npm test` and verify 100% pass with 0 failures.

### Task 5: Public & Auth Editorial Frontend (`DESIGN.md` + `logo.jpg`)
**Files:**
- Create: `public/index.html`, `public/styles.css`, `public/api.js`, `public/app.js`, `public/views/publicCatalog.js`, `public/views/publicTerms.js`, `public/views/login.js`

- [ ] **Step 1:** Create `public/index.html` and `public/styles.css` strictly adhering to `DESIGN.md` and `logo.jpg` color tokens.
- [ ] **Step 2:** Create `api.js`, `app.js`, `publicCatalog.js` (catalog + kitten detail + white photo placeholders), `publicTerms.js`, and `login.js`.

### Task 6: Private Owner & Superuser Workspace Views
**Files:**
- Create: `public/views/ownerFinances.js`, `public/views/ownerCats.js`, `public/views/ownerReservations.js`, `public/views/ownerReminders.js`, `public/views/adminConsole.js`

- [ ] **Step 1:** Build `ownerFinances.js` (GCash Current Balance strip, fast entry with Litter/Activity split preview, D/W/M metrics, 2 inline SVG charts, per-litter profitability table, ledger + edit/void + audit log).
- [ ] **Step 2:** Build `ownerCats.js`, `ownerReservations.js`, `ownerReminders.js`, and `adminConsole.js`.

### Task 7: Documentation, Anti-Slop Audit, Live Server & Browser Verification
**Files:**
- Create: `README.md`

- [ ] **Step 1:** Write `README.md` documenting start/test commands, demo accounts, and spec compliance.
- [ ] **Step 2:** Run `npm test` and audit `public/` for zero banned `DESIGN.md` patterns.
- [ ] **Step 3:** Start `node server.js` and run full interactive browser verification across Public, Owner (`hannah`), and Superuser (`admin`) flows; fix any issues found and re-verify.
