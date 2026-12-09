begin;

create schema pharmacy;
revoke all on schema pharmacy from public;
set local search_path = pharmacy, pg_catalog;

create table staff (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (email = lower(email)),
  name text not null,
  password_hash text not null,
  role text not null check (role in ('manager','cashier')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  staff_id uuid not null references staff(id),
  expires_at timestamptz not null
);
create index sessions_staff on sessions(staff_id);

create table medicines (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  name text not null,
  category text not null,
  selling_unit text not null,
  purchase_unit text not null,
  units_per_purchase integer not null check (units_per_purchase > 0),
  price integer not null check (price >= 0),
  reorder_level integer not null check (reorder_level >= 0),
  created_at timestamptz not null default now()
);

create table batches (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references medicines(id),
  lot text not null,
  expiry date not null,
  sellable integer not null default 0 check (sellable >= 0),
  quarantined integer not null default 0 check (quarantined >= 0),
  unique (medicine_id, lot)
);
create index batches_allocation on batches(medicine_id, expiry, id);

create table sales (
  id uuid primary key default gen_random_uuid(),
  receipt bigint generated always as identity unique,
  staff_id uuid not null references staff(id),
  business_date date not null,
  created_at timestamptz not null default now(),
  currency text not null,
  total integer not null check (total >= 0),
  payment text not null check (payment in ('cash','card','mobile','other'))
);
create index sales_business_date on sales(business_date);

create table sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id),
  medicine_id uuid not null references medicines(id),
  name text not null,
  selling_unit text not null,
  quantity integer not null check (quantity > 0),
  unit_price integer not null check (unit_price >= 0),
  unique (sale_id, medicine_id)
);

create table sale_allocations (
  line_id uuid not null references sale_lines(id),
  batch_id uuid not null references batches(id),
  quantity integer not null check (quantity > 0),
  primary key (line_id, batch_id)
);

create table reversals (
  id uuid primary key default gen_random_uuid(),
  refund bigint generated always as identity unique,
  sale_id uuid not null references sales(id),
  staff_id uuid not null references staff(id),
  business_date date not null,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('return','void')),
  reason text not null,
  total integer not null check (total >= 0),
  payment text not null check (payment in ('cash','card','mobile','other'))
);
create index reversals_sale on reversals(sale_id);
create index reversals_business_date on reversals(business_date);

create table reversal_allocations (
  reversal_id uuid not null references reversals(id),
  line_id uuid not null,
  batch_id uuid not null,
  quantity integer not null check (quantity > 0),
  disposition text not null check (disposition in ('sellable','quarantine','write_off')),
  primary key (reversal_id, line_id, batch_id),
  foreign key (line_id, batch_id) references sale_allocations(line_id, batch_id)
);
create index reversal_allocations_line on reversal_allocations(line_id, batch_id);

create table movements (
  id bigint generated always as identity primary key,
  batch_id uuid not null references batches(id),
  staff_id uuid not null references staff(id),
  created_at timestamptz not null default now(),
  business_date date not null,
  kind text not null check (kind in ('opening','receipt','sale','correction','return','void')),
  quantity integer not null check (quantity > 0),
  sellable_delta integer not null,
  quarantine_delta integer not null,
  reason text not null,
  reference uuid
);
create index movements_business_date on movements(business_date);
create index movements_batch on movements(batch_id);

create table audit (
  id bigint generated always as identity primary key,
  staff_id uuid not null references staff(id),
  created_at timestamptz not null default now(),
  action text not null,
  target text not null,
  details jsonb not null default '{}'
);

create table requests (
  staff_id uuid not null references staff(id),
  key uuid not null,
  fingerprint text not null,
  result jsonb not null,
  primary key (staff_id, key)
);

create table opening_import (
  id boolean primary key default true check (id),
  staff_id uuid not null references staff(id),
  created_at timestamptz not null default now(),
  count_reference text not null
);

create table daily_closes (
  business_date date primary key,
  staff_id uuid not null references staff(id),
  created_at timestamptz not null default now(),
  totals jsonb not null,
  counted jsonb not null,
  notes text not null
);

commit;
