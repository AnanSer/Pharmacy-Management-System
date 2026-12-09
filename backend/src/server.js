import { createHash, createHmac } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { audit, config, one, pool, Problem, today, transaction } from './db.js';
import { passwordHash, requireManager, session, signIn } from './auth.js';
import { addMedicine, batches, catalog, correct, receive, updatePrice } from './inventory.js';
import { checkout, receipt, recentSales, reverse } from './sales.js';
import { closeDay, csv, queries, report } from './reports.js';
import { columns, importOpening, preview } from './import.js';
import { amount, catalogItem, date, email, id, label, password, payment, quantity, reason } from './validation.js';

const app = express();
app.disable('x-powered-by');
if (config.production) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' });
  const origin = req.get('origin');
  if (origin && origin !== config.origin) return res.status(403).json({ error: 'Origin is not allowed.' });
  if (origin) res.set('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS') return res.set({
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS'
  }).sendStatus(204);
  next();
});
app.use(express.json({ limit: '700kb' }));

const meta = { name: config.name, address: config.address, currency: config.currency,
  timezone: config.timezone, demo: !config.production, demoLogin: !config.production && process.env.ENABLE_DEMO_LOGIN === 'true',
  checkout: config.checkout };
app.get('/api/config', (req,res) => res.json(meta));
app.get('/api/health', async (req,res) => {
  try {
    await pool.query('select 1 from pharmacy.staff limit 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

const attempts = new Map();
setInterval(() => {
  for (const [key, entry] of attempts) if (entry.until <= Date.now()) attempts.delete(key);
}, 60000).unref();

app.post('/api/login', async (req,res) => {
  const input = z.object({ email, password: z.string().min(1).max(128) }).parse(req.body);
  const key = req.ip;
  const prior = attempts.get(key);
  const entry = prior?.until > Date.now() ? prior : { count: 0, until: Date.now()+600000 };
  if (entry.count >= 25 || (!prior && attempts.size >= 10000)) throw new Problem(429, 'Too many sign-in attempts. Try again later.');
  entry.count++;
  attempts.set(key, entry);
  const result = await signIn(input.email, input.password);
  entry.count = Math.max(0, entry.count - 1);
  res.json(result);
});

function read(path, handler, manager = false) {
  app.get('/api' + path, async (req,res) => {
    const result = await transaction(async db => {
      const staff = await session(db, req.get('authorization'));
      if (manager) requireManager(staff);
      return handler(db, staff, req);
    }, true);
    if (result?.export) {
      return res.attachment(result.filename).type('text/csv').send(result.export);
    }
    res.json(result);
  });
}

function write(method, path, schema, handler, manager = false) {
  app[method]('/api' + path, async (req,res) => {
    const actor = await session(pool, req.get('authorization'));
    const key = id.parse(req.get('idempotency-key'));
    const input = schema.parse(req.body);
    const sensitive = Object.hasOwn(input,'password');
    const digest = sensitive
      ? createHmac('sha256',req.get('authorization'))
      : createHash('sha256');
    const fingerprint = digest.update(JSON.stringify([method,req.path,input])).digest('hex');
    const result = await transaction(async db => {
      const staff = await session(db, req.get('authorization'));
      if (staff.id !== actor.id) throw new Problem(401, 'Sign in to continue.');
      if (manager) requireManager(staff);
      const prior = await one(db, 'select * from requests where staff_id=$1 and key=$2', [staff.id,key]);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Problem(409, 'This request key was already used for a different action.');
        return prior.result;
      }
      const saved = await handler(db,staff,input,req);
      await db.query('insert into requests values ($1,$2,$3,$4)', [staff.id,key,fingerprint,saved]);
      return saved;
    });
    res.json(result);
  });
}

app.post('/api/logout', async (req,res) => {
  await transaction(async db => {
    const staff = await session(db, req.get('authorization'));
    await db.query('delete from sessions where token_hash=$1', [staff.tokenHash]);
  });
  res.sendStatus(204);
});

read('/workspace', async (db,staff) => {
  const day = await today(db);
  const inventory = await catalog(db,day);
  const stock = await batches(db,day);
  const sales = await recentSales(db,day,staff);
  const summary = staff.role === 'manager' ? await report(db,day) : null;
  const closed = summary ? Boolean(summary.close) : Boolean(await one(db,'select 1 from daily_closes where business_date=$1',[day]));
  const trend = staff.role === 'manager' ? (await db.query(`with days as (
    select $1::date - lag as day from generate_series(6,0,-1) lag
  ) select day, coalesce((select sum(total) from sales where business_date=day),0) as gross,
    coalesce((select sum(total) from reversals where business_date=day),0) as refunds from days order by day`, [day])).rows : [];
  const { tokenHash, ...profile } = staff;
  return { day, staff: profile, inventory, batches: stock, sales, summary, trend, closed };
});
write('post','/medicines',catalogItem,addMedicine,true);
write('patch','/medicines/:id/price',z.object({ price: amount }),
  (db,s,input,req) => updatePrice(db,s,id.parse(req.params.id),input.price),true);
write('post','/receiving',z.object({
  medicine_id:id, lot:label.transform(value => value.toUpperCase()), expiry:date, quantity,
  unit:z.enum(['selling','purchase']), disposition:z.enum(['sellable','quarantine']), reason
}), (db,s,input) => receive(db,s,input),true);
write('post','/corrections',z.object({
  batch_id:id, expected_sellable:amount, expected_quarantined:amount, sellable:amount, quarantined:amount, reason
}),correct,true);
write('post','/sales',z.object({
  payment, lines:z.array(z.object({ medicine_id:id, quantity, unit_price:amount })).min(1).max(100)
}),checkout);
read('/sales',async (db,staff,req) => recentSales(db,req.query.day ? date.parse(req.query.day) : await today(db),staff));
read('/sales/:id',async (db,staff,req) => {
  const result = await receipt(db,id.parse(req.params.id));
  if (result.staff_id !== staff.id) requireManager(staff);
  return result;
});
const disposition = z.enum(['sellable','quarantine','write_off']);
write('post','/sales/:id/reversals',z.discriminatedUnion('kind',[
  z.object({ kind:z.literal('void'),reason,disposition }),
  z.object({ kind:z.literal('return'),reason,allocations:z.array(z.object({
    line_id:id,batch_id:id,quantity,disposition
  })).min(1).max(500) })
]), (db,s,input,req) => reverse(db,s,id.parse(req.params.id),input),true);

const csvInput = z.string().min(1).max(600000);
app.post('/api/import/preview', async (req,res) => {
  res.json(await transaction(async db => {
    requireManager(await session(db,req.get('authorization')));
    return preview(db,z.object({csv:csvInput}).parse(req.body).csv);
  },true));
});
read('/import/template', () => ({ filename:'opening-stock.csv', export:csv(columns) }), true);
write('post','/import',z.object({ csv:csvInput,count_reference:reason,reconciled:z.literal(true) }),importOpening,true);

read('/reports/:day',async (db,s,req) => {
  const day = date.parse(req.params.day);
  const summary = await report(db,day);
  const sales = await recentSales(db,day);
  const movements = await db.query(queries.movements,[day]);
  const refunds = await db.query(queries.refunds,[day]);
  const activity = await db.query(queries.audit,[day,config.timezone]);
  return { ...summary,sales,movements:movements.rows,refunds:refunds.rows,audit:activity.rows };
},true);
const confirmed = z.number().int().min(-9999999999999).max(9999999999999);
const paymentTotals = z.object({ cash:confirmed,card:confirmed,mobile:confirmed,other:confirmed });
write('post','/close',z.object({ day:date,
  counted:paymentTotals, expected:paymentTotals,
  notes:z.string().trim().max(500)
}),closeDay,true);
const exports = {
  payments: ['payment','gross','refunds','net','counted','currency'],
  sales: ['receipt','created_at','business_date','cashier','payment','total','refunded','currency','voided','id'],
  refunds: ['refund','created_at','business_date','receipt','kind','total','payment','reason','staff','currency','id'],
  movements: ['id','created_at','business_date','sku','name','lot','expiry','kind','quantity','sellable_delta','quarantine_delta','reason','staff','reference'],
  audit: ['id','created_at','staff','action','target','details'],
  inventory: ['sku','name','lot','expiry','selling_unit','sellable','quarantined','expired'],
  allocations: ['receipt','name','selling_unit','unit_price','lot','expiry','quantity']
};
read('/exports/:kind/:day', async (db,s,req) => {
  const day = date.parse(req.params.day);
  const kind = z.enum(Object.keys(exports)).parse(req.params.kind);
  let rows;
  if (kind === 'payments') {
    const result = await report(db,day);
    rows = result.totals.map(row => ({ ...row,counted:result.close?.counted[row.payment],currency:config.currency }));
  } else if (kind === 'sales') rows = await recentSales(db,day);
  else if (kind === 'inventory') rows = await batches(db,await today(db));
  else rows = (await db.query(queries[kind],kind === 'audit' ? [day,config.timezone] : [day])).rows;
  return { filename:`${kind}-${kind === 'inventory' ? await today(db) : day}.csv`,export:csv(exports[kind],rows) };
},true);

read('/staff', async db => (await db.query('select id,email,name,role,active,created_at from staff order by name')).rows, true);
write('post','/staff',z.object({ email,name:label,role:z.enum(['cashier','manager']),password }),async (db,s,input) => {
  const result = await one(db, `insert into staff(email,name,role,password_hash) values($1,$2,$3,$4)
    on conflict(email) do nothing returning id,email,name,role,active`,
    [input.email,input.name,input.role,await passwordHash(input.password)]);
  if (!result) throw new Problem(409,'This email is already assigned to a staff account.');
  await audit(db,s.id,'staff_created',result.id,{ email:result.email,role:result.role });
  return result;
},true);
write('patch','/staff/:id',z.union([z.object({ active:z.boolean() }).strict(),z.object({ password }).strict()]),async (db,s,input,req) => {
  const target = id.parse(req.params.id);
  if (target === s.id && input.active === false) throw new Problem(409,'Use another manager account to revoke this account.');
  const existing = await one(db,'select id,email from staff where id=$1',[target]);
  if (!existing) throw new Problem(404,'Staff account not found.');
  if ('password' in input) {
    await db.query('update staff set password_hash=$2 where id=$1',[target,await passwordHash(input.password)]);
    await audit(db,s.id,'staff_password_reset',target);
  } else {
    await db.query('update staff set active=$2 where id=$1',[target,input.active]);
    await audit(db,s.id,input.active ? 'staff_access_restored' : 'staff_access_revoked',target);
  }
  await db.query('delete from sessions where staff_id=$1',[target]);
  return { id:target };
},true);

app.use((req,res) => res.status(404).json({ error:'Endpoint not found.' }));
app.use((error,req,res,next) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ error:'Check the submitted values.', details:error.issues.map(issue => ({
      field:issue.path.join('.'),message:issue.message
    })) });
  }
  if (error instanceof Problem) return res.status(error.status).json({ error:error.message,details:error.details });
  if (error.type === 'entity.too.large') return res.status(413).json({ error:'The submitted file or record is too large.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error:'Invalid JSON.' });
  console.error('API request failed',error.code || error.name);
  res.status(503).json({ error:'The service could not confirm this request. Try again.' });
});
const host = process.env.HOST || (config.production || process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
const server = app.listen(process.env.PORT || 3001,host, () => console.log('Pharmacy API ready'));
for (const signal of ['SIGTERM','SIGINT']) {
  process.once(signal, () => server.close(() => pool.end()));
}
