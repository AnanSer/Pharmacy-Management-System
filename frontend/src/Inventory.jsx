import { useState } from 'react';
import { ArrowDownToLine, Box, ClipboardCheck, FileSpreadsheet, PackagePlus, Plus, UploadCloud } from 'lucide-react';
import { count, minor, money, prettyDate } from './api';
import { ActionForm, Button, DataTable, ErrorText, Field, MedicineCell, Modal, PageHeading, Panel, PillBadge, SearchBox } from './ui';

function MedicineForm({ change, config, done, cancel }) {
  return <ActionForm label="Add medicine" onCancel={cancel} onDone={done} onAction={(fields,key)=>change('/medicines',{
    ...fields, units_per_purchase:Number(fields.units_per_purchase), price:minor(fields.price), reorder_level:Number(fields.reorder_level)
  },key)}>
    <Field label="Medicine name"><input name="name" required maxLength={160} placeholder="Paracetamol 500 mg"/></Field>
    <Field label="SKU"><input name="sku" required maxLength={160} placeholder="MED-013"/></Field>
    <Field label="Category"><input name="category" required maxLength={160} placeholder="Pain relief"/></Field>
    <Field label={`Selling price (${config.currency})`}><input name="price" type="number" min="0" step=".01" required/></Field>
    <Field label="Selling unit"><input name="selling_unit" required placeholder="Strip"/></Field>
    <Field label="Purchase unit"><input name="purchase_unit" required placeholder="Box"/></Field>
    <Field label="Selling units per purchase unit"><input name="units_per_purchase" type="number" min="1" max="1000000" defaultValue="1" required/></Field>
    <Field label="Reorder level" hint="Enter the threshold in selling units."><input name="reorder_level" type="number" min="0" defaultValue="0" required/></Field>
  </ActionForm>;
}

function ReceiveForm({ change, workspace, done }) {
  const [medicine,setMedicine] = useState('');
  const [unit,setUnit] = useState('purchase');
  const [qty,setQty] = useState('');
  const item = workspace.inventory.find(record=>record.id===medicine);
  return <ActionForm label="Receive stock" onDone={done} onAction={(fields,key)=>change('/receiving',{
    ...fields,quantity:Number(fields.quantity)
  },key)}>
    <Field label="Medicine" full><select required name="medicine_id" value={medicine} onChange={e=>setMedicine(e.target.value)}>
      <option value="">Select a medicine</option>{workspace.inventory.map(record=><option key={record.id} value={record.id}>{record.name} · {record.sku}</option>)}</select></Field>
    <Field label="Batch or lot number"><input name="lot" required placeholder="e.g. LT-013A" maxLength={160}/></Field>
    <Field label="Expiry date"><input name="expiry" type="date" required/></Field>
    <Field label="Quantity received"><input type="number" name="quantity" min="1" max="1000000" required value={qty} onChange={e=>setQty(e.target.value)}/></Field>
    <Field label="Quantity unit"><select name="unit" value={unit} onChange={e=>setUnit(e.target.value)}><option value="purchase">{item?.purchase_unit || 'Purchase unit'}</option>
      <option value="selling">{item?.selling_unit || 'Selling unit'}</option></select></Field>
    <Field label="Disposition"><select name="disposition"><option value="sellable">Sellable</option><option value="quarantine">Quarantine</option></select></Field>
    {item && <div className="inline-note"><Box size={18}/><span>{count(Number(qty)*(unit==='purchase'?item.units_per_purchase:1))} × {item.selling_unit.toLowerCase()} will be added.</span></div>}
    <Field label="Delivery reference or reason" full><input name="reason" minLength={3} maxLength={500} required placeholder="e.g. Delivery note DN-1052"/></Field>
  </ActionForm>;
}

function CorrectionForm({ batch, change, done, cancel }) {
  return <ActionForm label="Record correction" onCancel={cancel} onDone={done} onAction={(fields,key)=>change('/corrections',{
    batch_id:batch.id,expected_sellable:batch.sellable,expected_quarantined:batch.quarantined,
    sellable:Number(fields.sellable),quarantined:Number(fields.quarantined),reason:fields.reason
  },key)}>
    <div className="inline-note full"><ClipboardCheck size={18}/><span>System balance is {count(batch.sellable)} in regular stock and {count(batch.quarantined)} in quarantine.</span></div>
    <Field label="Count in regular stock"><input type="number" min="0" defaultValue={batch.sellable} name="sellable" required/></Field>
    <Field label="Count in quarantine"><input type="number" min="0" defaultValue={batch.quarantined} name="quarantined" required/></Field>
    <Field label="Reason" full><textarea name="reason" required minLength={3} maxLength={500} placeholder="Describe the shortage, damage, expiry, or count adjustment."/></Field>
  </ActionForm>;
}

