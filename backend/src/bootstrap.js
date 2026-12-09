import { passwordHash } from './auth.js';
import { audit, config, one, pool, today, transaction } from './db.js';
import { addMedicine, receive } from './inventory.js';
import { checkout } from './sales.js';
import { email, password } from './validation.js';

const seed = process.argv.includes('--demo');
const demoPassword = 'Lotus-demo-2026!';
const managerEmail = seed ? 'manager@lotus.example' : email.parse(process.env.BOOTSTRAP_EMAIL);
const managerPassword = seed ? demoPassword : password.parse(process.env.BOOTSTRAP_PASSWORD);
if (seed && (config.production || process.env.APP_ENV !== 'demo' || process.env.ENABLE_DEMO_LOGIN !== 'true')) {
  throw new Error('Seed requires APP_ENV=demo and ENABLE_DEMO_LOGIN=true.');
}

const products = [
  ['MED-001','Paracetamol 500 mg','Pain relief','Strip','Box',10,14500,22,146,160],
  ['MED-002','Cetirizine 10 mg','Allergy','Strip','Box',10,18500,20,13,28],
  ['MED-003','Vitamin C 500 mg','Vitamins','Bottle','Case',12,32000,15,42,190],
  ['MED-004','Oral Rehydration Salts','Digestive care','Sachet','Box',25,8500,20,91,81],
  ['MED-005','Ibuprofen 200 mg','Pain relief','Strip','Box',10,22500,18,14,18],
  ['MED-006','Calcium + Vitamin D','Vitamins','Bottle','Case',12,48000,12,34,125],
  ['MED-007','Saline Nasal Spray','Respiratory','Bottle','Case',12,25000,12,9,74],
  ['MED-008','Digital Thermometer','First aid','Unit','Box',6,65000,4,9,410],
  ['MED-009','Sterile Gauze Pads','First aid','Pack','Box',20,7500,15,54,100],
  ['MED-010','Antiseptic Wipes','First aid','Pack','Box',12,12000,10,36,220],
  ['MED-011','Magnesium 250 mg','Vitamins','Bottle','Case',12,42000,8,25,26],
  ['MED-012','Zinc 20 mg','Vitamins','Strip','Box',10,16500,8,46,190]
];

try {
  const hash = await passwordHash(managerPassword);
  const cashierHash = seed ? await passwordHash(demoPassword) : null;
  await transaction(async db => {
    if (await one(db,'select id from staff limit 1')) throw new Error('Staff already exist. Create more accounts in Staff access.');
    const manager = await one(db,`insert into staff(email,name,role,password_hash) values($1,$2,'manager',$3) returning id`,
      [managerEmail,seed ? 'Hana Tesfaye' : (process.env.BOOTSTRAP_NAME || 'Pharmacy Manager'),hash]);
    await audit(db,manager.id,'manager_bootstrapped',manager.id);
    if (!seed) return;
    const cashier = await one(db,`insert into staff(email,name,role,password_hash) values($1,$2,'cashier',$3) returning id`,
      ['cashier@lotus.example','Dawit Bekele',cashierHash]);
    await audit(db,manager.id,'staff_created',cashier.id,{ role:'cashier' });
    const day = await today(db);
    const offset = days => one(db,'select $1::date + $2::integer as date',[day,days]).then(result => result.date);
    const items = [];
    for (const [sku,name,category,selling_unit,purchase_unit,units_per_purchase,price,reorder_level,quantity,days] of products) {
      const item = await addMedicine(db,manager,{sku,name,category,selling_unit,purchase_unit,units_per_purchase,price,reorder_level});
      items.push(item);
      await receive(db,manager,{medicine_id:item.id,lot:sku.replace('MED','LT')+'A',expiry:await offset(days),
        quantity,unit:'selling',disposition:'sellable',reason:'Fictional demo delivery'});
    }
    await receive(db,manager,{ medicine_id:items[0].id,lot:'LT-001B',expiry:await offset(42),quantity:5,
      unit:'selling',disposition:'sellable',reason:'Fictional second delivery' });
    await receive(db,manager,{ medicine_id:items[9].id,lot:'LT-010X',expiry:await offset(-5),quantity:12,
      unit:'selling',disposition:'quarantine',reason:'Fictional expired batch' });
    for (const [shift, index, qty, payment] of [
      [-6,5,2,'cash'],[-5,3,5,'mobile'],[-4,7,2,'cash'],[-3,2,2,'card'],[-2,5,3,'mobile'],[-1,7,3,'card'],
      [0,3,4,'cash'],[0,2,2,'mobile'],[0,8,5,'cash'],[0,5,1,'card'],[0,7,1,'mobile']
    ]) {
      const item = items[index];
      const sale = await checkout(db,cashier,{ payment,lines:[{ medicine_id:item.id,quantity:qty,unit_price:item.price }] });
      if (shift) {
        const past = await offset(shift);
        await db.query('update sales set business_date=$2,created_at=created_at+($3::integer * interval \'1 day\') where id=$1',
          [sale.id,past,shift]);
        await db.query('update movements set business_date=$2,created_at=created_at+($3::integer * interval \'1 day\') where reference=$1',
          [sale.id,past,shift]);
      }
    }
    await db.query("update movements set business_date=business_date-7,created_at=created_at-interval '7 days' where kind='receipt'");
  });
  console.log(seed ? 'Fictional demo seeded.' : 'Initial manager created.');
} finally {
  await pool.end();
}
