import { useEffect, useState } from 'react';
import { ArrowRight, Banknote, CreditCard, Minus, Plus, Printer, RefreshCcw, ShoppingCart, Smartphone, Trash2, Wallet } from 'lucide-react';
import { clockTime, count, money, prettyDate, receiptNo, sum, title } from './api';
import { ActionForm, Button, Empty, ErrorText, Field, MedicineIcon, Modal, PageHeading, Panel, SearchBox, Spinner } from './ui';
import { SaleTable } from './Dashboard';

const methods = [['cash','Cash',Banknote],['mobile','Mobile',Smartphone],['card','Card',CreditCard],['other','Other',Wallet]];
const dispositions = <><option value="quarantine">Quarantine</option><option value="sellable">Sellable</option><option value="write_off">Write off</option></>;

function recover(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}

export function Checkout({ workspace,config,change,go,refresh,announce }) {
  const storageKey = 'lotus-checkout-' + workspace.staff.id;
  const [pending,setPending] = useState(()=>recover(storageKey));
  const [cart,setCart] = useState(()=>Object.fromEntries((pending?.body.lines || []).map(line=>[line.medicine_id,line.quantity])));
  const [search,setSearch] = useState('');
  const [category,setCategory] = useState('All');
  const [payment,setPayment] = useState(pending?.body.payment || 'cash');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [receipt,setReceipt] = useState(null);
  const { inventory } = workspace;
  const categories = ['All',...new Set(inventory.map(item=>item.category))];
  const items = inventory.filter(item=>(category==='All'||item.category===category) &&
    `${item.name} ${item.sku}`.toLowerCase().includes(search.toLowerCase().trim()));
  const lines = inventory.filter(item=>cart[item.id]>0).map(item=>({ ...item,quantity:cart[item.id] }));
  const total = pending ? sum(pending.body.lines.map(line=>({ subtotal:line.quantity*line.unit_price })),'subtotal') :
    sum(lines.map(line=>({ subtotal:line.quantity*line.price })),'subtotal');
  const closed = workspace.closed;

  function adjust(item,amount) {
    setCart(old=>({ ...old,[item.id]:Math.min(Math.max(0,Number(item.available)),Math.max(0,(old[item.id] || 0)+amount)) }));
  }
  async function submit() {
    if (busy || (!pending && (!config.checkout || closed || !lines.length))) return;
    const request = pending || { key:crypto.randomUUID(),body:{ payment,lines:lines.map(({id,quantity,price})=>
      ({medicine_id:id,quantity,unit_price:price})) } };
    sessionStorage.setItem(storageKey,JSON.stringify(request));
    setPending(request);
    setError('');
    setBusy(true);
    try {
      const result = await change('/sales',request.body,request.key);
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setReceipt(result);
      setCart({});
      announce('Sale recorded.');
    } catch (problem) {
      if (problem.status && problem.status<500 && problem.status!==401 && problem.status!==429) {
        sessionStorage.removeItem(storageKey);
        setPending(null);
        await refresh().catch(()=>{});
      }
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <PageHeading title="Point of sale" subtitle="Add medicines to the cart and record a payment."/>
    {(!config.checkout || closed) && <div className="report-note">{closed?'This business day is closed.':'Checkout is disabled for this deployment.'}</div>}
    <div className="pos-layout">
      <Panel title="Medicines" subtitle="Stock is picked from the earliest eligible expiry first.">
        <div className="pos-tools"><SearchBox value={search} onChange={setSearch} placeholder="Search medicine name or SKU…"/>
          <div className="category-list">{categories.map(name=><button key={name} onClick={()=>setCategory(name)} className={category===name?'selected':''}>{name}</button>)}</div>
        </div>
        {items.length ? <div className="product-grid">{items.map(item=><button className="product" key={item.id}
          disabled={Boolean(pending)||Number(item.available)<=(cart[item.id]||0)} onClick={()=>adjust(item,1)}>
          <div className="product-top"><MedicineIcon category={item.category}/><span className="product-add"><Plus size={18}/></span></div>
          <strong>{item.name}</strong><small>{item.sku} · {item.selling_unit}</small>
          <div className="product-price"><b>{money(item.price,config.currency)}</b><span>{count(item.available)} left</span></div>
        </button>)}</div> : <Empty text="No matching medicines"/>}
      </Panel>
      <Panel title="Current sale" subtitle={`${sum(lines,'quantity')} units in cart`} className="cart-panel"
        action={<button type="button" className="icon-button" aria-label="Clear cart" disabled={Boolean(pending)||!lines.length} onClick={()=>setCart({})}><Trash2 size={18}/></button>}>
        {!lines.length ? <Empty icon={ShoppingCart} text="Your cart is empty" subtext="Select a medicine to add it."/> : <div className="cart-lines">{lines.map(item=><div className="cart-row" key={item.id}>
          <div><strong>{item.name}</strong><small>{money(item.price,config.currency)} / {item.selling_unit.toLowerCase()}</small></div>
          <div className="quantity-stepper">
            <button type="button" aria-label={`Remove one ${item.name}`} disabled={Boolean(pending)} onClick={()=>adjust(item,-1)}><Minus size={15}/></button>
            <span>{item.quantity}</span>
            <button type="button" aria-label={`Add one ${item.name}`} disabled={Boolean(pending)||item.quantity>=Number(item.available)} onClick={()=>adjust(item,1)}><Plus size={15}/></button>
          </div></div>)}</div>}
        <div className="cart-footer"><div className="cart-total"><span>Total</span><strong>{money(total,config.currency)}</strong></div>
          <div className="payment-label">Payment method</div>
          <div className="payment-options">{methods.map(([value,label,Icon])=><button key={value} type="button" aria-pressed={payment===value}
            className={payment===value?'selected':''} disabled={Boolean(pending)} onClick={()=>setPayment(value)}><Icon size={18}/>{label}</button>)}</div>
          {pending && !busy && <div className="inline-note"><RefreshCcw size={16}/><span>Retry the same payment record to confirm the receipt.</span></div>}
          <ErrorText>{error}</ErrorText>
          <Button tone="primary" icon={ArrowRight} disabled={busy||(!pending&&(!lines.length||!config.checkout||closed))} onClick={submit}>
            {busy?'Confirming…':pending?'Retry confirmation':'Record payment'}</Button>
        </div>
      </Panel>
    </div>
    {receipt && <ReceiptDialog sale={receipt} config={config} onClose={()=>setReceipt(null)} onView={()=>go('sales',receipt.id)}/>}
  </>;
}

function ReceiptPrint({ sale,config }) {
  return <div className="receipt-sheet">
    <h3>{config.name}</h3><p>{config.address}</p><p>{config.demo?'Demo receipt':'Sales record'}</p>
    <div className="receipt-meta"><strong>{receiptNo(sale.receipt)}</strong><span>{prettyDate(sale.business_date)} · {clockTime(sale.created_at,config.timezone)}</span>
      <span>Cashier</span><span>{sale.cashier}</span><span>Payment</span><span>{title(sale.payment)}</span></div>
    {sale.lines.map(line=><div className="receipt-line" key={line.id}><div><strong>{line.name}</strong><small>{count(line.quantity)} × {money(line.unit_price,sale.currency)} / {line.selling_unit.toLowerCase()}</small>
      <small>{line.allocations.map(batch=>`${batch.lot} × ${batch.quantity}`).join(' · ')}</small></div>
      <strong>{money(line.quantity*line.unit_price,sale.currency)}</strong></div>)}
    <div className="cart-total"><span>Original total</span><strong>{money(sale.total,sale.currency)}</strong></div>
    {sale.reversals.map(row=><section className="reversal-slip" key={row.id}>
      <div className="receipt-line"><div><strong>{title(row.kind)} RF-{String(row.refund).padStart(5,'0')}</strong><small>{prettyDate(row.business_date)} · {row.approved_by}</small>
        <small>{row.reason}</small></div><strong>{money(-row.total,sale.currency)}</strong></div>
      {row.allocations.map((line,index)=><small key={index}>{line.name} · {line.lot} × {line.quantity} · {title(line.disposition)}</small>)}
    </section>)}
    {sale.reversals.length>0 && <div className="cart-total"><span>Net after reversals</span><strong>{money(sale.total-sum(sale.reversals,'total'),sale.currency)}</strong></div>}
  </div>;
}

function ReceiptDialog({ sale,config,manager,day,change,onClose,onSaved,onView }) {
  const [kind,setKind] = useState('');
  const voided = sale.reversals.some(row=>row.kind==='void');
  const returnable = sale.lines.flatMap(line=>line.allocations.filter(batch=>batch.quantity>batch.returned).map(batch=>({
    ...batch,line_id:line.id,name:line.name,available:batch.quantity-batch.returned
  })));
  function reverse(fields,key) {
    const reason = fields.reason;
    const body = kind==='void' ? { kind,reason,disposition:fields.disposition } : {
      kind,reason,allocations:returnable.flatMap((row,index)=>Number(fields['quantity'+index])>0?[{
        line_id:row.line_id,batch_id:row.batch_id,quantity:Number(fields['quantity'+index]),disposition:fields['disposition'+index]
      }]:[])
    };
    if (kind==='return' && !body.allocations.length) throw new Error('Enter the quantity returned for at least one batch.');
    return change('/sales/'+sale.id+'/reversals',body,key);
  }
  return <Modal title={receiptNo(sale.receipt)} subtitle={kind ? title(kind)+' approval' : 'Receipt details'} wide={Boolean(kind)} onClose={onClose} className="print-dialog">
    <ReceiptPrint sale={sale} config={config}/>
    {kind ? <ActionForm label={kind==='void'?'Approve void':'Approve return'} onCancel={()=>setKind('')} onDone={result=>{onSaved(result);setKind('');}} onAction={reverse}>
      {kind==='void' ? <Field label="Stock disposition" full><select name="disposition">{dispositions}</select></Field> :
        <div className="return-rows full">{returnable.map((row,index)=><div className="return-row" key={row.line_id+row.batch_id}>
          <div><strong>{row.name}</strong><small>{row.lot} · {row.available} remaining</small></div>
          <Field label="Quantity"><input type="number" name={'quantity'+index} min="0" max={row.available} defaultValue="0" required/></Field>
          <Field label="Disposition"><select name={'disposition'+index}>{dispositions}</select></Field>
        </div>)}</div>}
      <Field label="Reason for reversal" full><textarea required minLength={3} maxLength={500} name="reason"/></Field>
    </ActionForm> : <div className="receipt-actions">
      {manager && !voided && returnable.length>0 && <Button onClick={()=>setKind('return')}>Record return</Button>}
      {manager && !sale.reversals.length && sale.business_date===day && <Button tone="danger" onClick={()=>setKind('void')}>Void sale</Button>}
      {onView && <Button onClick={onView}>View sale</Button>}
      <Button tone="primary" icon={Printer} onClick={()=>window.print()}>Print</Button>
    </div>}
  </Modal>;
}

export function Sales({ workspace,config,api,change,manager,announce,jump }) {
  const targetReceipt = jump || '';
  const [day,setDay] = useState(workspace.day);
  const [rows,setRows] = useState(workspace.sales);
  const [receipt,setReceipt] = useState(null);
  const [search,setSearch] = useState('');
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(false);
  useEffect(()=>{
    if (!day) return;
    let active = true;
    setLoading(true);
    setError('');
    api('/sales?day='+day).then(result=>{if(active)setRows(result);}).catch(problem=>{if(active)setError(problem.message);})
      .finally(()=>{if(active)setLoading(false);});
    return () => { active=false; };
  },[api,day,workspace.sales]);
  useEffect(()=>{
    if (!targetReceipt) return;
    let active=true;
    api('/sales/'+targetReceipt).then(result=>{if(active)setReceipt(result);}).catch(problem=>{if(active)setError(problem.message);});
    return ()=>{active=false;};
  },[api,targetReceipt]);
  const filtered = rows.filter(row=>`${receiptNo(row.receipt)} ${row.cashier} ${row.payment}`.toLowerCase().includes(search.toLowerCase().trim()));
  return <>
    <PageHeading title="Sales & returns" subtitle="Find receipts and review all linked reversals."/>
    <Panel title="Sales history" subtitle={manager?'All staff receipts for the selected day.':'Receipts you issued on the selected day.'}>
      <div className="table-tools"><SearchBox value={search} onChange={setSearch} placeholder="Search receipt or payment…"/>
        <input aria-label="Business date" type="date" value={day} required max={workspace.day} onChange={e=>setDay(e.target.value)}/></div>
      <div className="table-message"><ErrorText>{error}</ErrorText></div>
      {loading ? <Spinner text="Loading sales…"/> : <SaleTable rows={error?[]:filtered} config={config} onOpen={row=>
        api('/sales/'+row.id).then(setReceipt).catch(problem=>setError(problem.message))}/>}
    </Panel>
    {receipt && <ReceiptDialog sale={receipt} {...{ config,manager,change }} day={workspace.day} onClose={()=>setReceipt(null)}
      onSaved={result=>{setReceipt(result);announce('Reversal recorded.');}}/>}
  </>;
}
