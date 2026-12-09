import { useEffect, useState } from 'react';
import { ArrowDownToLine, CalendarCheck, KeyRound, Plus, UserRound } from 'lucide-react';
import { clockTime, minor, money, prettyDate, receiptNo, sum, title } from './api';
import { ActionForm, Button, DataTable, ErrorText, Field, Modal, PageHeading, Panel, PillBadge, Spinner } from './ui';
import { SaleTable } from './Dashboard';

export function Reports({ workspace,config,api,change,announce,go }) {
  const [day,setDay] = useState(workspace.day);
  const [data,setData] = useState(null);
  const [tab,setTab] = useState('payments');
  const [error,setError] = useState('');
  const [close,setClose] = useState(false);
  const [revision,setRevision] = useState(0);
  const [format,setFormat] = useState('payments');
  useEffect(()=>{
    if (!day) return;
    let active=true;
    setData(null);
    setError('');
    api('/reports/'+day).then(result=>{if(active)setData(result);}).catch(problem=>{if(active)setError(problem.message);});
    return ()=>{active=false;};
  },[api,day,revision]);
  const value = minorUnits => money(minorUnits,config.currency);
  const tabs = [['payments','Payments'],['sales','Sales'],['refunds','Refunds'],['movements','Stock movements'],['audit','Audit history']];
  const time = row => clockTime(row.created_at,config.timezone);
  return <>
    <PageHeading title="Daily reports" subtitle="Reconcile sales, refunds, and stock movements by business day.">
      <input aria-label="Business date" type="date" value={day} max={workspace.day} onChange={e=>setDay(e.target.value)}/>
      <Button tone="primary" icon={CalendarCheck} disabled={!data || Boolean(data.close)} onClick={()=>setClose(true)}>{data?.close?'Day closed':'Close day'}</Button>
    </PageHeading>
    <ErrorText>{error}</ErrorText>
    {!data && !error && <Spinner text="Loading daily report…"/>}
    {data && <>
      <div className="metrics report-metrics">{[
        ['Gross sales',value(sum(data.totals,'gross')),`${data.sale_count} receipts`],
        ['Refunds',value(sum(data.totals,'refunds')),`${data.refund_count} reversals`],
        ['Net sales',value(sum(data.totals,'net')),'Gross sales less refunds']
      ].map(([label,amount,note])=><div className="metric" key={label}><div className="metric-top">{label}</div><strong>{amount}</strong><small>{note}</small></div>)}</div>
      <Panel title={prettyDate(data.day,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
        subtitle={data.close?`Closed by ${data.close.closed_by} at ${time(data.close)}`:'Open business day'}
        action={<div className="export-controls"><select aria-label="CSV report" value={format} onChange={e=>setFormat(e.target.value)}>
          {[...tabs,['allocations','Receipt batches']].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
          <Button icon={ArrowDownToLine} onClick={()=>api('/exports/'+format+'/'+day,{download:format+'-'+day+'.csv'}).catch(problem=>announce(problem.message))}>Export CSV</Button></div>}>
        <div className="tabs inventory-toolbar">{tabs.map(([id,label])=><button key={id} className={tab===id?'chosen':''} onClick={()=>{setTab(id);setFormat(id);}}>{label}</button>)}</div>
        {tab==='payments' && <DataTable rows={data.totals} getKey={row=>row.payment} columns={[
          {label:'Payment method',render:row=><strong>{title(row.payment)}</strong>},
          {label:'Gross sales',align:true,render:row=>value(row.gross)},
          {label:'Refunds',align:true,render:row=>value(row.refunds)},
          {label:'Net sales',align:true,render:row=>value(row.net)},
          ...(data.close?[{label:'Confirmed',align:true,render:row=>value(data.close.counted[row.payment])},
            {label:'Difference',align:true,render:row=>value(data.close.counted[row.payment]-Number(row.net))}]:[])
        ]}/>}
        {tab==='payments' && data.close?.notes && <div className="report-note">{data.close.notes}</div>}
        {tab==='sales' && <SaleTable rows={data.sales} config={config} onOpen={row=>go('sales',row.id)}/>}
        {tab==='refunds' && <DataTable rows={data.refunds} empty="No refunds on this date" columns={[
          {label:'Refund',render:row=>'RF-'+String(row.refund).padStart(5,'0')},{label:'Original receipt',render:row=>receiptNo(row.receipt)},
          {label:'Time',render:time},{label:'Type',render:row=>title(row.kind)},{label:'Approved by',render:row=>row.staff},
          {label:'Reason',render:row=>row.reason},{label:'Amount',align:true,render:row=>money(row.total,row.currency)}
        ]}/>}
        {tab==='movements' && <DataTable rows={data.movements} empty="No stock movements on this date" columns={[
          {label:'Time',render:time},{label:'Medicine',render:row=><strong>{row.name}</strong>},
          {label:'Batch',render:row=>row.lot},{label:'Movement',render:row=>title(row.kind)},
          {label:'Quantity',render:row=>row.quantity},{label:'Regular Δ',render:row=>row.sellable_delta},
          {label:'Quarantine Δ',render:row=>row.quarantine_delta},{label:'Staff',render:row=>row.staff},{label:'Reason',render:row=>row.reason}
        ]}/>}
        {tab==='audit' && <DataTable rows={data.audit} empty="No audit activity on this date" columns={[
          {label:'Time',render:time},{label:'Staff',render:row=>row.staff},{label:'Action',render:row=>title(row.action)},
          {label:'Details',render:row=><details><summary>View</summary><small className="audit-detail">{Object.entries(row.details)
            .map(([key,value])=>`${title(key)}: ${typeof value==='object'?JSON.stringify(value):value}`).join(' · ')||row.target}</small></details>}
        ]}/>}
      </Panel>
    </>}
    {close && data && <Modal title="Confirm daily close" subtitle={`Closing ${prettyDate(day)} locks new activity for that business day.`} onClose={()=>setClose(false)}>
      <ActionForm label="Close business day" onCancel={()=>setClose(false)} onAction={(fields,key)=>change('/close',{
        day,counted:Object.fromEntries(data.totals.map(row=>[row.payment,minor(fields[row.payment])])),
        expected:Object.fromEntries(data.totals.map(row=>[row.payment,Number(row.net)])),notes:fields.notes
      },key)} onDone={()=>{setClose(false);setRevision(revision+1);announce('Business day closed.');}}>
        {data.totals.map(row=><Field key={row.payment} label={title(row.payment)+' confirmed'} hint={'Reported '+value(row.net)}>
          <input required name={row.payment} type="number" step=".01" defaultValue={(Number(row.net)/100).toFixed(2)}/></Field>)}
        <Field label="Notes" hint="Explain any differences from the reported amounts." full><textarea name="notes" maxLength={500}/></Field>
      </ActionForm>
    </Modal>}
  </>;
}

export function Staff({ workspace,api,change,announce }) {
  const [rows,setRows] = useState(null);
  const [error,setError] = useState('');
  const [dialog,setDialog] = useState(null);
  const [revision,setRevision] = useState(0);
  const close = () => setDialog(null);
  useEffect(()=>{
    let active=true;
    api('/staff').then(result=>{if(active)setRows(result);}).catch(problem=>{if(active)setError(problem.message);});
    return ()=>{active=false;};
  },[api,revision]);
  function done(message) {
    close();
    setRevision(revision+1);
    announce(message);
  }
  return <>
    <PageHeading title="Staff access" subtitle="Manage individual staff accounts and permissions.">
      <Button icon={Plus} tone="primary" onClick={()=>setDialog({type:'add'})}>Add staff account</Button>
    </PageHeading>
    <Panel title="Staff directory" subtitle="Managers authorize stock changes, reversals, and daily close.">
      <div className="table-message"><ErrorText>{error}</ErrorText></div>
      {rows ? <DataTable rows={rows} columns={[
        {label:'Name',render:row=><div className="medicine-cell"><span className="medicine-icon mint"><UserRound size={18}/></span><div><strong>{row.name}</strong><small>{row.email}</small></div></div>},
        {label:'Role',render:row=>title(row.role)},
        {label:'Status',render:row=><PillBadge tone={row.active?'mint':'rose'}>{row.active?'Active':'Revoked'}</PillBadge>},
        {label:'Added',render:row=>prettyDate(row.created_at)},
        {label:'Actions',align:true,render:row=><div className="staff-actions"><button className="table-link" onClick={()=>setDialog({type:'reset',row})}>Reset password</button>
          {row.id!==workspace.staff.id && <button className="table-link" onClick={()=>setDialog({type:'access',row})}>{row.active?'Revoke':'Restore'}</button>}</div>}
      ]}/> : !error && <Spinner text="Loading staff…"/>}
    </Panel>
    {dialog?.type==='add' && <Modal title="Add staff account" subtitle="Create an individual login for the employee." onClose={close}>
      <ActionForm label="Create account" onCancel={close} onDone={()=>done('Staff account created.')} onAction={(fields,key)=>change('/staff',fields,key)}>
        <Field label="Full name"><input required name="name" maxLength={160}/></Field>
        <Field label="Email address"><input type="email" required name="email"/></Field>
        <Field label="Role"><select name="role"><option value="cashier">Cashier</option><option value="manager">Manager</option></select></Field>
        <Field label="Initial password" hint="At least 12 characters. Share through an approved secure channel."><input type="password" required minLength={12} maxLength={128} autoComplete="new-password" name="password"/></Field>
      </ActionForm></Modal>}
    {dialog?.type==='reset' && <Modal title="Reset password" subtitle={dialog.row.email} onClose={close}>
      <ActionForm label="Reset password" onCancel={close} onDone={()=>done('Password reset and previous sessions revoked.')} onAction={(fields,key)=>change('/staff/'+dialog.row.id,fields,key,'PATCH')}>
        <Field label="New password" full hint="At least 12 characters. This ends the account’s existing sessions."><input type="password" required minLength={12} maxLength={128} autoComplete="new-password" name="password"/></Field>
      </ActionForm></Modal>}
    {dialog?.type==='access' && <Modal title={dialog.row.active?'Revoke staff access':'Restore staff access'} subtitle={dialog.row.email} onClose={close}>
      <ActionForm label={dialog.row.active?'Revoke access':'Restore access'} onCancel={close} onDone={()=>done('Staff access updated.')}
        onAction={(_,key)=>change('/staff/'+dialog.row.id,{active:!dialog.row.active},key,'PATCH')}>
        <div className="inline-note full"><KeyRound size={18}/>{dialog.row.active?'This immediately ends their existing sessions.':'They can sign in with their current password.'}</div>
      </ActionForm></Modal>}
  </>;
}