const matches = (query,...values) => values.some(value=>String(value).toLowerCase().includes(query.toLowerCase().trim()));
export default function Inventory({ workspace,config,api,change,manager,go,announce,jump,page }) {
  const [search,setSearch] = useState(jump || '');
  const [tab,setTab] = useState('catalog');
  const [filter,setFilter] = useState('all');
  const [dialog,setDialog] = useState(null);
  const [formVersion,setFormVersion] = useState(0);
  const close = () => setDialog(null);
  const done = message => () => { close();announce(message); };
  if (page==='import') return <OpeningStock {...{ api,change,announce,config }}/>;
  if (page==='receiving') return <>
    <PageHeading title="Receive stock" subtitle="Record deliveries by batch and expiry date."><Button icon={Plus} onClick={()=>setDialog({ type:'new' })}>Add medicine</Button></PageHeading>
    <div className="split-layout"><Panel title="Delivery details" subtitle="Use the batch number and expiry printed on the packaging.">
      <ReceiveForm key={formVersion} {...{ change,workspace }} done={()=>{announce('Stock received.');setFormVersion(formVersion+1);}}/>
    </Panel><Panel title="Stock units"><div className="help-content"><p>Record the quantity in the supplier’s purchase unit or in the unit sold at checkout.</p>
      <p>For example, receiving 2 boxes of 10 strips adds 20 strips if that is the conversion on the medicine record.</p>
      <p>Use quarantine for stock that has expired or is awaiting review.</p></div></Panel></div>
    {dialog && <Modal title="Add medicine" onClose={close}><MedicineForm {...{ change,config }} cancel={close} done={done('Medicine added.')}/></Modal>}
  </>;
  const filteredItems = workspace.inventory.filter(item=>matches(search,item.name,item.sku,item.category) &&
    (filter==='all' || Number(item.available)<=item.reorder_level));
  const filteredBatches = workspace.batches.filter(batch=>matches(search,batch.name,batch.sku,batch.lot));
  const catalogColumns = [
    { label:'Medicine',render:item=><MedicineCell item={item}/> },
    { label:'Category',render:item=>item.category },
    { label:'Available',render:item=><strong>{count(item.available)} {item.selling_unit.toLowerCase()}</strong> },
    { label:'Next expiry',render:item=>prettyDate(item.next_expiry) },
    { label:'Unit price',align:true,render:item=>manager?<button className="table-link" onClick={()=>setDialog({type:'price',item})}>{money(item.price,config.currency)}</button>:money(item.price,config.currency) },
    { label:'Status',render:item=><PillBadge tone={Number(item.available)>item.reorder_level?'mint':'amber'}>{Number(item.available)===0?'Out of stock':Number(item.available)<=item.reorder_level?'Low stock':'In stock'}</PillBadge> }
  ];
  const batchColumns = [
    { label:'Medicine',render:item=><MedicineCell item={item}/> },
    { label:'Batch',render:item=><strong>{item.lot}</strong> },
    { label:'Expiry',render:item=>prettyDate(item.expiry) },
    { label:'Regular stock',render:item=>count(item.sellable) },
    { label:'Quarantine',render:item=>count(item.quarantined) },
    { label:'Status',render:item=><PillBadge tone={item.expired?'rose':item.quarantined?'amber':'mint'}>{item.expired?'Expired':item.quarantined?'Quarantine':'Eligible'}</PillBadge> },
    ...(manager?[{ label:'Action',align:true,render:item=><button className="table-link" onClick={()=>setDialog({type:'count',item})}>Adjust count</button> }]:[])
  ];
  return <>
    <PageHeading title="Inventory" subtitle="Manage your medicine catalog and track stock by batch.">{manager && <>
      <Button icon={Plus} onClick={()=>setDialog({type:'new'})}>Add medicine</Button><Button tone="primary" icon={PackagePlus} onClick={()=>go('receiving')}>Receive stock</Button></>}</PageHeading>
    <Panel title="Medicine inventory" action={manager && <Button icon={ArrowDownToLine} onClick={()=>api('/exports/inventory/'+workspace.day,{download:'inventory-'+workspace.day+'.csv'}).catch(problem=>announce(problem.message))}>Export batches</Button>}>
      <div className="tabs inventory-toolbar"><button className={tab==='catalog'?'chosen':''} onClick={()=>setTab('catalog')}>Catalog <span>{workspace.inventory.length}</span></button>
        <button className={tab==='batches'?'chosen':''} onClick={()=>setTab('batches')}>Batches <span>{workspace.batches.length}</span></button></div>
      <div className="table-tools"><SearchBox value={search} onChange={setSearch} placeholder={tab==='catalog'?'Search medicines or SKU…':'Search medicine or batch…'}/>
        {tab==='catalog' && <select aria-label="Stock status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All stock levels</option><option value="low">Low or out of stock</option></select>}</div>
      <DataTable rows={tab==='catalog'?filteredItems:filteredBatches} columns={tab==='catalog'?catalogColumns:batchColumns} empty="No matching stock records"/>
    </Panel>
    {dialog?.type==='new' && <Modal title="Add medicine" subtitle="Set how the pharmacy buys and sells this item." onClose={close}>
      <MedicineForm {...{ change,config }} cancel={close} done={done('Medicine added.')}/></Modal>}
    {dialog?.type==='count' && <Modal title="Adjust batch count" subtitle={`${dialog.item.name} · ${dialog.item.lot}`} onClose={close}>
      <CorrectionForm batch={dialog.item} change={change} cancel={close} done={done('Stock correction recorded.')}/></Modal>}
    {dialog?.type==='price' && <Modal title="Change selling price" subtitle={dialog.item.name} onClose={close}>
      <ActionForm label="Update price" onCancel={close} onDone={done('Selling price updated.')} onAction={(fields,key)=>change(
        '/medicines/'+dialog.item.id+'/price',{price:minor(fields.price)},key,'PATCH')}>
        <Field label={`Price per ${dialog.item.selling_unit.toLowerCase()} (${config.currency})`} full><input type="number" name="price" min="0" step=".01" defaultValue={(dialog.item.price/100).toFixed(2)} required/></Field>
      </ActionForm></Modal>}
  </>;
}

function OpeningStock({ api,change,announce,config }) {
  const [source,setSource] = useState('');
  const [filename,setFilename] = useState('');
  const [result,setResult] = useState(null);
  const [working,setWorking] = useState(false);
  const [error,setError] = useState('');
  const [imported,setImported] = useState(false);
  async function selectFile(file) {
    setResult(null);
    setSource('');
    setFilename('');
    setError('');
    if (!file) return;
    if (file.size>600000) { setError('Choose a CSV smaller than 600 KB.');return; }
    try { setSource(await file.text());setFilename(file.name); }
    catch { setError('The file could not be read.'); }
  }
  async function prepare() {
    setWorking(true);
    setError('');
    try { setResult(await api('/import/preview',{ method:'POST',body:{csv:source} })); }
    catch (problem) { setError(problem.message); }
    finally { setWorking(false); }
  }
  return <>
    <PageHeading title="Opening stock" subtitle="Import the pharmacy’s first batch balances from a reconciled physical count.">
      <Button icon={ArrowDownToLine} onClick={()=>api('/import/template',{download:'opening-stock.csv'}).catch(problem=>setError(problem.message))}>Download template</Button></PageHeading>
    <Panel title="Upload opening balances" subtitle={`Use one row per medicine and batch. Enter price in minor units, such as 14500 for ${money(14500,config.currency)}.`}>
      <div className="upload-content"><label className="drop-zone"><UploadCloud size={27}/><strong>{filename || 'Choose a CSV file'}</strong>
        <small>Up to 1,000 batch rows</small><input type="file" accept=".csv,text/csv" onChange={e=>selectFile(e.target.files?.[0])} disabled={working || imported}/></label>
        <ErrorText>{error}</ErrorText>
        <Button tone="primary" icon={FileSpreadsheet} disabled={!source || working || imported} onClick={prepare}>{working?'Checking…':'Preview rows'}</Button></div></Panel>
    {result && <Panel title="Import preview" subtitle={`${result.rows.length} parsed rows · ${result.errors.length} errors`}>
      {result.blocked && <div className="report-note">Opening balances can be applied before the first stock movement. You can still check this template here.</div>}
      {result.errors.length>0 && <ul className="import-errors">{result.errors.map((issue,index)=><li key={index}>Row {issue.row} · {issue.message}</li>)}</ul>}
      <DataTable rows={result.rows} getKey={row=>row.row} columns={[
        {label:'Row',render:row=>row.row},{label:'Medicine',render:row=>row.medicine.name},{label:'Batch',render:row=>row.stock.lot},
        {label:'Expiry',render:row=>prettyDate(row.stock.expiry)},{label:'Selling units',render:row=>count(row.converted)},
        {label:'Disposition',render:row=>row.stock.disposition} ]} empty="No valid rows to display"/>
      {!result.blocked && !result.errors.length && !imported && <ActionForm label="Import opening balances" onAction={(fields,key)=>change('/import',{
        csv:source, count_reference:fields.count_reference, reconciled:fields.reconciled==='on'
      },key)} onDone={result=>{setImported(true);announce(`${result.imported} opening balances imported.`);}}>
        <Field label="Physical count reference" full><input name="count_reference" required minLength={3} maxLength={500} placeholder="Count sheet number or reconciliation reference"/></Field>
        <label className="checkbox full"><input type="checkbox" name="reconciled" required/> I verified these opening batch quantities against the physical count.</label>
      </ActionForm>}
      {imported && <div className="report-note">Opening balances were recorded. Export the batch balances from Inventory for your reconciliation records.</div>}
    </Panel>}
  </>;
}
