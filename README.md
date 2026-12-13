# Furvice — Hannya Cattery Platform (by SurrealArts)

**Furvice** is a multi-owner cattery web application hosting **Hannya Cattery**, combining a no-login public kitten catalog and meetup/delivery terms page with isolated private co-owner workspaces centered on fast cash-flow management, litter/activity expense splitting, cat & breeding records, reservations, and automated reminders.

## Quick Start

Requires **Node.js v22+** (tested on Node v26.15.0, zero external npm dependencies).

```bash
# Start the web server (creates data/furvice.db and seeds demo data on first boot)
npm start
```

Open `http://127.0.0.1:3000` in your browser.

## Run Automated Backend Restriction Tests

```bash
npm test
```

## Demo Accounts (Pre-Seeded)

| Role | Username | Password | Scope |
|---|---|---|---|
| Co-Owner 1 (Hannah Reyes) | `hannah` | `hannya2026` | Full access to Hannah's cats, litters, reservations, reminders, and finances |
| Co-Owner 2 (Claire Reyes) | `claire` | `hannya2026` | Separate-home co-owner; strictly isolated from Hannah's private data |
| Superuser (Platform Admin) | `admin` | `admin2026` | Account provisioning & shared terms only (`403` on all owner finances/records) |

## Authoritative Spec & Design Compliance

- **Spec Resolution:** Follows the project's `Restrictions.pdf` ruleset (see [Design Spec](docs/superpowers/specs/2026-12-13-furvice-design.md)): public kitten prices are hidden, buyers do not have website accounts or on-site chat, weight logs are omitted, buyer contact fields are optional, and superusers are blocked from viewing any owner's finances.
- **Visual Rules:** Built strictly per [DESIGN.md](DESIGN.md) using the warm alabaster, deep charcoal, and terracotta palette sampled from [logo.jpg](logo.jpg), paired `'Newsreader'` + `'Plus Jakarta Sans'` typography, sharp `0px–2px` geometry, and plain white text boxes for all unphotographed cat placeholders (no fake cat images).
- **Backend Enforcement:** Every restriction (ownership scoping, role locks, price lock on active reservations, single active reservation per kitten, payment balance ceiling, atomic payment verification & refund-cancel, edit/void audit trail, magic-byte + 5 MB image validation) is enforced in Node.js API routes and SQLite constraints.
