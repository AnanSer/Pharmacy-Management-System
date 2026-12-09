import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { audit, one, Problem, today } from './db.js';
import { addMedicine, receive } from './inventory.js';
import { catalogItem, date, label, quantity } from './validation.js';

export const columns = ['sku','name','category','selling_unit','purchase_unit','units_per_purchase','price_minor',
  'reorder_level','lot','expiry','quantity','quantity_unit','disposition'];
const integer = value => /^\d+$/.test(value) ? Number(value) : NaN;
const rowSchema = z.object({
  lot: label.transform(value => value.toUpperCase()), expiry: date, quantity,
  unit: z.enum(['selling','purchase']), disposition: z.enum(['sellable','quarantine'])
});

export async function preview(db, source) {
  let records;
  try {
    records = parse(source, { bom: true, trim: true, skip_empty_lines: true, info: true,
      relax_column_count: true, max_record_size: 16384 });
  } catch (error) {
    return { rows: [], errors: [{ row: error.lines || 1, message: 'Malformed CSV. Check separators, quotes and row length.' }] };
  }
  if (!records.length || records[0].record.join(',') !== columns.join(',')) {
    return { rows: [], errors: [{ row: 1, message: 'Use the CSV template headers in the supplied order.' }] };
  }
  if (records.length < 2 || records.length > 1001) {
    return { rows: [], errors: [{ row: 1, message: 'Supply 1 to 1,000 batch rows.' }] };
  }
  const day = await today(db);
  const current = (await db.query('select * from medicines')).rows;
  const items = new Map(current.map(item => [item.sku,item]));
  const lots = new Set();
  const errors = [];
  const rows = [];
  const hasOpening = await one(db, 'select 1 from opening_import union all select 1 from movements limit 1');
  for (const { record, info } of records.slice(1)) {
    const row = info.lines;
    if (record.length !== columns.length) {
      errors.push({ row, message: 'The number of columns differs from the template.' });
      continue;
    }
    const value = Object.fromEntries(columns.map((key,index) => [key,record[index]]));
    const item = catalogItem.safeParse({ ...value, price: integer(value.price_minor),
      units_per_purchase: integer(value.units_per_purchase), reorder_level: integer(value.reorder_level) });
    const batch = rowSchema.safeParse({ ...value, quantity: integer(value.quantity), unit: value.quantity_unit });
    if (!item.success || !batch.success) {
      for (const issue of [...(item.error?.issues || []), ...(batch.error?.issues || [])]) {
        errors.push({ row, message: `${issue.path.join('.')}: ${issue.message}` });
      }
      continue;
    }
    const medicine = item.data;
    const stock = batch.data;
    const converted = stock.quantity * (stock.unit === 'purchase' ? medicine.units_per_purchase : 1);
    const lotKey = JSON.stringify([medicine.sku,stock.lot]);
    const previous = items.get(medicine.sku);
    if (lots.has(lotKey)) errors.push({ row, message: 'Duplicate batch for this SKU.' });
    if (previous && Object.keys(medicine).some(key => medicine[key] !== previous[key])) {
      errors.push({ row, message: 'The same SKU has conflicting catalog details.' });
    }
    if (stock.expiry <= day && stock.disposition === 'sellable') errors.push({ row, message: 'Use quarantine for expired batches.' });
    if (converted > 2147483647) errors.push({ row, message: 'Converted balance is too large.' });
    lots.add(lotKey);
    items.set(medicine.sku, previous || medicine);
    rows.push({ row, medicine, stock, converted });
  }
  return { rows, errors, blocked: Boolean(hasOpening) };
}

export async function importOpening(db, staff, input) {
  const result = await preview(db, input.csv);
  if (result.errors.length) throw new Problem(422, 'Correct the CSV before importing.', result.errors);
  if (result.blocked) throw new Problem(409, 'Opening stock must be imported before the first stock movement.');
  const ids = new Map((await db.query('select id,sku from medicines')).rows.map(item => [item.sku,item.id]));
  for (const { medicine, stock } of result.rows) {
    if (!ids.has(medicine.sku)) ids.set(medicine.sku, (await addMedicine(db, staff, medicine)).id);
    await receive(db, staff, { ...stock, medicine_id: ids.get(medicine.sku), reason: input.count_reference }, 'opening');
  }
  await db.query('insert into opening_import(staff_id,count_reference) values ($1,$2)', [staff.id,input.count_reference]);
  await audit(db, staff.id, 'opening_stock_imported', 'opening_import', { count_reference: input.count_reference, rows: result.rows.length });
  return { imported: result.rows.length };
}
