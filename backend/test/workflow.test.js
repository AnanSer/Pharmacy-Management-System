import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import pg from 'pg';

const database = process.env.TEST_DATABASE_URL;
const manager = { email:'manager@pilot.example',password:'Pilot-password-26!' };
const cashier = { email:'cashier@pilot.example',password:'Cashier-password-26!' };

test('CSV opening, receiving, checkout races, corrections, reversals, close and staff access', { skip:!database }, async t => {
  const db = new pg.Pool({ connectionString:database });
  t.after(()=>db.end());
  assert.equal((await db.query('select count(*)::int as total from pharmacy.staff')).rows[0].total,0,'Use a newly migrated test database.');

  const base = 'http://127.0.0.1:' + (process.env.TEST_PORT || 3301);
  const env = { ...process.env,DATABASE_URL:database,APP_ENV:'demo',ENABLE_DEMO_LOGIN:'false',
    APP_CHECKOUT_ENABLED:'true',PORT:new URL(base).port,BOOTSTRAP_EMAIL:manager.email,BOOTSTRAP_PASSWORD:manager.password };
  delete env.DATABASE_CA_BASE64;
  const bootstrap = spawn(process.execPath,['src/bootstrap.js'],{ env,stdio:'inherit' });
  assert.equal((await once(bootstrap,'exit'))[0],0);
  const server = spawn(process.execPath,['src/server.js'],{ env,stdio:'inherit' });
  const closed = once(server,'exit');
  t.after(async ()=>{ server.kill(); await closed; });
  for (let retry=0;;retry++) {
    try { if ((await fetch(base+'/api/health')).ok) break; } catch { /* Wait for the listener. */ }
    if (retry===50) assert.fail('API did not become healthy.');
    await new Promise(resolve=>setTimeout(resolve,100));
  }

  async function call(path,{ token, body, method = body===undefined ? 'GET' : 'POST', key = randomUUID(), status = 200, raw = false }={}) {
    const response = await fetch(base+'/api'+path,{
      method,headers:{ ...(token && {Authorization:'Bearer '+token}), 'Content-Type':'application/json','Idempotency-Key':key },
      body:body===undefined?undefined:JSON.stringify(body)
    });
    const value = await response.text();
    if (status !== null) assert.equal(response.status,status,`${path} ${value}`);
    return { status:response.status,data:raw?value:value?JSON.parse(value):null };
  }

  const login = (body,status=200) => call('/login',{ body,status });
  const { token } = (await login(manager)).data;
  const today = (await call('/workspace',{token})).data.day;
  const date = offset => new Date(new Date(today).valueOf()+offset*86400000).toISOString().slice(0,10);
  const header = (await call('/import/template',{token,raw:true})).data.trim();
  const input = [
    header,`T-01,Test medicine,First aid,Strip,Box,10,12500,10,LOT-E,${date(7)},2,selling,sellable`,
    `T-01,Test medicine,First aid,Strip,Box,10,12500,10,LOT-L,${date(60)},1,purchase,sellable`,
    `T-02,Expired item,First aid,Unit,Unit,1,100,2,LOT-X,${date(-1)},6,selling,quarantine`
  ].join('\n');
  const invalid = (await call('/import/preview',{token,body:{csv:input.replace('quarantine','sellable')}})).data;
  assert.equal(invalid.errors[0].row,4);
  const preview = (await call('/import/preview',{token,body:{csv:input}})).data;
  assert.deepEqual(preview.rows.map(row=>row.converted),[2,10,6]);
  const importRequest = { token,key:randomUUID(),body:{csv:input,count_reference:'Verified count C-01',reconciled:true} };
  await call('/import',{...importRequest,body:{...importRequest.body,reconciled:false},status:400});
  assert.equal((await call('/import',importRequest)).data.imported,3);
  assert.equal((await call('/import',importRequest)).data.imported,3);
  await call('/import',{...importRequest,key:randomUUID(),status:409});

  const initial = (await call('/workspace',{token})).data;
  const medicine = initial.inventory.find(row=>row.sku==='T-01');
  const expired = initial.inventory.find(row=>row.sku==='T-02');
  const late = initial.batches.find(row=>row.lot==='LOT-L');
  assert.equal(Number(medicine.available),12);
  const created = (await call('/staff',{token,body:{...cashier,name:'Pilot Cashier',role:'cashier'}})).data;
  const cashierToken = (await login(cashier)).data.token;
  await call('/medicines/'+medicine.id+'/price',{ token:cashierToken,method:'PATCH',body:{price:1},status:403 });
  await call('/sales',{ token:cashierToken,body:{payment:'cash',lines:[{medicine_id:expired.id,quantity:1,unit_price:expired.price}]},status:409 });
  await call('/sales',{ token:cashierToken,body:{payment:'cash',lines:[{medicine_id:medicine.id,quantity:1,unit_price:medicine.price-1}]},status:409 });

  const saleRequest = { token:cashierToken,key:randomUUID(),body:{payment:'cash',lines:[{medicine_id:medicine.id,quantity:7,unit_price:medicine.price}]} };
  const checkouts = [saleRequest,{...saleRequest,key:randomUUID()}];
  const race = await Promise.all(checkouts.map(request=>call('/sales',{...request,status:null})));
  assert.deepEqual(race.map(row=>row.status).sort(),[200,409]);
  const winningIndex = race.findIndex(row=>row.status===200);
  const sale = race[winningIndex].data;
  assert.equal((await db.query('select count(*)::int as total from pharmacy.sales')).rows[0].total,1);
  assert.deepEqual(sale.lines[0].allocations.map(batch=>[batch.lot,batch.quantity]),[['LOT-E',2],['LOT-L',5]]);
  const samePayload = checkouts[winningIndex];
  const retries = await Promise.all([call('/sales',samePayload),call('/sales',samePayload)]);
  assert.deepEqual(retries.map(row=>row.data.id),[sale.id,sale.id]);
  await call('/sales',{...samePayload,body:{...samePayload.body,payment:'card'},status:409});

  const line = sale.lines[0];
  const reversal = '/sales/'+sale.id+'/reversals';
  const refund = { token,key:randomUUID(),body:{kind:'return',reason:'Customer returned sealed unit',
    allocations:[{line_id:line.id,batch_id:late.id,quantity:2,disposition:'quarantine'}]} };
  await call(reversal,{...refund,token:cashierToken,status:403});
  const reversed = (await call(reversal,refund)).data;
  assert.equal(reversed.total,87500);
  assert.equal(reversed.reversals[0].total,25000);
  assert.equal((await call(reversal,refund)).data.reversals.length,1);
  await call(reversal,{...refund,key:randomUUID(),body:{...refund.body,allocations:[
    {...refund.body.allocations[0],quantity:4}
  ]},status:409});
  await call(reversal,{token,body:{kind:'void',reason:'Already returned',disposition:'sellable'},status:409});

  const receiving = { medicine_id:medicine.id,lot:'LOT-L',expiry:late.expiry,quantity:1,unit:'purchase',disposition:'sellable',reason:'Delivery 016' };
  await call('/receiving',{ token,body:{...receiving,expiry:date(61)},status:409 });
  assert.equal((await call('/receiving',{ token,body:receiving })).data.quantity,10);
  await call('/corrections',{token,body:{batch_id:late.id,expected_sellable:12,expected_quarantined:0,sellable:14,
    quarantined:2,reason:'Correct shortage'},status:409});
  await call('/corrections',{token,body:{batch_id:late.id,expected_sellable:15,expected_quarantined:2,sellable:14,
    quarantined:2,reason:'Physical count shortage'}});
  const voidSale = (await call('/sales',{token:cashierToken,body:{payment:'mobile',lines:[{medicine_id:medicine.id,quantity:2,unit_price:medicine.price}]}})).data;
  const voidUrl = '/sales/'+voidSale.id+'/reversals';
  const voidBody = {kind:'void',reason:'Mistaken tender',disposition:'sellable'};
  assert.equal((await call(voidUrl,{token,body:voidBody})).data.reversals[0].total,25000);
  await call(voidUrl,{token,body:voidBody,status:409});
  const report = (await call('/reports/'+today,{token})).data;
  assert.equal(report.sale_count,2);
  assert.equal(report.refund_count,2);
  assert.equal(report.totals.find(row=>row.payment==='cash').net,'62500');
  const totals = Object.fromEntries(report.totals.map(row=>[row.payment,Number(row.net)]));
  const close = {day:today,counted:totals,expected:totals,notes:''};
  await call('/close',{token,body:{...close,expected:{...totals,cash:0}},status:409});
  await call('/close',{token,body:{...close,counted:{...totals,cash:0}},status:400});
  assert.ok((await call('/close',{token,body:close})).data.close);
  await call('/sales',{...saleRequest,key:randomUUID(),status:409});
  await call('/receiving',{token,body:receiving,status:409});
  const csv = (await call('/exports/movements/'+today,{token,raw:true})).data;
  assert.match(csv,/Physical count shortage/);
  assert.match(csv,/quarantine_delta/);
  await call('/staff/'+created.id,{token,method:'PATCH',body:{active:false}});
  await call('/workspace',{token:cashierToken,status:401});
  await login(cashier,401);
  const reconciliation = (await db.query(`select b.id from pharmacy.batches b left join pharmacy.movements v on v.batch_id=b.id
    group by b.id having b.sellable<>coalesce(sum(v.sellable_delta),0) or
    b.quarantined<>coalesce(sum(v.quarantine_delta),0)`)).rows;
  assert.deepEqual(reconciliation,[]);
});
