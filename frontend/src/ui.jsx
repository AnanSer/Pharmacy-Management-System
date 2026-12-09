import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Box, Check, Cross, FlaskConical, HeartPulse, PackageSearch, Pill, Search, ShieldPlus, X } from 'lucide-react';

export function Brand({ name = 'Lotus Pharmacy' }) {
  return <div className="brand"><span className="brand-mark"><Cross size={21} strokeWidth={2.6}/></span><span><strong>{name}</strong><small>Pharmacy workspace</small></span></div>;
}

export function ErrorText({ children }) {
  return children ? <div className="error-message" role="alert"><AlertCircle size={17}/>{children}</div> : null;
}

export function PageHeading({ eyebrow, title, children, subtitle }) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children && <div className="heading-actions">{children}</div>}</div>;
}

export function Panel({ title, subtitle, action, children, className = '' }) {
  return <section className={'panel '+className}><div className="panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

export function Button({ children, tone = 'secondary', icon: Icon, ...props }) {
  return <button type="button" className={'button '+tone} {...props}>{Icon && <Icon size={17}/>}<span>{children}</span></button>;
}

export function PillBadge({ children, tone = 'mint' }) {
  return <span className={'badge '+tone}>{children}</span>;
}

export function SearchBox({ value, onChange, placeholder = 'Search medicines…' }) {
  return <label className="search-box"><Search size={18}/><input aria-label={placeholder.replace('…','')} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}

export function Empty({ text, subtext, icon: Icon = PackageSearch }) {
  return <div className="empty"><span><Icon size={23}/></span><strong>{text}</strong>{subtext && <p>{subtext}</p>}</div>;
}

export function Field({ label, hint, children, full = false }) {
  return <label className={'field '+(full ? 'full' : '')}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function DataTable({ columns, rows, getKey = row=>row.id, empty = 'No records to show' }) {
  if (!rows.length) return <Empty text={empty}/>;
  return <div className="table-scroller"><table><thead><tr>{columns.map(column=><th key={column.label} className={column.align ? 'align-right' : ''} scope="col">{column.label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={getKey(row)}>{columns.map(column=><td key={column.label} className={column.align ? 'align-right' : ''}>{column.render(row)}</td>)}</tr>)}</tbody></table></div>;
}

export function Modal({ title, subtitle, onClose, children, wide = false, className = '' }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className={(wide ? 'wide ' : '')+className} onCancel={event=>{event.preventDefault(); onClose();}}>
    <div className="modal-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={21}/></button></div>
    {children}
  </dialog>;
}

export function ActionForm({ children, onAction, onDone, onCancel, label = 'Save changes', className = 'form-grid' }) {
  const [working,setWorking] = useState(false);
  const [error,setError] = useState('');
  const pending = useRef(null);
  async function submit(event) {
    event.preventDefault();
    if (working) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const signature = JSON.stringify(fields);
    if (pending.current?.signature !== signature) pending.current = { signature,key:crypto.randomUUID() };
    setWorking(true);
    setError('');
    try {
      const result = await onAction(fields,pending.current.key);
      onDone?.(result);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setWorking(false);
    }
  }
  return <form onSubmit={submit} className={className}><fieldset disabled={working} className={className}>
    {children}
    <div className="full"><ErrorText>{error}</ErrorText></div>
    <div className="form-actions full">{onCancel && <Button onClick={onCancel}>Cancel</Button>}
      <Button type="submit" tone="primary" icon={Check}>{working ? 'Saving…' : label}</Button></div>
  </fieldset></form>;
}

const categoryStyle = {
  'Pain relief': ['mint',Pill], Allergy: ['violet',HeartPulse], Vitamins: ['amber',FlaskConical],
  'Digestive care': ['blue',Pill], Respiratory: ['violet',FlaskConical], 'First aid': ['blue',ShieldPlus]
};
export function MedicineIcon({ category }) {
  const [tone,Icon] = categoryStyle[category] || ['mint',Box];
  return <span className={'medicine-icon '+tone}><Icon size={19}/></span>;
}

export function MedicineCell({ item, detail }) {
  return <div className="medicine-cell"><MedicineIcon category={item.category}/><div><strong>{item.name}</strong><small>{detail || item.sku}</small></div></div>;
}

export function TextLink({ children, onClick }) {
  return <button type="button" className="text-link" onClick={onClick}>{children}<ArrowUpRight size={15}/></button>;
}

export function Spinner({ text = 'Loading workspace…' }) {
  return <div className="loading"><span className="spinner"/>{text}</div>;
}
