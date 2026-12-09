import { config, movement, one, Problem, requireOpen, today } from './db.js';

export async function receipt(db, id) {
  const sale = await one(db, 'select a.*,s.name as cashier from sales a join staff s on s.id=a.staff_id where a.id=$1', [id]);
  if (!sale) throw new Problem(404, 'Receipt not found.');
  const lines = (await db.query(`select l.*, coalesce((select json_agg(json_build_object(
    'batch_id', b.id, 'lot', b.lot, 'expiry', b.expiry, 'quantity', a.quantity,
    'returned', coalesce((select sum(r.quantity) from reversal_allocations r where r.line_id=l.id and r.batch_id=b.id),0)
    ) order by b.expiry,b.id) from sale_allocations a join batches b on b.id=a.batch_id where a.line_id=l.id),'[]') as allocations
    from sale_lines l where l.sale_id=$1 order by l.name,l.id`, [id])).rows;
  const reversals = (await db.query(`select r.*,s.name as approved_by, coalesce((select json_agg(json_build_object(
    'name',l.name,'lot',b.lot,'quantity',a.quantity,'disposition',a.disposition,'unit_price',l.unit_price)
    order by l.name,b.lot) from reversal_allocations a join sale_lines l on l.id=a.line_id
    join batches b on b.id=a.batch_id where a.reversal_id=r.id),'[]') as allocations
    from reversals r join staff s on s.id=r.staff_id where sale_id=$1 order by r.refund`, [id])).rows;
  return { ...sale, lines, reversals };
}

export async function checkout(db, staff, input) {
  if (!config.checkout) throw new Problem(403, 'Checkout is disabled for this deployment.');
  const day = await today(db);
  await requireOpen(db, day);
  const lines = [];
  let total = 0;
  const seen = new Set();
  for (const line of input.lines) {
    if (seen.has(line.medicine_id)) throw new Problem(400, 'Use one line per item.');
    seen.add(line.medicine_id);
    const item = await one(db, 'select * from medicines where id=$1', [line.medicine_id]);
    if (!item) throw new Problem(404, 'An item in the cart no longer exists.');
    if (item.price !== line.unit_price) throw new Problem(409, `The price of ${item.name} changed. Refresh the cart.`);
    const eligible = (await db.query(`select id,sellable from batches where medicine_id=$1 and expiry>$2 and sellable>0
      order by expiry,id for update`, [item.id,day])).rows;
    const allocations = [];
    let remaining = line.quantity;
    for (const batch of eligible) {
      const quantity = Math.min(remaining, batch.sellable);
      allocations.push({ id: batch.id, quantity });
      remaining -= quantity;
      if (!remaining) break;
    }
    if (remaining) throw new Problem(409, `There is insufficient eligible stock for ${item.name}.`);
    total += item.price * line.quantity;
    if (total > 2147483647) throw new Problem(400, 'The sale total is too large.');
    lines.push({ item, quantity: line.quantity, allocations });
  }
  const sale = await one(db, `insert into sales(staff_id,business_date,currency,total,payment)
    values ($1,$2,$3,$4,$5) returning id`, [staff.id,day,config.currency,total,input.payment]);
  for (const { item, quantity, allocations } of lines) {
    const line = await one(db, `insert into sale_lines(sale_id,medicine_id,name,selling_unit,quantity,unit_price)
      values ($1,$2,$3,$4,$5,$6) returning id`, [sale.id,item.id,item.name,item.selling_unit,quantity,item.price]);
    for (const allocation of allocations) {
      await db.query('insert into sale_allocations values ($1,$2,$3)', [line.id,allocation.id,allocation.quantity]);
      await movement(db, staff.id, day, allocation.id, 'sale', allocation.quantity, -allocation.quantity, 0, 'Checkout', sale.id);
    }
  }
  return receipt(db, sale.id);
}

export async function reverse(db, staff, saleId, input) {
  const day = await today(db);
  await requireOpen(db, day);
  const sale = await receipt(db, saleId);
  if (sale.reversals.some(record => record.kind === 'void')) throw new Problem(409, 'This receipt was already voided.');
  if (input.kind === 'void' && (sale.reversals.length || sale.business_date !== day)) {
    throw new Problem(409, 'A void requires an unreversed receipt from today. Use a return for eligible items.');
  }
  const available = new Map();
  for (const line of sale.lines) {
    for (const batch of line.allocations) available.set(`${line.id}:${batch.batch_id}`, { line, batch });
  }
  const allocations = input.kind === 'void'
    ? [...available.values()].map(({ line,batch }) => ({
      line_id: line.id, batch_id: batch.batch_id, quantity: batch.quantity, disposition: input.disposition
    }))
    : input.allocations;
  let total = 0;
  for (const allocation of allocations) {
    const key = `${allocation.line_id}:${allocation.batch_id}`;
    const original = available.get(key);
    if (!original || allocation.quantity > original.batch.quantity - original.batch.returned) {
      throw new Problem(409, 'A returned quantity exceeds the remaining quantity for its receipt batch.');
    }
    if (allocation.disposition === 'sellable' && original.batch.expiry <= day) {
      throw new Problem(409, 'An expired batch can be quarantined or written off.');
    }
    total += allocation.quantity * original.line.unit_price;
    available.delete(key);
  }
  const reversal = await one(db, `insert into reversals (sale_id,staff_id,business_date,kind,reason,total,payment)
    values ($1,$2,$3,$4,$5,$6,$7) returning id`, [sale.id,staff.id,day,input.kind,input.reason,total,sale.payment]);
  for (const { line_id,batch_id,quantity,disposition } of allocations) {
    await db.query('insert into reversal_allocations values ($1,$2,$3,$4,$5)', [reversal.id,line_id,batch_id,quantity,disposition]);
    await movement(db, staff.id, day, batch_id, input.kind, quantity, disposition === 'sellable' ? quantity : 0,
      disposition === 'quarantine' ? quantity : 0, input.reason, reversal.id);
  }
  return receipt(db, sale.id);
}

export async function recentSales(db, day, staff) {
  return (await db.query(`select a.*,s.name as cashier,coalesce((select sum(r.total) from reversals r where r.sale_id=a.id),0) as refunded,
    exists(select 1 from reversals r where r.sale_id=a.id and r.kind='return') as has_return,
    exists(select 1 from reversals r where r.sale_id=a.id and r.kind='void') as voided
    from sales a join staff s on s.id=a.staff_id where a.business_date=$1
    and ($2::uuid is null or a.staff_id=$2) order by a.receipt desc`, [day, staff?.role === 'cashier' ? staff.id : null])).rows;
}
