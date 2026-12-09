import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowRight, Boxes, ChevronDown, CircleHelp, ClipboardList, LayoutDashboard,
  LogOut, Menu, PackageCheck, Plus, ReceiptText, ShieldCheck, ShoppingCart, Users, X } from 'lucide-react';
import { request } from './api';
import { Brand, Button, ErrorText, Modal, Spinner } from './ui';
import Dashboard from './Dashboard';
import Inventory from './Inventory';
import { Checkout, Sales } from './PointOfSale';
import { Reports, Staff } from './Management';

const nav = [
  { id:'overview',label:'Overview',icon:LayoutDashboard },
  { id:'checkout',label:'Point of sale',icon:ShoppingCart },
  { id:'inventory',label:'Inventory',icon:Boxes },
  { id:'receiving',label:'Receiving',icon:PackageCheck,manager:true },
  { id:'sales',label:'Sales & returns',icon:ReceiptText },
  { id:'reports',label:'Daily reports',icon:ClipboardList,manager:true },
  { id:'import',label:'Opening stock',icon:ArrowDownToLine,manager:true },
  { id:'staff',label:'Staff access',icon:Users,manager:true }
];
const getPage = () => nav.some(item=>item.id===location.hash.slice(1)) ? location.hash.slice(1) : 'overview';

