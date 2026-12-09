import pg from 'pg';

const env = process.env;
const environment = env.APP_ENV || 'demo';
if (!['demo','production'].includes(environment) || (env.RENDER === 'true' && !env.APP_ENV)) {
  throw new Error('Set APP_ENV to demo or production.');
}
const production = environment === 'production';
export const config = {
  production,
  name: env.STORE_NAME || 'Lotus Pharmacy',
  address: env.STORE_ADDRESS || 'Addis Ababa, Ethiopia · Demo location',
  currency: env.CURRENCY || 'ETB',
  timezone: env.STORE_TIMEZONE || 'Africa/Addis_Ababa',
  origin: env.WEB_ORIGIN || 'http://localhost:5173',
  checkout: production ? env.APP_CHECKOUT_ENABLED === 'true' : env.APP_CHECKOUT_ENABLED !== 'false'
};

if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting.');
if (production) {
  for (const key of ['WEB_ORIGIN','STORE_NAME','STORE_ADDRESS','CURRENCY','STORE_TIMEZONE','DATABASE_CA_BASE64']) {
    if (!env[key]) throw new Error(`Set ${key} for production.`);
  }
  if (!config.origin.startsWith('https://') || new URL(config.origin).origin !== config.origin) {
    throw new Error('WEB_ORIGIN must be the exact HTTPS origin.');
  }
  const url = new URL(env.DATABASE_URL);
  if (['sslmode','sslcert','sslkey','sslrootcert'].some(key => url.searchParams.has(key))) {
    throw new Error('Remove SSL query parameters and configure DATABASE_CA_BASE64.');
  }
}
if (!/^[A-Z]{3}$/.test(config.currency)) throw new Error('Set a three-letter CURRENCY.');
if (new Intl.NumberFormat('en', { style: 'currency', currency: config.currency }).resolvedOptions().maximumFractionDigits !== 2) {
  throw new Error('This release supports currencies with two minor-unit digits.');
}
new Intl.DateTimeFormat('en', { timeZone: config.timezone });

const pgTypes = pg.types;
pgTypes.setTypeParser(1082, value => value);

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  ssl: env.DATABASE_CA_BASE64 ? {
    ca: Buffer.from(env.DATABASE_CA_BASE64, 'base64').toString('utf8'),
    rejectUnauthorized: true
  } : undefined,
  max: 10,
  connectionTimeoutMillis: 5000,
  query_timeout: 20000
});
pool.on('error', error => console.error('Idle database connection failed', error.code || 'UNKNOWN'));

export class Problem extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function transaction(work, readOnly = false) {
  const client = await pool.connect();
  try {
    await client.query(readOnly ? 'begin isolation level repeatable read read only' : 'begin');
    await client.query(`set local search_path=pharmacy,pg_catalog;
      set local statement_timeout='15s';
      set local idle_in_transaction_session_timeout='15s'`);
    // One write at a time for this single location. Acquired before reading any mutable stock or access state.
    if (!readOnly) await client.query('select pg_advisory_xact_lock(561822, 1)');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function one(db, sql, args) {
  return (await db.query(sql, args)).rows[0];
}

export async function today(db) {
  return (await one(db, "select (now() at time zone $1)::date as day", [config.timezone])).day;
}

export async function requireOpen(db, date) {
  if (await one(db, 'select 1 from daily_closes where business_date=$1', [date])) {
    throw new Problem(409, 'This business day is closed.');
  }
}

export async function audit(db, staffId, action, target, details = {}) {
  await db.query('insert into audit (staff_id,action,target,details) values ($1,$2,$3,$4)',
    [staffId, action, String(target), details]);
}

export async function movement(db, staff, date, batch, kind, quantity, sellable, quarantine, reason, reference = null) {
  const updated = await one(db, `update batches set sellable=sellable+$2, quarantined=quarantined+$3
    where id=$1 and sellable::bigint+$2 between 0 and 2147483647
    and quarantined::bigint+$3 between 0 and 2147483647 returning id`, [batch, sellable, quarantine]);
  if (!updated) throw new Problem(409, 'This stock change would put the batch outside its allowed balance.');
  await db.query(`insert into movements
    (batch_id,staff_id,business_date,kind,quantity,sellable_delta,quarantine_delta,reason,reference)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [batch, staff, date, kind, quantity, sellable, quarantine, reason, reference]);
}
