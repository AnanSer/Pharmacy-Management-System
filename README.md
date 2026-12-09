# Lotus Pharmacy

Single-location pharmacy inventory and point of sale for manual receiving, inventory counts, and payment entry. The demo uses fictional data, Ethiopian birr (ETB), and the Africa/Addis_Ababa business timezone.

## Run the demo locally

Use Node.js 22+, npm, and an empty PostgreSQL database reserved for the demo.

1. Install dependencies with `npm ci` in both `backend/` and `frontend/`.
2. Create the database and apply each SQL migration in `backend/supabase/migrations/` in filename order. For the first release, run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/supabase/migrations/20261209000100_initial_inventory.sql` from the repository root.
3. Copy `backend/.env.example` to `backend/.env`, then set `DATABASE_URL` to your demo connection string. Keep `APP_ENV=demo`, `ENABLE_DEMO_LOGIN=true`, and set `WEB_ORIGIN` to the URL you will open.
4. From `backend/`, run `npm run bootstrap -- --demo` once, then `npm start`.
5. From `frontend/`, run `npm run dev` and open [the local workspace](http://localhost:5173). Select **Demo manager** or **Demo cashier**.

For a blank opening-import pilot, create a fresh demo database, apply the migration, set `ENABLE_DEMO_LOGIN=false`, and run `npm run bootstrap` with a chosen `BOOTSTRAP_EMAIL` and `BOOTSTRAP_PASSWORD`. This creates a manager without any stock. Bootstrap accepts an empty staff directory only.

## Verify a change

- `npm run build` in `frontend/` checks the production web bundle.
- Create another empty PostgreSQL database, apply the migrations, and run `npm test` from `backend/` with `TEST_DATABASE_URL` pointing to that database. The test creates records and checks CSV preview and import, purchase conversions, expired stock, concurrent checkout, repeated submissions, corrections, partial returns, voids, daily close, exports, and staff revocation. Use a newly migrated database for a fresh run. Set `TEST_PORT` if port 3301 is occupied.
- [Deployment and recovery](docs/deployment.md) covers production, migration validation, backups and the hosted restore drill.
- [Staff and pilot guide](docs/staff-and-pilot.md) covers store procedures, printer testing and launch sign-off.

## Inventory and checkout behavior

Each SKU sells in one fixed unit and can have a separate purchase unit with an integer conversion. Each batch stores a lot number, expiry, regular balance, and quarantine balance. Checkout selects the earliest-expiring eligible units. The current policy excludes batches starting on their printed expiry date. Confirm how the pharmacy interprets expiry dates, including month-only labels, before entering live stock.

A sale snapshots line prices and selling units and commits its allocations and stock movements together. A retry with the same request key and contents returns the saved result. Managers can reverse specific original batch allocations and choose quarantine, write-off, or sellable stock. A same-day void reverses an entire receipt that has no prior reversal. Register refunds are recorded against their original payment method.

Managers receive and correct stock, maintain prices, manage staff, export reports, and close a business day. Cashiers can create sales and view their own receipts. Closing locks new activity for that business date. Negative payment totals can occur when refunds from earlier sales exceed that day’s sales.

Money is stored in integer minor units. CSV report amount fields are also in minor units. The app records manually collected payment methods and prints an internal sales record. Ethiopian fiscal configuration and the client’s approved receipt process are release conditions.