function Login({ config, onLogin, setupError }) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function login(credentials) {
    setBusy(true);
    setError('');
    try { onLogin(await request('/login',{ method:'POST',body:credentials })); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  return <main className="login">
    <div className="login-form">
      <Brand name={config?.name}/>
      <div className="login-card"><div className="eyebrow">STAFF ACCESS</div><h1>Welcome back</h1><p>Sign in to your pharmacy workspace.</p>
        <form onSubmit={event=>{event.preventDefault();login(Object.fromEntries(new FormData(event.currentTarget)));}}>
          <label className="field"><span>Email address</span><input required name="email" type="email" autoComplete="username" placeholder="you@example.com"/></label>
          <label className="field"><span>Password</span><input required name="password" type="password" autoComplete="current-password" placeholder="Enter your password"/></label>
          <ErrorText>{error || setupError}</ErrorText>
          <Button tone="primary" icon={ArrowRight} type="submit" disabled={busy || !config}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        </form>
        {config?.demoLogin && <div className="demo-entry"><span>Explore a fictional pharmacy</span><div>
          {['manager','cashier'].map(role=><Button key={role} disabled={busy} onClick={()=>login({
            email:role+'@lotus.example',password:'Lotus-demo-2026!'
          })}>Demo {role}</Button>)}</div></div>}
      </div>
    </div>
    <section className="login-visual"><div className="visual-grid"/><div className="login-visual-inner">
      <div className="login-visual-icon"><Activity size={38}/></div>
      <h2>Run your pharmacy<br/>with confidence.</h2><p>Inventory, batch tracking, and checkout in one workspace.</p>
      <div className="visual-features"><span><Boxes size={17}/> Batch inventory</span><span><ReceiptText size={17}/> Point of sale</span><span><ShieldCheck size={17}/> Staff access</span></div>
    </div></section>
  </main>;
}

export default function App() {
  const [config,setConfig] = useState(null);
  const [token,setToken] = useState(()=>sessionStorage.getItem('lotus-session') || '');
  const [workspace,setWorkspace] = useState(null);
  const [error,setError] = useState('');
  const [page,setPage] = useState(getPage);
  const [menu,setMenu] = useState(false);
  const [profile,setProfile] = useState(false);
  const [help,setHelp] = useState(false);
  const [flash,setFlash] = useState('');
  const [jump,setJump] = useState('');

  function leave() {
    sessionStorage.removeItem('lotus-session');
    setToken('');
    setWorkspace(null);
    setProfile(false);
  }
  const api = useCallback(async (path,options) => {
    try { return await request(path,{ ...options,token }); }
    catch (problem) { if (problem.status===401) leave(); throw problem; }
  },[token]);
  const refresh = useCallback(async () => {
    const result = await api('/workspace');
    setWorkspace(result);
    setError('');
    return result;
  },[api]);

  useEffect(()=>{ request('/config').then(setConfig).catch(problem=>setError(problem.message)); },[]);
  useEffect(()=>{
    if (!token) return;
    refresh().catch(problem=>{ if (problem.status!==401) setError(problem.message); });
  },[token,refresh]);
  useEffect(()=>{
    function onHash() { setPage(getPage()); setMenu(false); setProfile(false); window.scrollTo(0,0); }
    window.addEventListener('hashchange',onHash);
    return () => window.removeEventListener('hashchange',onHash);
  },[]);
  useEffect(()=>{
    if (!flash) return;
    const timer = setTimeout(()=>setFlash(''),4500);
    return () => clearTimeout(timer);
  },[flash]);

  function go(next, selection = '') {
    setJump(selection);
    setPage(next);
    if (location.hash !== '#'+next) location.hash = next;
    setMenu(false);
    window.scrollTo(0,0);
  }
  function login(result) {
    sessionStorage.setItem('lotus-session',result.token);
    setError('');
    setToken(result.token);
  }
  async function logout() {
    try { await api('/logout',{ method:'POST' }); }
    catch (problem) { if (problem.status!==401) { setFlash(problem.message); return; } }
    leave();
  }
  async function change(path,body,key,method='POST') {
    const result = await api(path,{ method,body,key });
    refresh().catch(()=>setFlash('Changes saved. Refresh the workspace to see updated balances.'));
    return result;
  }
  const announce = message => setFlash(message);
  if (!token) return <Login config={config} onLogin={login} setupError={error}/>;
  if (!workspace || !config) return <main className="initial">
    {error ? <div><ErrorText>{error}</ErrorText><Button onClick={()=>location.reload()}>Retry connection</Button> <Button onClick={leave}>Back to sign in</Button></div> : <Spinner/>}
  </main>;
  const manager = workspace.staff.role === 'manager';
  const active = nav.find(item=>item.id===page && (manager || !item.manager))?.id || 'overview';
  const links = nav.filter(item=>manager || !item.manager);
  const props = { workspace,config,api,change,manager,go,announce,refresh,jump };
  const initials = workspace.staff.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
  return <div className="shell">
    {menu && <button className="sidebar-scrim" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <aside className={'sidebar '+(menu ? 'open' : '')}>
      <a href="#overview" className="brand-link" onClick={()=>go('overview')}><Brand name={config.name}/></a>
      <nav aria-label="Main navigation">
        <div className="nav-title">WORKSPACE</div>
        {links.filter(item=>['overview','checkout','inventory','receiving','sales'].includes(item.id)).map(({id,label,icon:Icon})=>
          <a key={id} href={'#'+id} onClick={()=>setJump('')} className={active===id ? 'active' : ''} aria-current={active===id ? 'page' : undefined}><Icon size={19}/>{label}</a>)}
        {manager && <><div className="nav-title">MANAGEMENT</div>
          {links.filter(item=>['reports','import','staff'].includes(item.id)).map(({id,label,icon:Icon})=>
            <a key={id} href={'#'+id} className={active===id?'active':''} aria-current={active===id?'page':undefined}><Icon size={19}/>{label}</a>)}</>}
      </nav>
      <div className="sidebar-bottom">
        <button className="support-link" onClick={()=>setHelp(true)}><CircleHelp size={19}/> Help & support</button>
        <div className="location"><span className="location-icon"><Plus size={18}/></span><div><strong>{config.demo?'Demo location':config.name}</strong><small>{config.demo?'Addis Ababa, Ethiopia':config.address}</small></div></div>
      </div>
    </aside>
    <div className="main-shell"><header className="topbar">
      <div className="breadcrumb"><button className="icon-button nav-toggle" aria-label="Open navigation" onClick={()=>setMenu(true)}><Menu size={22}/></button>
        <span>Workspace</span><i>/</i><strong>{nav.find(item=>item.id===active).label}</strong></div>
      <div className="topbar-right">{config.demo && <span className="demo-badge"><i/> Demo workspace</span>}
        <div className="profile-wrap"><button className="profile" onClick={()=>setProfile(!profile)} aria-expanded={profile}><span className="avatar">{initials}</span>
          <span className="profile-label"><strong>{workspace.staff.name}</strong><small>{manager?'Manager':'Cashier'}</small></span><ChevronDown size={15}/></button>
          {profile && <div className="profile-menu"><small>{workspace.staff.email}</small><button onClick={logout}><LogOut size={17}/> Sign out</button></div>}</div>
      </div>
    </header>
    <main className="main-content" id="main-content">
      {active==='overview' && <Dashboard {...props}/>}
      {active==='checkout' && <Checkout {...props}/>}
      {['inventory','receiving','import'].includes(active) && <Inventory key={active} {...props} page={active}/>}
      {active==='sales' && <Sales {...props}/>}
      {active==='reports' && <Reports {...props}/>}
      {active==='staff' && <Staff {...props}/>}
    </main>
    </div>
    {help && <Modal title="Help & support" onClose={()=>setHelp(false)}>
      <div className="help-content"><p>Contact your pharmacy manager for account changes, stock corrections, or help with daily close.</p>
        <p>For a checkout interruption, keep the cart open while you check the connection. If the sale may have posted, check Sales & returns for its receipt before entering it again.</p>
        <Button onClick={()=>setHelp(false)}>Close</Button></div></Modal>}
    {flash && <div className="toast" role="status"><span>{flash}</span><button className="icon-button" aria-label="Dismiss message" onClick={()=>setFlash('')}><X size={18}/></button></div>}
  </div>;
}
