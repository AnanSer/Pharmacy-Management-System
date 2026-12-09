import { audit, one, Problem, today } from './db.js';

export async function report(db, day) {
  const totals = (await db.query(`with activity as (
    select payment,total::bigint as sale,0::bigint as refund from sales where business_date=$1
    union all select payment,0,total::bigint from reversals where business_date=$1
  ) select p.payment,coalesce(sum(sale),0)::text as gross,coalesce(sum(refund),0)::text as refunds,
    coalesce(sum(sale-refund),0)::text as net
    from unnest(array['cash','card','mobile','other']) with ordinality p(payment,position)
    left join activity a on a.payment=p.payment group by p.payment,p.position order by p.position`, [day])).rows;
  const counts = await one(db, `select (select count(*)::int from sales where business_date=$1) as sale_count,
    (select count(*)::int from reversals where business_date=$1) as refund_count`, [day]);
  const close = await one(db, `select c.*,s.name as closed_by from daily_closes c
    join staff s on s.id=c.staff_id where c.business_date=$1`, [day]);
  return { day, totals, ...counts, close: close || null };
}

export async function closeDay(db, staff, input) {
  if (input.day > await today(db)) throw new Problem(400, 'A future business day cannot be closed.');
  const snapshot = await report(db, input.day);
  if (snapshot.close) throw new Problem(409, 'This business day is already closed.');
  if (snapshot.totals.some(row => Number(row.net) !== input.expected[row.payment])) {
    throw new Problem(409, 'Payment totals changed. Refresh the report and reconcile again.');
  }
  if (snapshot.totals.some(row => Number(row.net) !== input.counted[row.payment]) && input.notes.length < 3) {
    throw new Problem(400, 'Explain the difference between the reported and confirmed payment totals.');
  }
  await db.query('insert into daily_closes(business_date,staff_id,totals,counted,notes) values ($1,$2,$3,$4,$5)',
    [input.day,staff.id,JSON.stringify(snapshot.totals),input.counted,input.notes]);
  await audit(db, staff.id, 'daily_close', input.day, input);
  return report(db, input.day);
}

export const queries = {
  movements: `select v.id,v.created_at,v.business_date,m.sku,m.name,b.lot,b.expiry,v.kind,v.quantity,
    v.sellable_delta,v.quarantine_delta,v.reason,s.name as staff,v.reference
    from movements v join staff s on s.id=v.staff_id join batches b on b.id=v.batch_id
    join medicines m on m.id=b.medicine_id where v.business_date=$1 order by v.id desc`,
  audit: `select a.id,a.created_at,s.name as staff,a.action,a.target,a.details
    from audit a join staff s on s.id=a.staff_id
    where a.created_at >= ($1::date::timestamp at time zone $2)
      and a.created_at < (($1::date+1)::timestamp at time zone $2) order by a.id desc`,
  refunds: `select r.id,r.refund,r.created_at,r.business_date,a.receipt,r.kind,r.total,r.payment,r.reason,s.name as staff,
    a.currency from reversals r join sales a on a.id=r.sale_id join staff s on s.id=r.staff_id
    where r.business_date=$1 order by r.refund desc`,
  allocations: `select s.receipt,l.name,l.selling_unit,l.unit_price,b.lot,b.expiry,a.quantity
    from sale_allocations a join sale_lines l on l.id=a.line_id join sales s on s.id=l.sale_id
    join batches b on b.id=a.batch_id where s.business_date=$1 order by s.receipt,l.name,b.lot`
};

export function csv(headers, rows = []) {
  function cell(value) {
    if (value == null) return '';
    if (typeof value === 'number' || typeof value === 'bigint') return String(value);
    let string = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
    if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(string) && !/^-?\d+(\.\d+)?$/.test(string)) string = "'" + string;
    return '"' + string.replaceAll('"','""') + '"';
  }
  return [headers.join(','), ...rows.map(row => headers.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n';
}
