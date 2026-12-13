# Furvice — Multi-Owner Cattery Catalog, Records & Financial Ledger Design

**Date:** 2026-12-13
**Status:** Draft for Review
**Scope:** Full Project (Public Catalog & Terms + Authenticated Multi-Owner Workspace + SQLite Backend)
**Authoritative Spec Resolution (Option A):** [Restrictions.pdf](file:///home/tpond14s/Desktop/Furvice/Restrictions.pdf) supersedes [Restrictionsvariant.pdf](file:///home/tpond14s/Desktop/Furvice/Restrictionsvariant.pdf) and conflicting sections of [Features.pdf](file:///home/tpond14s/Desktop/Furvice/Features.pdf). Visual design strictly follows [DESIGN.md](file:///home/tpond14s/Desktop/Furvice/DESIGN.md) with colors derived from [logo.jpg](file:///home/tpond14s/Desktop/Furvice/logo.jpg).

---

## 1. Intent & Why

**Furvice** is the web platform hosting **Hannya Cattery** across multiple independent co-owners operating under a single cattery brand (e.g., Hannah now and her sister Claire later). It addresses two core operational problems:

1. **Public Clarity Without Repetitive Inquiries:** Prospective buyers visit a public, no-login catalog modeled after *IN THE GC* to view available and reserved kittens, standardized lineage/health/diet profiles, and official meetup/delivery terms—reducing repetitive Messenger questions without creating buyer accounts or on-site chat.
2. **Private Owner Operations & Cash-Flow Discipline:** Co-owners log in once to manage their own cats, litters, reservations, reminders, and finances independently. The financial workspace—modeled after GCash's quick-view balance and transaction history—replaces manual memory, Canva templates, and Excel spreadsheets with seconds-fast transaction entry, litter and activity expense grouping, per-litter profitability, and a full edit/void audit trail.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Public Catalog & Terms (No Login):** Browse Available and Reserved kittens (plus optional filter for Rehomed kittens and Adult cats), inspect standardized profiles, and read meetup/delivery terms.
- **Strict Multi-Owner Isolation:** Co-owners share the Hannya Cattery public brand while keeping private cat records, medical notes, buyer details, reservations, and finances isolated per owner. Even a `superuser` cannot inspect any owner's private finances.
- **GCash-Style Cash Flow (Top Priority):** Instant balance header (`Current Balance`), one-click `Record Income` / `Record Expense` entry, daily/weekly/monthly income/expense/profit summaries, inline SVG charts (expense breakdown by category and month-over-month comparisons), per-litter profitability accounting for ongoing pregnancy and 3+ month rearing costs, and an immutable edit/void audit log.
- **Litter & Activity Expense Grouping:** Support shared expenses split across a **Litter** group (`Group by cats`, e.g., Litter 1: Cat 1–4) or an **Activity** group (`Group by activity`, e.g., Food: Cats 1–4, Potty Litter: Cats 1–10) with unlimited cats per group.
- **Cat, Kitten & Litter Management:** Dynamic repeatable breed flairs (like Reddit flairs / Discord roles), automatic age calculation, parent/lineage validation, vaccination/deworming logs, release-readiness indicator against the owner's minimum rehoming age (default 3 months / 90 days), and price-excluded record export.
- **Owner-Managed Reservations & CRM:** Track buyer name, optional contact/Messenger handle, reserved kitten, editable reservation fee, agreed release date, and meetup/delivery details; support installments and full payments, automatic remaining-balance math, payment verification that auto-logs income without double-counting, and one-click **Refund & Cancel** that deducts collected funds and returns the kitten to `Available`.
- **Automated Reminders:** Server-computed reminders for vaccination/deworming due dates, weekly unpaid reservation reminders (starting 7 days after reservation), recent potty litter refill and food refill reminders, and upcoming agreed meetup/release dates.
- **Backend-Enforced Restrictions:** Every business rule, role check, privacy filter, duplicate guard, and file upload limit is enforced in Node.js API handlers and SQLite constraints—never in the UI alone.

### Non-Goals
- No buyer accounts, buyer login, or buyer self-cancellation.
- No built-in buyer inquiry chat (buyers contact owners off-platform via Messenger or listed channels; public pages show off-platform contact instructions).
- No weight logs anywhere in the schema or UI.
- No public display of kitten prices (prices are hidden publicly and excluded from exported cat records).
- No fake or AI-generated cat images; unphotographed cats use plain white boxes with centered text.
- No live third-party payment gateway integration (GCash, bank transfer, and cash are manually recorded/verified by the owner).

### Anti-Goals (Strictly Forbidden by `DESIGN.md`)
- Any "AI slop" visual tropes: purple/indigo/violet gradients, glowing background blobs, neon accents, gradient hero text, glassmorphism (`backdrop-filter: blur`), heavy drop shadows, wrapping every text block inside bordered/shaded cards, floating eyebrow pill badges above headlines, pulsing status dots, `01 / 02 / 03` numbered step badges, icons trapped inside rounded tinted squares, default `Inter`/`Roboto` everywhere, emojis in headings or bullet points, or cliché marketing copy ("10x your workflow", "It's not just X, it's Y", "Unleash", "Elevate", "Seamless", "Next-gen").
- Stacked 3-column card grids back-to-back or `rounded-2xl` pill cards.
- Any leak of `price_php`, `medical_notes`, buyer details, or private owner transactions on public routes, exports, or cross-owner/superuser routes.

---

## 3. Authoritative Conflict Resolutions & Delegated Decisions

| Topic | Decision | Source / Call |
|---|---|---|
| Authoritative spec on conflicts | `Restrictions.pdf` wins over `Restrictionsvariant.pdf` and conflicting lines in `Features.pdf` | User selected **Option A** |
| Public kitten prices | **Hidden** publicly and excluded from cat exports; discussed off-platform in chat | `Restrictions.pdf` p.2 |
| Buyer accounts & in-app chat | **None.** Buyers do not log in, cannot cancel, and reach owners off-platform | `Restrictions.pdf` p.2 |
| Weight logs | **None.** Omitted entirely | `Restrictions.pdf` p.2 |
| Buyer contact fields | **Optional** on reservation records (name required or label; phone/Messenger optional) | `Restrictions.pdf` p.1–2 |
| Superuser financial visibility | **Denied.** Superuser cannot view any owner's finances (`403 Forbidden`) | `Restrictions.pdf` p.2 |
| Platform & stack | Node.js `v26` built-in `node:sqlite`, `node:http`, `node:crypto` + modular ES-module HTML/CSS/JS frontend + inline SVG charts (zero npm deps) | Builder/architect call (user delegated) |
| Price changes after reservation | Lock `agreed_price_php` once a reservation is `Confirmed` so balance/refund math stays exact; `Available` kitten prices remain editable | Builder/architect call (unresolved in `Restrictions.pdf` p.2) |
| Superuser (`admin`) capabilities | **Account & Terms Admin only:** can view/create/disable co-owner accounts (`/api/admin/owners`) and edit shared `cattery_terms`, but receives `403 Forbidden` on ALL owner-private routes (`/api/owner/finances*`, `cats*`, `litters*`, `reservations*`, `reminders*`, `breeds*`) | Builder-check resolution (our call, matching `Restrictions.pdf` p.2) |
| Reservation completion & handover | **Explicit Handover:** reaching 100% paid marks `"Paid in Full — Ready for Handover"` while keeping status `Reserved`; owner triggers `Complete Handover` to set reservation `Completed` and cat `Rehomed` | Builder-check resolution (our call) |
| Reservation fee & `release_date` at creation | Creating a reservation sets `reservation_fee_php` as expected target with `0` payment rows (unless owner checks optional "Log fee paid now"). `release_date` may be `NULL` initially for underage kittens, and is strictly required when scheduling handover | Builder-check resolution (our call) |
| Editing/voiding reservation-linked transactions | Reservation-linked income transactions (`linked_transaction_id`) cannot be edited/voided directly in Finances (`409 Conflict`); owners void/correct individual payments in Reservations, which atomically voids the linked transaction and writes `audit_logs` | Builder-check resolution (our call) |
| Separate-home contacts & terms | Shared `cattery_terms` holds Hannya Cattery's baseline hours/fees/checklist; `/kitten/:id` displays the owning co-owner's `display_name`, `pickup_area_note`, `contact_messenger`, and `contact_phone` (falling back to `cattery_terms.off_platform_contact`) | Builder-check resolution (our call, matching `Features.pdf` §1) |
| Required vs. optional fields on add | **Cat minimum:** Name/Code, Breed, Birthday (`<= today`), Parents (or `Unknown`), Vaccination status summary, Picture or Placeholder label. **Litter minimum:** Litter Name, Litter Date (`<= today`), Breed of Parents. Other fields (color, sex, diet, personality, medical notes, papers) may be blank | `Restrictions.pdf` p.1–2 |
| Release readiness age | Default `90` days (3 months), configurable per owner (`rehoming_min_days`) in Settings; warns/flags underage release | `Features.pdf` §4 + `Restrictions.pdf` p.1 |
| Meetup/delivery terms | Seeded with Hannya Cattery's 9:00 AM–4:00 PM schedule, areas, fees, and handover notes; editable by co-owners | `Features.pdf` §1 + `Restrictionsvariant.pdf` p.2 |

---

## 4. Visual Design System (`DESIGN.md` + `logo.jpg`)

Sampled pixel palette from [logo.jpg](file:///home/tpond14s/Desktop/Furvice/logo.jpg): `#FAF4E8` (cream mat), `#312821` (dark roast wordmark), `#AE5932` (terracotta cat), `#BD8E59` (ochre chest/roof accent). Harmonized strictly with `DESIGN.md`:

### Color Tokens (90% Neutral, 3-Role System)
- `--bg-canvas`: `#FAF9F6` (Warm Alabaster page background)
- `--bg-header`: `#FAF4E8` (Warm Cream matching `logo.jpg` background)
- `--bg-surface`: `#FFFFFF` (Pure White — used strictly for photo placeholder boxes, form inputs, modals, and ledger rows)
- `--ink-primary`: `#141413` (Deep Charcoal — never `#000000`)
- `--ink-muted`: `#57534E` (Warm Stone)
- `--border-hairline`: `#E7E5E4` (`1px solid` rules and dividers)
- `--accent`: `#AE5932` (Terracotta from `logo.jpg`; `--accent-hover`: `#8F4523`) — **ONLY** for primary action buttons and active navigation/links
- `--ink-positive`: `#2D6A4F` (Muted forest ink for positive profit / `Available` text)
- `--ink-negative`: `#991B1B` (Muted crimson ink for negative profit / overdue reminders)
- `--chart-secondary`: `#BD8E59` (Warm Ochre from `logo.jpg` for secondary SVG chart bars/series only)

### Typography
- **Headings:** `'Newsreader'`, Georgia, serif (`letter-spacing: -0.02em`, `line-height: 1.1`)
- **Body & UI:** `'Plus Jakarta Sans'`, system-ui, -apple-system, sans-serif (`line-height: 1.6`, `max-width: 65ch` on prose blocks)
- **Numbers & Dates:** `font-variant-numeric: tabular-nums` on all `₱` amounts, balances, ages, and dates.
- **Scale & Separation:** Separate sections with large typographic scale contrast and `1px solid #E7E5E4` hairline rules—not colored boxes or shadows.

### Geometry, Whitespace & Layout Rhythm
- **Sharp Geometry:** `border-radius: 0px` to `4px` (`2px` default; `0px` on structural rules and white placeholder boxes). Small status/breed tags may use subtle `2px–4px` bordered tags (no inflated rounded-2xl cards, no eyebrow pills above headlines).
- **Whitespace:** Public sections use `96px`–`128px` vertical padding; owner workspace uses generous table/section breathing room without cramped dashboard clutter.
- **Break Symmetry:** Alternate layouts on the public page:
  1. Single-column editorial masthead with `logo.jpg` and direct Hannya Cattery summary + single primary CTA.
  2. Asymmetric `40% / 60%` split for Meetup & Delivery Terms summary + active Litter highlights.
  3. Clean `1px`-ruled borderless catalog rows / asymmetric listing layout (not stacked 3-column card grids back-to-back).

### Media & Placeholder Rules
- Serve `/home/tpond14s/Desktop/Furvice/logo.jpg` statically at `/assets/logo.jpg` for the brand header and sign-in page.
- **Mandatory White Placeholder Box:** Whenever a cat or kitten has no uploaded photo (`photo_path` is null), render a pure `#FFFFFF` box with `1px solid #E7E5E4`, `border-radius: 0px`, fixed aspect ratio (`4 / 3`), and centered `#57534E` plain text:
  - Example: `Photo Placeholder — Mochi (Munchkin)`
  - Never render SVG cat drawings, stock photos, or generated cat images.
- Owners may upload real photos (`JPEG`, `PNG`, or `WebP`, `<= 5 MB`, validated by both extension and file magic bytes on the backend).

---

## 5. Architecture & File Layout

```text
/home/tpond14s/Desktop/Furvice/
├── server.js                  # HTTP server, static file + /uploads serving, API router, startup seed
├── package.json               # "type": "module", scripts: start, test
├── data/
│   └── furvice.db             # SQLite database (auto-created on first boot)
├── uploads/                   # Owner-uploaded cat photos (validated magic bytes, <= 5 MB)
├── src/
│   ├── db.js                  # node:sqlite connection (WAL, FK ON), schema migration, helpers
│   ├── auth.js                # scrypt password hashing, session cookie management, role/owner guards
│   ├── validators.js          # Pure validation helpers shared across routes
│   ├── seed.js                # Idempotent seed for Hannya Cattery (Hannah, Claire, Superuser, sample data)
│   └── routes/
│       ├── auth.js            # POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me
│       ├── admin.js           # GET/POST/PATCH /api/admin/owners (superuser only: provision/disable co-owners; 0 access to owner data/finances)
│       ├── public.js          # GET /api/public/kittens, GET /api/public/kittens/:id, GET /api/public/terms, GET /api/public/breeds
│       ├── breeds.js          # GET/POST/DELETE /api/owner/breeds
│       ├── litters.js         # GET/POST/PATCH /api/owner/litters
│       ├── cats.js            # GET/POST/PATCH /api/owner/cats, photo upload, health logs, price-excluded export
│       ├── reservations.js    # GET/POST/PATCH /api/owner/reservations, payments, verify, void-payment, complete, refund-cancel
│       ├── finances.js        # GET /api/owner/finances/summary, ledger, profitability, audit; POST/PATCH/DELETE transactions
│       ├── reminders.js       # GET /api/owner/reminders (computed live)
│       └── settings.js        # GET/PATCH /api/owner/settings, PATCH /api/terms (owners + superuser)
├── public/
│   ├── index.html             # Single-page shell with Google Fonts (Newsreader + Plus Jakarta Sans)
│   ├── styles.css             # Complete DESIGN.md stylesheet
│   ├── api.js                 # Fetch wrapper + error formatting
│   ├── app.js                 # Client router (/ , /kitten/:id, /terms, /login, /owner/*)
│   └── views/
│       ├── publicCatalog.js   # Public catalog, breed/status filters, detail drawer/page, off-platform contact block
│       ├── publicTerms.js     # Meetup & Delivery Terms page
│       ├── login.js           # Clean editorial owner sign-in
│       ├── ownerFinances.js   # GCash-style balance bar, fast entry, litter/activity allocation, SVG charts, per-litter profitability, ledger & audit log
│       ├── ownerCats.js       # Breed flairs, litters, cat/kitten forms, white-box placeholders, photo upload, health logs, export
│       ├── ownerReservations.js # CRM table, live balance calculator, installments, payment verify/void, Complete Handover, Refund & Cancel
│       ├── ownerReminders.js  # Health, weekly unpaid reservation, refill, and release reminders + owner settings + shared terms
│       └── adminConsole.js    # Superuser-only Co-Owner Provisioning + Shared Cattery Terms editor (no owner data or finances)
└── tests/
    └── restrictions.test.js   # Automated backend restriction & calculation tests via node --test
```

---

## 6. SQLite Data Model

All timestamps stored as ISO-8601 strings; dates as `YYYY-MM-DD`; monetary amounts as numeric `REAL` (or integer centavos—using `REAL` rounded to 2 decimals `Math.round(v * 100) / 100` in JS for simplicity, formatted as `₱X,XXX.XX`).

1. **`users`**
   - `id` INTEGER PK, `username` TEXT UNIQUE NOT NULL, `display_name` TEXT NOT NULL, `cattery_name` TEXT NOT NULL DEFAULT `'Hannya Cattery'`, `password_hash` TEXT NOT NULL (`scrypt` salt:hash), `role` TEXT NOT NULL CHECK(`role IN ('owner', 'superuser')`), `is_active` INTEGER NOT NULL DEFAULT 1 CHECK(`is_active IN (0, 1)`), `rehoming_min_days` INTEGER NOT NULL DEFAULT 90, `strict_rehoming_age` INTEGER NOT NULL DEFAULT 0 CHECK(`strict_rehoming_age IN (0, 1)`), `food_refill_days` INTEGER NOT NULL DEFAULT 14, `litter_refill_days` INTEGER NOT NULL DEFAULT 14, `pickup_area_note` TEXT DEFAULT '', `contact_messenger` TEXT DEFAULT '', `contact_phone` TEXT DEFAULT '', `created_at` TEXT NOT NULL.
2. **`sessions`**
   - `token_hash` TEXT PK (SHA-256 of random 32-byte cookie token), `user_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `expires_at` TEXT NOT NULL, `created_at` TEXT NOT NULL.
3. **`breeds`**
   - `id` INTEGER PK, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `name` TEXT NOT NULL, `created_at` TEXT NOT NULL.
   - Unique index on `(owner_id, LOWER(name))` — prevents duplicate breeds per owner while allowing global public filter aggregation by breed name.
4. **`litters`**
   - `id` INTEGER PK, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `litter_name` TEXT NOT NULL, `litter_date` TEXT NOT NULL, `parent_breeds` TEXT NOT NULL, `mother_id` INTEGER REFERENCES `cats(id)`, `father_id` INTEGER REFERENCES `cats(id)`, `notes` TEXT DEFAULT '', `created_at` TEXT NOT NULL.
5. **`cats`**
   - `id` INTEGER PK, `cat_code` TEXT UNIQUE NOT NULL (`CAT-1001` etc.), `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `litter_id` INTEGER REFERENCES `litters(id)` ON DELETE SET NULL, `name` TEXT NOT NULL, `breed_id` INTEGER NOT NULL REFERENCES `breeds(id)`, `color` TEXT DEFAULT '', `sex` TEXT DEFAULT '' CHECK(`sex IN ('', 'Male', 'Female')`), `birth_date` TEXT NOT NULL, `status` TEXT NOT NULL DEFAULT `'Available'` CHECK(`status IN ('Available', 'Reserved', 'Rehomed', 'Adult')`), `mother_id` INTEGER REFERENCES `cats(id)` ON DELETE SET NULL, `father_id` INTEGER REFERENCES `cats(id)` ON DELETE SET NULL, `mother_label` TEXT DEFAULT 'Unknown', `father_label` TEXT DEFAULT 'Unknown', `pedigree_info` TEXT DEFAULT '', `personality` TEXT DEFAULT '', `vaccination_summary` TEXT NOT NULL DEFAULT '', `deworming_summary` TEXT DEFAULT '', `diet` TEXT DEFAULT '', `registration_papers` TEXT DEFAULT '', `medical_notes` TEXT DEFAULT '', `price_php` REAL CHECK(`price_php IS NULL OR price_php >= 0`), `photo_path` TEXT DEFAULT NULL, `placeholder_label` TEXT NOT NULL, `created_at` TEXT NOT NULL, `updated_at` TEXT NOT NULL.
   - Note: `cats` may be added to any Litter group (`litter_id` or via `litter_memberships` if an older cat/activity group references them—specifically, **`litter_id`** links a kitten to its birth litter for per-litter profitability, while a separate **`cat_groups`** / **`cat_group_members`** or inline cat-ID allocation handles `Group by cats` and `Group by activity` with no limit on number of cats). See `transaction_allocations` below so any litter or arbitrary set of cats works cleanly!
6. **`health_logs`**
   - `id` INTEGER PK, `cat_id` INTEGER NOT NULL REFERENCES `cats(id)` ON DELETE CASCADE, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `log_type` TEXT NOT NULL CHECK(`log_type IN ('Vaccination', 'Deworming', 'Vet Checkup')`), `title` TEXT NOT NULL, `administered_date` TEXT NOT NULL, `next_due_date` TEXT DEFAULT NULL, `notes` TEXT DEFAULT '', `created_at` TEXT NOT NULL.
   - **No weight column.**
7. **`reservations`**
   - `id` INTEGER PK, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `cat_id` INTEGER NOT NULL REFERENCES `cats(id)` ON DELETE RESTRICT, `buyer_name` TEXT NOT NULL, `buyer_contact` TEXT DEFAULT '', `agreed_price_php` REAL NOT NULL CHECK(`agreed_price_php >= 0`), `reservation_fee_php` REAL NOT NULL CHECK(`reservation_fee_php >= 0`), `payment_plan` TEXT NOT NULL DEFAULT `'Installment'` CHECK(`payment_plan IN ('Full', 'Installment')`), `status` TEXT NOT NULL DEFAULT `'Confirmed'` CHECK(`status IN ('Confirmed', 'Completed', 'Cancelled')`), `reserved_at` TEXT NOT NULL, `release_date` TEXT DEFAULT NULL, `release_time` TEXT DEFAULT '', `meetup_location` TEXT DEFAULT '', `meetup_notes` TEXT DEFAULT '', `cancelled_at` TEXT DEFAULT NULL, `cancellation_reason` TEXT DEFAULT '', `refunded_amount_php` REAL NOT NULL DEFAULT 0, `created_at` TEXT NOT NULL, `updated_at` TEXT NOT NULL.
   - Partial unique index: `CREATE UNIQUE INDEX idx_one_active_res_per_cat ON reservations(cat_id) WHERE status = 'Confirmed';` — enforces at DB level that at most one active reservation exists per kitten.
8. **`reservation_payments`**
   - `id` INTEGER PK, `reservation_id` INTEGER NOT NULL REFERENCES `reservations(id)` ON DELETE CASCADE, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `payment_kind` TEXT NOT NULL CHECK(`payment_kind IN ('Reservation Fee', 'Installment', 'Full Balance')`), `amount_php` REAL NOT NULL CHECK(`amount_php > 0`), `payment_method` TEXT NOT NULL CHECK(`payment_method IN ('GCash', 'Bank Transfer', 'Cash')`), `paid_date` TEXT NOT NULL, `verified` INTEGER NOT NULL DEFAULT 0 CHECK(`verified IN (0, 1)`), `verified_at` TEXT DEFAULT NULL, `linked_transaction_id` INTEGER UNIQUE REFERENCES `transactions(id)` ON DELETE SET NULL, `is_void` INTEGER NOT NULL DEFAULT 0 CHECK(`is_void IN (0, 1)`), `void_reason` TEXT DEFAULT '', `notes` TEXT DEFAULT '', `created_at` TEXT NOT NULL.
9. **`transactions`**
   - `id` INTEGER PK, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `tx_type` TEXT NOT NULL CHECK(`tx_type IN ('Income', 'Expense')`), `amount_php` REAL NOT NULL CHECK(`amount_php > 0`), `category` TEXT NOT NULL CHECK(`category IN ('Reservation Fee', 'Full Payment', 'Installment', 'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Vet Care', 'Cleaning Supplies', 'Grooming Items', 'Registration Papers', 'Buyer Freebies', 'Refund', 'Other Income', 'Other Expense')`), `payment_method` TEXT NOT NULL CHECK(`payment_method IN ('GCash', 'Bank Transfer', 'Cash')`), `tx_date` TEXT NOT NULL, `description` TEXT DEFAULT '', `grouping_mode` TEXT NOT NULL DEFAULT `'None'` CHECK(`grouping_mode IN ('None', 'Litter', 'Activity')`), `litter_id` INTEGER REFERENCES `litters(id)` ON DELETE SET NULL, `activity_label` TEXT DEFAULT '', `cat_id` INTEGER REFERENCES `cats(id)` ON DELETE SET NULL, `is_void` INTEGER NOT NULL DEFAULT 0 CHECK(`is_void IN (0, 1)`), `void_reason` TEXT DEFAULT '', `created_at` TEXT NOT NULL, `updated_at` TEXT NOT NULL.
10. **`transaction_allocations`**
    - `id` INTEGER PK, `transaction_id` INTEGER NOT NULL REFERENCES `transactions(id)` ON DELETE CASCADE, `cat_id` INTEGER NOT NULL REFERENCES `cats(id)` ON DELETE CASCADE, `litter_id` INTEGER REFERENCES `litters(id)` ON DELETE SET NULL, `allocated_amount_php` REAL NOT NULL CHECK(`allocated_amount_php >= 0`).
    - Enables exact equal split of shared expenses across any chosen litter or activity set of cats (unlimited cats per group, matching `Restrictions.pdf` p.3: e.g., `Food: Cat 1-4 [400]` -> `100` each; `Potty Litter: Cats 1-10 [300]` -> `30` each) and rolls those allocated shares directly into per-litter profitability!
11. **`audit_logs`**
    - `id` INTEGER PK, `owner_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE, `entity_type` TEXT NOT NULL, `entity_id` INTEGER NOT NULL, `action` TEXT NOT NULL CHECK(`action IN ('CREATE', 'UPDATE', 'VOID', 'DELETE', 'REFUND_CANCEL', 'VERIFY_PAYMENT', 'VOID_PAYMENT', 'COMPLETE_HANDOVER')`), `before_json` TEXT DEFAULT NULL, `after_json` TEXT DEFAULT NULL, `note` TEXT DEFAULT '', `created_at` TEXT NOT NULL.
12. **`cattery_terms`**
    - `id` INTEGER PK CHECK(`id = 1`), `meetup_hours` TEXT NOT NULL, `meetup_days` TEXT NOT NULL, `service_areas` TEXT NOT NULL, `delivery_fee_notes` TEXT NOT NULL, `rescheduling_policy` TEXT NOT NULL, `handover_checklist` TEXT NOT NULL, `off_platform_contact` TEXT NOT NULL, `updated_by` INTEGER REFERENCES `users(id)`, `updated_at` TEXT NOT NULL.

---

## 7. Backend-Enforced Restrictions Checklist

Every rule below is enforced in `src/validators.js`, route handlers, and SQLite constraints, returning `400`, `401`, `403`, `404`, or `409` JSON errors with clear messages:

1. **Accounts & Isolation**
   - Protected routes require a valid session cookie (`401` if missing/expired). Persistent cookie lasts 14 days so owners only log in once.
   - Passwords hashed with `crypto.scryptSync` + 16-byte random salt and verified with `crypto.timingSafeEqual`. Never returned in API responses.
   - `role` cannot be changed via any user/settings endpoint (`403`).
   - Every private endpoint scopes queries by `owner_id = req.user.id`. Attempting to read, edit, or delete another owner's cat, litter, reservation, or transaction returns `403`/`404`.
   - `superuser` accounts receive `403 Forbidden` on ALL `/api/owner/*` endpoints (finances, reservations, cats, litters, breeds, reminders, owner settings)—enforcing *"Can the superuser see each owner's finances? No."* and *"Owners can only manage their own cats and finances."* Superusers only access `/api/admin/owners` (list/create/toggle co-owners, never returning passwords or owner business metrics) and `/api/terms` (shared cattery terms).
   - `owner` accounts receive `403 Forbidden` on `/api/admin/*`.
2. **Public Visibility & Privacy**
   - `GET /api/public/kittens` and `GET /api/public/kittens/:id` strip `price_php`, `medical_notes`, buyer details, and financial records. By default returns `Available` and `Reserved` kittens; supports `?status=Rehomed`, `?status=Adult`, or `?status=all` filters and `?breed=` filter.
   - `GET /api/owner/cats/:id/export` downloads a JSON/printable summary card of the cat's profile, pedigree, diet, and vaccination/deworming dates—explicitly **excluding `price_php`** and internal financial records (`Restrictions.pdf` p.2).
3. **Cat Catalogue & Records**
   - Unique `cat_code` generated server-side (`CAT-1001`, etc.); duplicate `cat_code` or duplicate `(owner_id, LOWER(name), birth_date)` rejected with `409`.
   - `birth_date <= today` (local date); dynamic age (`weeks` / `months` / `years`) calculated on server.
   - Single `status` enum (`Available`, `Reserved`, `Rehomed`, `Adult`)—never conflicting multi-statuses.
   - Parent validation: `mother_id !== cat.id`, `father_id !== cat.id`, and if a parent cat record is linked, `parent.birth_date < cat.birth_date`. Unknown parents allowed via `'Unknown'` text.
   - Health logs (`Vaccination`, `Deworming`, `Vet Checkup`): `cat.birth_date <= administered_date <= today`; if `next_due_date` provided, `next_due_date >= administered_date`.
   - Breeds: case-insensitive unique per owner (`409` on duplicate).
   - File upload: multipart/base64 photo upload capped at `5 MB`, allowed extensions `.jpg/.jpeg/.png/.webp`, verified by binary magic bytes (`FF D8 FF`, `89 50 4E 47`, `52 49 46 46 ... 57 45 42 50`).
4. **Reservations & Payments**
   - Only the owning owner can create/approve reservations, log payments, verify payments, or cancel/refund.
   - Cannot reserve a cat whose status is `Reserved`, `Rehomed`, or `Adult` (`409`).
   - Partial unique index + pre-check blocks duplicate active reservations on the same kitten (`409`). One buyer name/contact may reserve multiple different kittens.
   - Buyer contact details are optional (`''` allowed).
   - Editable `reservation_fee_php` (`>= 0` and `<= agreed_price_php`). Creating a reservation records `reservation_fee_php` as the target deposit with `0` rows in `reservation_payments` unless the owner explicitly checks "Log reservation fee paid now" (keeping reservation *approval* independent of *payment* per `Restrictions.pdf` p.2). `agreed_price_php` is locked once the reservation is `Confirmed` (cannot mutate cat `price_php` while `Reserved`).
   - Payment entries require `amount_php > 0` and `total_logged_payments + amount_php <= agreed_price_php` (`400` if negative or exceeding remaining balance).
   - Verifying a payment flips `verified = 1`, sets `verified_at`, and atomically inserts one linked `Income` transaction (`linked_transaction_id` UNIQUE prevents double-counting).
   - Voiding/removing a reservation payment happens from Reservations (`DELETE /api/owner/reservations/:id/payments/:paymentId`): if verified, it atomically voids the linked transaction with an `audit_logs` entry, marks the payment voided/removed from active balance totals (preserved in payment history), and updates remaining balance. Direct `PATCH`/`DELETE` in Finances on a reservation-linked transaction returns `409 Conflict` so ledger and reservation balances never drift.
   - **Complete Handover** (`POST /api/owner/reservations/:id/complete`): explicit owner action when handover occurs (never auto-triggered solely by full payment so fully pre-paid kittens awaiting pickup keep their `Reserved` status and meetup reminder). Requires `release_date` to be set (and if `strict_rehoming_age` is enabled, enforces `(release_date - cat.birth_date) >= rehoming_min_days`), transitions reservation to `Completed` and cat to `Rehomed`, and writes `audit_logs`.
   - **Refund & Cancel** (atomic SQLite transaction): computes `total_verified_paid`, records a `Refund` expense transaction if `total_verified_paid > 0` (deducting what was gained), sets reservation `status = 'Cancelled'` with `cancelled_at` & `refunded_amount_php`, restores `cats.status = 'Available'`, and writes an `audit_logs` entry.
   - `release_date` may be `NULL` when creating a reservation (e.g. an underage kitten whose meetup is not yet scheduled), and is strictly required (`>= reserved_at` and `>= birth_date`) whenever scheduling handover (`PATCH /api/owner/reservations/:id/schedule` or completing handover). Setting an underage `release_date` shows a readiness warning (or blocks with `400` if the owner enabled `strict_rehoming_age`).
5. **Finances & Audit Trail**
   - `amount_php > 0` always. Expenses are stored as positive `amount_php` with `tx_type = 'Expense'` and treated as negative in balance/profit math (`Restrictions.pdf` p.2: *"income (positive) or expenses (negative)"*).
   - `tx_date` must be a valid `YYYY-MM-DD` date (`<= today` or valid date; backdating explicitly allowed per `Restrictions.pdf` p.2).
   - Duplicate guard: rejects creating an identical non-void transaction (`owner_id`, `tx_type`, `amount_php`, `category`, `tx_date`, `description`) within 10 seconds unless `allow_duplicate: true` is explicitly passed or values differ.
   - Available balance (`SUM(Income) - SUM(Expense)` across non-void transactions) and net profit may go negative (`Restrictions.pdf` p.2: *"Can expenses exceed available funds? Yes."*).
   - Shared expense allocation: when `grouping_mode` is `'Litter'` (select a litter -> splits equally across all cats in that litter) or `'Activity'` (select activity label e.g. `Food` or `Potty Litter` + any set of cats -> splits equally across selected cats), `transaction_allocations` records each cat's share (`allocated_amount_php`) and its `litter_id`. Per-litter profitability aggregates:
     - **Litter Earnings:** Verified reservation/payment income + direct litter income.
     - **Litter Costs:** Direct litter expenses + sum of `transaction_allocations.allocated_amount_php` for cats belonging to that litter (including pre-birth pregnancy costs assigned directly to the litter and 3+ month rearing costs).
     - **Net Profit:** `Earnings - Costs`.
   - Every `UPDATE` or `VOID` on a transaction writes `before_json` and `after_json` into `audit_logs` and never erases history.

---

## 8. Automated Reminders Logic (`GET /api/owner/reminders`)

Computed dynamically from current database state (so rescheduling or cancelling a reservation or logging a refill immediately updates reminders):
1. **Vaccination & Deworming Schedules:** Reads latest `health_logs` per cat with `next_due_date IS NOT NULL`; flags `Overdue` (`next_due_date < today`) and `Due Soon` (`today <= next_due_date <= today + 7 days`).
2. **Weekly Unpaid Reservation Reminders:** For every `Confirmed` reservation where `verified_paid < agreed_price_php`, computes days since `reserved_at`. Triggers on day 7, 14, 21, ... (`days_elapsed >= 7`), showing unpaid balance and week count (`Week 1`, `Week 2`, etc.) (`Restrictions.pdf` p.2).
3. **Potty Litter & Food Refill Reminders:** Checks the owner's most recent non-void `Potty Litter` transaction and most recent `Food - Wet`/`Food - Dry`/`Food - Treats` transaction. If `days_since_last >= owner.litter_refill_days` (or `food_refill_days`), triggers a refill reminder.
4. **Upcoming Meetup / Release Dates:** For `Confirmed` reservations with `release_date` within the next 7 days (or today), shows buyer, kitten, time, and location; automatically clears if `Cancelled` or updates when `release_date` changes.

---

## 9. UI Views & User Flows

### Public Routes (No Login Required)
1. **Public Catalog (`/`):**
   - Header: `/assets/logo.jpg` + **Furvice** / **Hannya Cattery** wordmark + clean text links (`Catalog`, `Meetup & Delivery Terms`, `Owner Sign-In`).
   - Editorial Hero (`96px` vertical breathing room): Plain-English intro stating what Hannya Cattery offers, current available/reserved count, and off-platform inquiry note (Messenger/phone—no account needed).
   - Filter bar: Status filter (`Available & Reserved` default, `Rehomed`, `Adult Cats`, `All`) + dynamic Breed flair chips (`Munchkin`, `Scottish Fold`, `British Shorthair`, `Ragdoll`, etc.).
   - Listing layout: Clean `1px`-ruled editorial rows / asymmetric `40% / 60%` detail cards with white-box photo placeholders (`Photo Placeholder — [Name]`), status tag, breed flair, age, sex, vaccination summary, and `View Details` link. **No prices displayed.**
2. **Kitten Detail View (`/kitten/:id`):**
   - White-box placeholder or uploaded photo on left (`40%`), structured `1px`-ruled specification table on right (`60%`): Breed, Color, Sex, Age & Birth Date, Parents & Pedigree, Personality, Vaccination & Deworming status, Current Diet, Registration Papers, and an "Inquire Off-Platform" block showing the owning co-owner (`display_name`, `pickup_area_note`, `contact_messenger`, `contact_phone`, with fallback to `cattery_terms.off_platform_contact`). **No price, no medical notes.**
3. **Meetup & Delivery Terms (`/terms`):**
   - Displays current `cattery_terms` (9:00 AM–4:00 PM schedule, service areas, delivery fees, rescheduling rules, handover checklist) in single-column editorial prose (`max-width: 65ch`).
4. **Owner Sign-In (`/login`):**
   - Centered, unboxed editorial form on `#FAF9F6` with `logo.jpg`, username/password inputs, and a subtle "Demo Co-Owner Accounts" reference block (Hannah, Claire, Superuser) for easy evaluation.

### Private Owner Workspace (`/owner/*`)
Top workspace bar shows active co-owner name (`Hannah — Hannya Cattery`), clean single-line tab nav (`Finances`, `Cats & Litters`, `Reservations`, `Reminders & Terms`), and `Log Out`.
1. **Finances (Default Tab — Top Priority):**
   - **GCash-Style Balance Strip:** Large tabular `Current Balance` (`₱X,XXX.XX`, turns `--ink-negative` if negative), plus two crisp action buttons: `Record Income` (terracotta `#AE5932`) and `Record Expense` (charcoal outline `#141413`).
   - **Fast Transaction Drawer/Form:** Type, Amount (`₱`), Category (grouped Income vs Expense categories), Payment Method (`GCash`, `Bank Transfer`, `Cash`), Date (defaults to today, backdating supported), Grouping Mode (`None`, `Litter Group`, or `Activity Group` with multi-cat selector + live equal-split preview), and Description.
   - **Period Summaries:** Clean hairline-divided metrics for **Today**, **This Week**, and **This Month** (Income / Expenses / Net Profit).
   - **Inline SVG Charts (asymmetric 2-column split):**
     - Left: Horizontal bar chart of Expense Breakdown by Category (`#AE5932` & `#BD8E59` bars, crisp tabular labels).
     - Right: Month-over-Month Income vs. Expenses comparison bar chart (last 6 months).
   - **Per-Litter Profitability Table:** Litter Name, Birth Date, Direct + Allocated Costs, Verified Earnings, Net Profit (`#2D6A4F` or `#991B1B`).
   - **Transaction Ledger + Audit Log:** Searchable/filterable ledger with Edit (`PATCH`) and Void (`DELETE` / soft-void with reason) actions, plus collapsible Edit & Void Audit History showing before/after changes.
2. **Cats & Litters Tab:**
   - **Dynamic Breed Flairs Bar:** Add or remove custom breeds with one click; reflected immediately in cat forms and public catalog filters.
   - **Litters Section:** Create/edit litters (`Litter Name`, `Litter Date`, `Breed of Parents`, optional Mother/Father), expand to see littermates and litter cost summary.
   - **Cats & Kittens Roster:** Add/edit cat profiles, upload real photo (validated `<= 5 MB`) or keep white-box placeholder, view calculated age + Release Readiness badge (`Ready >= 90d` vs `Under 3 Months`), add Vaccination/Deworming/Checkup logs, and click **Export Cat Sheet** (prints/downloads shareable profile with `price_php` and private `medical_notes` excluded).
3. **Reservations Tab (CRM):**
   - Create reservation on an `Available` kitten: Buyer Name, optional Contact/Messenger, Editable Reservation Fee (default e.g. `₱3,000`, editable to any valid amount `0..price`), Payment Plan (`Full` or `Installment`), Agreed Release Date/Time/Location.
   - **Live Balance Calculator:** Displays `Agreed Price`, `Verified Paid`, `Pending Unverified`, and `Remaining Balance` automatically.
   - **Payments Panel:** Log installment/fee/balance payments (`GCash`, `Bank Transfer`, `Cash`), click **Verify Payment** (auto-creates linked income transaction once), **Void Payment** (safely voids payment + linked transaction), **Complete Handover** (transitions to `Completed` / `Rehomed` when handed over), or **Refund & Cancel** (deducts verified total via Refund expense and returns kitten to `Available`).
   - Shows Reservation & Cancellation History table below.
4. **Reminders & Settings Tab:**
   - Four clean rule-separated reminder feeds: Health Due/Overdue, Unpaid Reservations (Weekly from Day 7), Food & Potty Litter Refill Alerts, Upcoming Releases/Meetups.
   - Owner Settings (`rehoming_min_days`, `strict_rehoming_age`, `food_refill_days`, `litter_refill_days`, `pickup_area_note`, Messenger/phone contact) and editable shared Meetup & Delivery Terms.

### Superuser Admin Workspace (`/admin`)
- Accessible only to `role = 'superuser'`; displays **Co-Owner Provisioning** (list/create/disable co-owner accounts for Hannya Cattery) and **Shared Meetup & Delivery Terms** editor—with zero access to any owner's cats, reservations, or finances.

---

## 10. Seed Data (Idempotent First-Boot)

To make evaluation immediate without fake cat images:
- **Users:**
  - `hannah` / `hannya2026` (`owner`, Hannah Reyes — Hannya Cattery)
  - `claire` / `hannya2026` (`owner`, Claire Reyes — Hannya Cattery, demonstrating strict multi-owner isolation)
  - `admin` / `admin2026` (`superuser`, Platform Admin — blocked from all financial endpoints)
- **Breeds, Litters & Cats:**
  - Hannah has 3 breeds (`Munchkin`, `Scottish Fold`, `British Shorthair`), 2 litters (`Autumn Fold Litter`, `Cream Munchkin Litter`), 2 adult parent cats, and 5 kittens across `Available`, `Reserved`, and `Rehomed` statuses—all rendered with crisp white photo placeholder boxes.
  - Claire has 1 breed (`Ragdoll`), 1 litter (`Winter Ragdoll Litter`), and 2 kittens (visible on public catalog, isolated privately).
- **Finances, Reservations & Health Logs:**
  - Pre-populated income and expenses across `Food - Wet`, `Potty Litter`, `Vet Care`, `Buyer Freebies`, including a shared `Potty Litter` Activity expense split across multiple cats and a `Litter` expense, 1 active `Confirmed` installment reservation (>7 days old so the weekly unpaid reminder fires immediately), 1 upcoming vaccination due in 3 days, and seeded Meetup & Delivery Terms (`9:00 AM – 4:00 PM`).

---

## 11. What's Left to the Builder

- Exact CSS media queries and responsive table stacking rules while honoring `DESIGN.md`.
- Exact SVG axis tick rounding and responsive viewBox scaling for the two financial charts.
- Exact HTTP validation error wording and toast/inline feedback placement.
- Exact `tests/restrictions.test.js` test cases covering every item in Section 7.
