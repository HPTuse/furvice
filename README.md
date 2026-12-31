# Furvice — Cattery Platform 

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
| Co-Owner 2 (Claire Reyes) | `claire` | `hannya2026` | Separate-home co-owner with a separate sign-in; strictly isolated from Hannah's private data |
| Superuser (Platform Admin) | `admin` | `admin2026` | Account provisioning & shared terms only (`403` on all owner finances/records) |

New owners are added only by the Superuser. One owner can never switch to, or see the money of, another owner.

## Accounts, Wallets and Records

- **Accounts:** Each owner has a main account and can add sub-accounts (a name and an optional picture, no password) from the menu at the bottom of the sidebar. Every account has its own income, expenses, wallets, transfers and reports. Cats, litters, pregnancies, reservations, budgets, goals, reminders and settings are shared by all accounts of the same owner.
- **Unassigned money:** A record saved without a payment method is kept as **Unassigned** until a wallet is chosen in Reports > Account Balances or in Transactions.
- **Pregnant cats:** In Catalog > Pregnant, **Has Given Birth** creates a new litter with the kittens linked to their parents.
- **Passed Away:** These cats keep all their records but cannot be reserved, shared or included in health alerts.
- **Sign-in protection:** After 5 wrong passwords in a row for one username, sign-in is blocked for 5 minutes.

## Authoritative Spec & Design Compliance

- **Spec Resolution:** Follows the project's `Restrictions.pdf` ruleset (see [Design Spec](docs/superpowers/specs/2026-12-13-furvice-design.md)): public kitten prices are hidden, buyers do not have website accounts or on-site chat, weight logs are omitted, buyer contact fields are optional, and superusers are blocked from viewing any owner's finances.
- **Visual Rules:** Built strictly per [DESIGN.md](DESIGN.md) using the warm alabaster, deep charcoal, and terracotta palette sampled from [logo.jpg](logo.jpg), paired `'Newsreader'` + `'Plus Jakarta Sans'` typography, sharp `0px–2px` geometry, and plain white text boxes for all unphotographed cat placeholders (no fake cat images).
- **Backend Enforcement:** Every restriction (ownership scoping, role locks, price lock on active reservations, single active reservation per kitten, payment balance ceiling, atomic payment verification & refund-cancel, edit/void audit trail, magic-byte + 5 MB image validation) is enforced in Node.js API routes and SQLite constraints.
