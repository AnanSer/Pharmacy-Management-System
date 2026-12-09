-- Run as the project database administrator after applying migrations.
-- Set the login password interactively with psql: \password pharmacy_api
create role pharmacy_api login nosuperuser nocreatedb nocreaterole noinherit;
grant usage on schema pharmacy to pharmacy_api;
grant select on all tables in schema pharmacy to pharmacy_api;
grant usage on all sequences in schema pharmacy to pharmacy_api;
grant insert on pharmacy.staff, pharmacy.sessions, pharmacy.medicines, pharmacy.batches, pharmacy.sales,
  pharmacy.sale_lines, pharmacy.sale_allocations, pharmacy.reversals, pharmacy.reversal_allocations,
  pharmacy.movements, pharmacy.audit, pharmacy.requests, pharmacy.opening_import, pharmacy.daily_closes to pharmacy_api;
grant update (active,password_hash) on pharmacy.staff to pharmacy_api;
grant update (price) on pharmacy.medicines to pharmacy_api;
grant update (lot,sellable,quarantined) on pharmacy.batches to pharmacy_api;
grant delete on pharmacy.sessions to pharmacy_api;
