import { audit, movement, one, Problem, requireOpen, today } from './db.js';

export async function catalog(db, day) {
  return (await db.query(`select m.*, coalesce(sum(b.sellable) filter (where b.expiry>$1),0)::int8 as available,
    coalesce(sum(b.sellable) filter (where b.expiry<=$1),0)::int8 as expired,
    coalesce(sum(b.quarantined),0)::int8 as quarantined,
    min(b.expiry) filter (where b.sellable>0 and b.expiry>$1) as next_expiry
    from medicines m left join batches b on b.medicine_id=m.id group by m.id order by m.name,m.sku`, [day])).rows;
}

export async function batches(db, day) {
  return (await db.query(`select b.*,m.name,m.sku,m.selling_unit,(b.expiry<=$1) as expired
    from batches b join medicines m on m.id=b.medicine_id order by b.expiry,b.lot`, [day])).rows;
}

export async function addMedicine(db, staff, item) {
  const saved = await one(db, `insert into medicines
    (sku,name,category,selling_unit,purchase_unit,units_per_purchase,price,reorder_level)
    values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (sku) do nothing returning *`,
    [item.sku,item.name,item.category,item.selling_unit,item.purchase_unit,item.units_per_purchase,item.price,item.reorder_level]);
  if (!saved) throw new Problem(409, `SKU ${item.sku} already exists.`);
  await audit(db, staff.id, 'catalog_item_created', saved.id, item);
  return saved;
}

export async function updatePrice(db, staff, id, price) {
  const item = await one(db, 'select price from medicines where id=$1', [id]);
  if (!item) throw new Problem(404, 'Item not found.');
  await db.query('update medicines set price=$2 where id=$1', [id, price]);
  await audit(db, staff.id, 'price_changed', id, { oldPrice: item.price, price });
  return { id, price };
}

export async function receive(db, staff, input, kind = 'receipt') {
  const day = await today(db);
  await requireOpen(db, day);
  const medicine = await one(db, 'select * from medicines where id=$1', [input.medicine_id]);
  if (!medicine) throw new Problem(404, 'Item not found.');
  const quantity = input.quantity * (input.unit === 'purchase' ? medicine.units_per_purchase : 1);
  if (quantity > 2147483647) throw new Problem(400, 'The converted quantity is too large.');
  if (input.expiry <= day && input.disposition === 'sellable') {
    throw new Problem(409, 'Receive expired batches into quarantine.');
  }
  const batch = await one(db, `insert into batches (medicine_id,lot,expiry) values ($1,$2,$3)
    on conflict (medicine_id,lot) do update set lot=excluded.lot where batches.expiry=excluded.expiry returning id`,
    [medicine.id, input.lot, input.expiry]);
  if (!batch) throw new Problem(409, 'This batch already has a different expiry date.');
  await movement(db, staff.id, day, batch.id, kind, quantity,
    input.disposition === 'sellable' ? quantity : 0, input.disposition === 'quarantine' ? quantity : 0, input.reason);
  return { id: batch.id, quantity };
}

export async function correct(db, staff, input) {
  const day = await today(db);
  await requireOpen(db, day);
  const batch = await one(db, 'select * from batches where id=$1', [input.batch_id]);
  if (!batch) throw new Problem(404, 'Batch not found.');
  if (batch.sellable !== input.expected_sellable || batch.quarantined !== input.expected_quarantined) {
    throw new Problem(409, 'This balance changed. Reload the batch and confirm your count.');
  }
  const sellableDelta = input.sellable - batch.sellable;
  const quarantineDelta = input.quarantined - batch.quarantined;
  if (!sellableDelta && !quarantineDelta) throw new Problem(400, 'Enter a balance that differs from the system count.');
  if (batch.expiry <= day && sellableDelta > 0) throw new Problem(409, 'Expired stock can only be added to quarantine.');
  const quantity = Math.max(Math.abs(sellableDelta), Math.abs(quarantineDelta), Math.abs(sellableDelta + quarantineDelta));
  if (quantity > 2147483647) throw new Problem(400, 'Record this correction in smaller movements.');
  await movement(db, staff.id, day, batch.id, 'correction', quantity, sellableDelta, quarantineDelta, input.reason);
  return { id: batch.id };
}
