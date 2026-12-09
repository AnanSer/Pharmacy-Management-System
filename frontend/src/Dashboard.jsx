import { CalendarDays, Clock3, Package, Plus, TriangleAlert, Wallet } from 'lucide-react';
import { clockTime, count, money, prettyDate, receiptNo, sum, title } from './api';
import { Button, DataTable, Empty, MedicineCell, PageHeading, Panel, PillBadge, TextLink } from './ui';

function Metric({ title, value, detail, icon:Icon, tone }) {
  return <section className="metric"><div className="metric-top"><span className={'metric-icon '+tone}><Icon size={20}/></span><span>{title}</span></div><strong>{value}</strong><small>{detail}</small></section>;
}

function Chart({ trend, currency }) {
  if (!trend.length) return <Empty text="No sales activity" subtext="Sales appear here after checkout." icon={Wallet}/>;
  const maximum = Math.max(100,...trend.map(row=>Number(row.gross)),...trend.map(row=>Number(row.refunds)));
  const magnitude = 10 ** Math.floor(Math.log10(maximum / 4));
  const step = Math.ceil(maximum / 4 / magnitude) * magnitude;
  const scale = step * 4;
  const ticks = [4,3,2,1,0];
  return <div className="chart-wrap">
    <div className="chart" role="img" aria-label={trend.map(row=>`${row.day}: sales ${money(row.gross,currency)}, refunds ${money(row.refunds,currency)}`).join('. ')}>
      <div className="chart-y">{ticks.map(tick=><span key={tick}>{count(step*tick/100)}</span>)}</div>
      <div className="chart-main"><div className="chart-lines">{ticks.map(tick=><div key={tick}/>)}</div>
        <div className="chart-bars">{trend.map((row,index)=><div key={row.day} className="chart-col">
          <div className={'bar-pair '+(index===trend.length-1?'current':'')} title={`${prettyDate(row.day)} · ${money(row.gross,currency)} in sales`}>
            <div className="bar gross" style={{ height:`${100*Number(row.gross)/scale}%` }}/>
            {Number(row.refunds)>0 && <div className="bar refund" style={{ height:`${100*Number(row.refunds)/scale}%` }}/>}
          </div><span>{prettyDate(row.day,{ weekday:'short' })}</span></div>)}</div>
      </div>
    </div><div className="chart-legend"><span><i/> Gross sales</span><span><i/> Refunds</span></div>
  </div>;
}

export function SaleTable({ rows, config, onOpen, compact = false }) {
  const columns = [
    { label:'Receipt',render:row=><button type="button" className="table-link" onClick={()=>onOpen(row)}>{receiptNo(row.receipt)}</button> },
    { label:'Time',render:row=>clockTime(row.created_at,config.timezone) },
    { label:'Cashier',render:row=>row.cashier },
    { label:'Payment',render:row=>title(row.payment) },
    { label:'Status',render:row=><PillBadge tone={row.voided?'rose':row.has_return?'amber':'mint'}>
      {row.voided?'Voided':row.has_return?'Returned':'Completed'}</PillBadge> },
    { label:'Total',align:true,render:row=><strong>{money(row.total,row.currency || config.currency)}</strong> }
  ];
  return <DataTable rows={rows} columns={compact ? columns.filter(column=>column.label!=='Cashier') : columns} empty="No sales on this date"/>;
}

export default function Dashboard({ workspace,config,manager,go }) {
  const { inventory,batches,summary,trend,sales,staff,day } = workspace;
  const low = inventory.filter(item=>Number(item.available)<=item.reorder_level);
  const expiryLimit = new Date(new Date(day).valueOf()+30*86400000).toISOString().slice(0,10);
  const expiring = batches.filter(batch=>batch.sellable>0 && !batch.expired && batch.expiry<=expiryLimit);
  const hour = Number(new Intl.DateTimeFormat('en-GB',{ hour:'numeric',hourCycle:'h23',timeZone:config.timezone }).format(new Date()));
  const greeting = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  return <>
    <PageHeading title={`Good ${greeting}, ${staff.name.split(' ')[0]}`}
      subtitle="Here’s what’s happening at your pharmacy today.">
      <span className="date-chip"><CalendarDays size={17}/>{prettyDate(day,{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span>
      <Button tone="primary" icon={Plus} onClick={()=>go('checkout')}>New sale</Button>
    </PageHeading>
    <div className="metrics">
      <Metric title={manager?'Net sales today':'Your sales today'} value={money(manager?sum(summary.totals,'net'):sum(sales,'total')-sum(sales,'refunded'),config.currency)} detail={manager?`${summary.sale_count} receipts issued today`:`${sales.length} receipts issued today`} tone="mint" icon={Wallet}/>
      <Metric title="Medicines in stock" value={count(inventory.filter(item=>Number(item.available)>0).length)} detail={`${count(inventory.length)} catalog items`} tone="blue" icon={Package}/>
      <Metric title="Low-stock items" value={count(low.length)} detail="At or below reorder level" tone="amber" icon={TriangleAlert}/>
      <Metric title="Expiring soon" value={count(expiring.length)} detail="Batches due within 30 days" tone="violet" icon={Clock3}/>
    </div>
    <div className={'dashboard-grid '+(!manager?'cashier-grid':'')}>
      {manager && <Panel title="Sales activity" subtitle="Gross sales and refunds over the last 7 days" action={<span className="date-chip compact">Last 7 days</span>}><Chart trend={trend} currency={config.currency}/></Panel>}
      <Panel title="Stock alerts" subtitle="Items that need your attention" action={<span className="alert-indicator">{low.length+expiring.length}</span>}>
        <div className="stock-alerts">{[...low.map(item=>({ key:item.id,item,detail:`${count(item.available)} ${item.selling_unit.toLowerCase()}${Number(item.available)===1?'':'s'} available`, label:Number(item.available)?'Low stock':'Out of stock',tone:'amber' })),
          ...expiring.map(batch=>({ key:batch.id,item:{...batch,category:inventory.find(item=>item.id===batch.medicine_id)?.category},detail:`Expires ${prettyDate(batch.expiry)}`,label:'Expiring',tone:'violet' }))]
          .slice(0,4).map(row=><button className="alert-row" key={row.key} onClick={()=>go('inventory',row.item.sku)}>
            <MedicineCell item={row.item} detail={row.detail}/><PillBadge tone={row.tone}>{row.label}</PillBadge>
          </button>)}
          {!low.length && !expiring.length && <Empty text="Stock looks good" subtext="No low stock or upcoming expiry alerts."/>}</div>
        <div className="panel-footer"><TextLink onClick={()=>go('inventory')}>View inventory</TextLink></div>
      </Panel>
    </div>
    <Panel title="Recent sales" subtitle="Today’s latest checkout activity" action={<TextLink onClick={()=>go('sales')}>All sales</TextLink>}>
      <SaleTable rows={sales.slice(0,5)} config={config} onOpen={row=>go('sales',row.id)}/>
    </Panel>
  </>;
}
