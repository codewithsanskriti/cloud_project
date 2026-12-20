import React, { useEffect, useMemo, useState } from "react";
import { Activity, Boxes, Cloud, Cpu, Database, Gauge, HardDrive, LogOut, Plus, RefreshCw, Server, ShieldCheck, Users, Wallet, X, Play, Square, Trash2, ArrowRightLeft, Power } from "lucide-react";

const API = import.meta.env.VITE_API_URL || "http://localhost:5001";
const images = ["Ubuntu 24.04 LTS", "Ubuntu 22.04 LTS", "Debian 12", "Windows Server 2022"];
const money = n => `₹${Number(n || 0).toFixed(2)}`;
const shortDate = d => new Date(d).toLocaleString();

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("nimbus_token") || "");
  const [user, setUser] = useState(JSON.parse(localStorage.getItem("nimbus_user") || "null"));
  const [page, setPage] = useState("overview");
  const [hosts, setHosts] = useState([]);
  const [vms, setVms] = useState([]);
  const [events, setEvents] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [bill, setBill] = useState(null);
  const [policy, setPolicy] = useState("best-fit");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [vmForm, setVmForm] = useState({ name: "", tenantId: "", vcpu: 2, ramGb: 4, image: images[0] });
  const [showCreate, setShowCreate] = useState(false);
  const [migrateVm, setMigrateVm] = useState(null);
  const [targetHostId, setTargetHostId] = useState("");

  const request = async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed.");
    return data;
  };
  const load = async () => {
    if (!token || !user) return;
    setLoading(true); setError("");
    try {
      const [vmData, eventData] = await Promise.all([request("/api/vms"), request("/api/events")]);
      setVms(vmData); setEvents(eventData);
      if (user.role === "admin") {
        const [hostData, tenantData] = await Promise.all([request("/api/hosts"), request("/api/tenants")]);
        setHosts(hostData); setTenants(tenantData);
        if (hostData[0]) setPolicy(hostData[0].placementPolicy || "best-fit");
      } else {
        setHosts([]);
        setBill(await request(`/api/tenants/${user.id}/bill`));
      }
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [token, user?.id]);
  const notify = msg => { setNotice(msg); setTimeout(() => setNotice(""), 3500); };
  const logout = () => { localStorage.removeItem("nimbus_token"); localStorage.removeItem("nimbus_user"); setToken(""); setUser(null); setVms([]); };
  const authenticate = async e => {
    e.preventDefault(); setError("");
    try {
      const data = await request(`/api/auth/${authMode === "login" ? "login" : "register"}`, { method: "POST", body: JSON.stringify(authForm) });
      localStorage.setItem("nimbus_token", data.token); localStorage.setItem("nimbus_user", JSON.stringify(data.user));
      setToken(data.token); setUser(data.user);
    } catch (e) { setError(e.message); }
  };
  const createVm = async e => {
    e.preventDefault();
    try {
      await request("/api/vms", { method: "POST", body: JSON.stringify(vmForm) });
      setShowCreate(false); setVmForm({ name: "", tenantId: "", vcpu: 2, ramGb: 4, image: images[0] });
      notify("Virtual machine created successfully."); await load();
    } catch (e) { setError(e.message); }
  };
  const vmAction = async (vm, action, extra = {}) => {
    try {
      await request(`/api/vms/${vm._id}`, { method: "PATCH", body: JSON.stringify({ action, ...extra }) });
      setMigrateVm(null); notify(`VM ${action} completed.`); await load();
    } catch (e) { setError(e.message); }
  };
  const changePolicy = async value => {
    try { await request("/api/admin/policy", { method: "PATCH", body: JSON.stringify({ policy: value }) }); setPolicy(value); notify("Placement policy updated."); await load(); }
    catch (e) { setError(e.message); }
  };
  const toggleHost = async host => {
    try { await request(`/api/admin/hosts/${host._id}/power`, { method: "PATCH", body: JSON.stringify({ poweredOff: !host.poweredOff }) }); notify("Host power state updated."); await load(); }
    catch (e) { setError(e.message); }
  };
  const running = vms.filter(v => v.status === "Running").length;
  const totalCpu = hosts.reduce((a, h) => a + h.virtualCpuCapacity, 0);
  const usedCpu = hosts.reduce((a, h) => a + h.usedCpu, 0);
  const totalRam = hosts.reduce((a, h) => a + h.ramCapacity, 0);
  const usedRam = hosts.reduce((a, h) => a + h.usedRam, 0);

  if (!token || !user) return <div className="auth-shell"><div className="auth-card"><div className="brand-mark"><Cloud size={25}/></div><div className="eyebrow">NIMBUSLAB CLOUD</div><h1>{authMode === "login" ? "Welcome back" : "Create your workspace"}</h1><p className="muted">A simple infrastructure console for virtual machine labs.</p><form onSubmit={authenticate} className="stack-form">{authMode === "register" && <label>Full name<input required value={authForm.name} onChange={e => setAuthForm({...authForm,name:e.target.value})} placeholder="Your name"/></label>}<label>Email address<input required type="email" value={authForm.email} onChange={e => setAuthForm({...authForm,email:e.target.value})} placeholder="you@college.edu"/></label><label>Password<input required minLength="6" type="password" value={authForm.password} onChange={e => setAuthForm({...authForm,password:e.target.value})} placeholder="At least 6 characters"/></label><button className="primary full">{authMode === "login" ? "Sign in" : "Create account"}</button></form>{error && <div className="alert">{error}</div>}<p className="switch-auth">{authMode === "login" ? "New to NimbusLab?" : "Already have an account?"} <button className="link-btn" onClick={() => {setAuthMode(authMode === "login" ? "register" : "login");setError("");}}>{authMode === "login" ? "Create account" : "Sign in"}</button></p><p className="tiny muted">First admin account: set ADMIN_EMAIL in backend environment before registering.</p></div></div>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Cloud size={21}/></div><div><b>NimbusLab</b><small>Cloud console</small></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>
        {[["overview","Overview",Gauge],["vms","Virtual machines",Boxes],...(user.role === "admin" ? [["hosts","Host infrastructure",Server],["tenants","Tenants",Users]] : []),["billing","Billing",Wallet],["events","Event log",Activity]].map(([id,label,Icon]) => <button key={id} className={`nav-item ${page===id?"active":""}`} onClick={() => setPage(id)}><Icon size={17}/>{label}</button>)}
      </nav>
      <div className="sidebar-bottom"><div className="user-chip"><div className="avatar">{user.name?.[0]?.toUpperCase()}</div><div className="user-info"><b>{user.name}</b><small>{user.role === "admin" ? "Administrator" : "Tenant account"}</small></div><button title="Sign out" className="icon-btn" onClick={logout}><LogOut size={16}/></button></div><div className="secure-note"><ShieldCheck size={14}/> Isolated workspace</div></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="eyebrow">INFRASTRUCTURE / {page.toUpperCase()}</div><h1>{({overview:"Overview",vms:"Virtual machines",hosts:"Host infrastructure",tenants:"Tenants",billing:"Usage & billing",events:"Event log"})[page]}</h1></div><div className="top-actions"><span className="role-pill">{user.role}</span><button className="secondary" onClick={load}><RefreshCw size={15}/> Refresh</button>{user.role==="admin" && <button className="primary" onClick={() => setShowCreate(true)}><Plus size={16}/> Create VM</button>}</div></header>
      {notice && <div className="toast">{notice}</div>}{error && <div className="alert alert-row">{error}<button className="icon-btn" onClick={() => setError("")}><X size={15}/></button></div>}
      {loading && <div className="loading-line">Refreshing cloud metrics…</div>}
      {page==="overview" && <>{user.role==="admin" ? <>
        <section className="hero-panel"><div><div className="eyebrow light">CLOUD RESOURCE POOL</div><h2>Your infrastructure, at a glance.</h2><p>Manage simulated compute capacity, workloads and tenant usage from one place.</p></div><div className="hero-icon"><Cloud size={48}/></div></section>
        <div className="metric-grid"><Metric icon={Server} label="Physical hosts" value={hosts.length} sub="Across the resource pool"/><Metric icon={Boxes} label="Active virtual machines" value={running} sub={`${vms.length} total instances`}/><Metric icon={Cpu} label="vCPU allocated" value={`${usedCpu} / ${totalCpu}`} sub={`${totalCpu-usedCpu} vCPU available`}/><Metric icon={HardDrive} label="RAM allocated" value={`${usedRam} / ${totalRam} GB`} sub={`${totalRam-usedRam} GB available`}/></div>
        <div className="section-head"><div><h2>Host utilization</h2><p className="muted">Live usage across your four simulated physical servers.</p></div><button className="text-action" onClick={() => setPage("hosts")}>View infrastructure →</button></div>
        <div className="host-grid">{hosts.map(h=><HostCard key={h._id} host={h}/>)}</div>
        <div className="section-head"><div><h2>Recent virtual machines</h2><p className="muted">Latest workloads in the cloud pool.</p></div><button className="text-action" onClick={() => setPage("vms")}>View all →</button></div><VMTable vms={vms.slice(0,5)} admin={user.role==="admin"} onAction={vmAction} onMigrate={setMigrateVm}/>
      </> : <>
        <section className="hero-panel"><div><div className="eyebrow light">TENANT WORKSPACE</div><h2>Hello, {user.name.split(" ")[0]}.</h2><p>Track your virtual machines and see exactly how your running usage is billed.</p></div><div className="hero-icon"><Boxes size={48}/></div></section>
        <div className="metric-grid"><Metric icon={Boxes} label="Your virtual machines" value={vms.length} sub={`${running} currently running`}/><Metric icon={Activity} label="Running instances" value={running} sub="Only running time is billed"/><Metric icon={Wallet} label="Current usage bill" value={money(bill?.total)} sub="Calculated from start/stop events"/><Metric icon={ShieldCheck} label="Workspace security" value="Active" sub="Your data is tenant-isolated"/></div>
        <div className="section-head"><div><h2>Your virtual machines</h2><p className="muted">Start, stop or terminate your instances.</p></div><button className="primary" onClick={() => setShowCreate(true)}><Plus size={16}/> Request VM</button></div><VMTable vms={vms.slice(0,6)} onAction={vmAction}/>
      </>}</>}
      {page==="vms" && <><div className="section-head"><div><h2>{vms.length} instances</h2><p className="muted">Manage lifecycle and placement of virtual machines.</p></div><button className="primary" onClick={() => setShowCreate(true)}><Plus size={16}/> Create VM</button></div><VMTable vms={vms} admin={user.role==="admin"} onAction={vmAction} onMigrate={setMigrateVm}/></>}
      {page==="hosts" && user.role==="admin" && <><div className="control-strip"><div><b>Placement algorithm</b><p className="muted">Choose how new VMs are assigned to a host.</p></div><select value={policy} onChange={e=>changePolicy(e.target.value)}><option value="best-fit">Best-Fit (default)</option><option value="first-fit">First-Fit</option></select></div><div className="host-grid">{hosts.map(h=><HostCard key={h._id} host={h} admin onPower={toggleHost}/>)}</div><div className="info-banner"><Database size={18}/><span>CPU is overcommitted at 1.5×. RAM is never overcommitted. Stopped VMs retain their host assignment but release resources.</span></div></>}
      {page==="tenants" && user.role==="admin" && <div className="panel"><div className="panel-title">Registered tenants</div><div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Joined</th></tr></thead><tbody>{tenants.map(t=><tr key={t._id}><td>{t.name}</td><td>{t.email}</td><td>{shortDate(t.createdAt)}</td></tr>)}</tbody></table></div></div>}
      {page==="billing" && <>{user.role==="tenant" ? <><div className="bill-total"><div><span className="muted">Total metered usage</span><h2>{money(bill?.total)}</h2><p className="muted">Calculated from recorded running periods.</p></div><Wallet size={34}/></div><div className="metric-grid"><Metric icon={Cpu} label="CPU usage" value={`${(bill?.cpuHours||0).toFixed(3)} vCPU-hrs`} sub={`${money(bill?.cpuCost)} at ₹3 / vCPU-hour`}/><Metric icon={HardDrive} label="RAM usage" value={`${(bill?.ramHours||0).toFixed(3)} GB-hrs`} sub={`${money(bill?.ramCost)} at ₹0.50 / GB-hour`}/></div></> : <div className="panel"><div className="panel-title">Tenant billing</div><div className="table-wrap"><table><thead><tr><th>Tenant</th><th>CPU hours</th><th>RAM hours</th><th>Total</th></tr></thead><tbody>{tenants.map(t=><TenantBill key={t._id} tenant={t} request={request}/>)}</tbody></table></div></div>}<div className="info-banner"><Activity size={18}/><span>Billing uses each VM's START and STOP/TERMINATE event timestamps. Creation time is not billed. Running sessions continue accruing until stopped.</span></div></>}
      {page==="events" && <div className="panel"><div className="panel-title">Activity history <span className="muted small">Latest 100 events</span></div><div className="table-wrap"><table><thead><tr><th>Event</th><th>Virtual machine</th>{user.role==="admin"&&<th>Tenant</th>}<th>Time</th><th>Details</th></tr></thead><tbody>{events.map(e=><tr key={e._id}><td><span className={`event-tag ${e.type.toLowerCase()}`}>{e.type}</span></td><td>{e.vmId?.name || "Deleted VM"}</td>{user.role==="admin"&&<td>{e.tenantId?.name}</td>}<td>{shortDate(e.at)}</td><td>{e.note || e.targetHostId?.name || e.hostId?.name || "—"}</td></tr>)}</tbody></table></div></div>}
      <footer> NIMBUSLAB <span>·</span> Simulated IaaS environment <span>·</span> No real infrastructure is provisioned</footer>
    </main>
    {showCreate && <Modal title="Create virtual machine" close={()=>setShowCreate(false)}><form onSubmit={createVm} className="stack-form"><label>VM name<input required maxLength="40" value={vmForm.name} onChange={e=>setVmForm({...vmForm,name:e.target.value})} placeholder="e.g. python-lab-01"/></label>{user.role==="admin"&&<label>Tenant<select required value={vmForm.tenantId} onChange={e=>setVmForm({...vmForm,tenantId:e.target.value})}><option value="">Select tenant</option>{tenants.map(t=><option key={t._id} value={t._id}>{t.name} · {t.email}</option>)}</select></label>}<div className="form-row"><label>vCPU<input type="number" min="1" max="24" required value={vmForm.vcpu} onChange={e=>setVmForm({...vmForm,vcpu:e.target.value})}/></label><label>RAM (GB)<input type="number" min="1" max="32" required value={vmForm.ramGb} onChange={e=>setVmForm({...vmForm,ramGb:e.target.value})}/></label></div><label>Operating system image<select value={vmForm.image} onChange={e=>setVmForm({...vmForm,image:e.target.value})}>{images.map(i=><option key={i}>{i}</option>)}</select></label><div className="cost-preview">Estimated hourly rate <b>{money(Number(vmForm.vcpu)*3 + Number(vmForm.ramGb)*.5)} / hour</b></div><button className="primary full">Create VM</button></form></Modal>}
    {migrateVm && <Modal title={`Migrate ${migrateVm.name}`} close={()=>setMigrateVm(null)}><p className="muted">Select a different host with enough free CPU and RAM.</p><form className="stack-form" onSubmit={e=>{e.preventDefault();vmAction(migrateVm,"migrate",{targetHostId});}}><label>Target host<select required value={targetHostId} onChange={e=>setTargetHostId(e.target.value)}><option value="">Choose host</option>{hosts.filter(h=>h._id!==migrateVm.hostId?._id && !h.poweredOff).map(h=><option key={h._id} value={h._id}>{h.name} · {h.freeCpu} vCPU / {h.freeRam} GB free</option>)}</select></label><button className="primary full">Confirm migration</button></form></Modal>}
  </div>;
}

function Metric({icon:Icon,label,value,sub}){return <div className="metric-card"><div className="metric-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{sub}</small></div>}
function HostCard({host,admin,onPower}){const cpu=Math.min(100,host.usedCpu/host.virtualCpuCapacity*100),ram=Math.min(100,host.usedRam/host.ramCapacity*100);return <div className={`host-card ${host.poweredOff?"powered-off":""}`}><div className="host-title"><div className="host-icon"><Server size={18}/></div><div><b>{host.name}</b><small>{host.poweredOff?"Powered off":"Online · 16 physical cores"}</small></div><span className={`status ${host.poweredOff?"stopped":"running"}`}>{host.poweredOff?"OFFLINE":"ONLINE"}</span></div><div className="resource"><div><span>vCPU capacity</span><b>{host.usedCpu} / {host.virtualCpuCapacity}</b></div><div className="progress"><i style={{width:`${cpu}%`}}/></div></div><div className="resource"><div><span>Memory</span><b>{host.usedRam} / {host.ramCapacity} GB</b></div><div className="progress ram"><i style={{width:`${ram}%`}}/></div></div><div className="host-foot"><span>{host.freeCpu} vCPU free</span><span>{host.freeRam} GB RAM free</span></div>{admin&&<button className="host-power" onClick={()=>onPower(host)}><Power size={14}/>{host.poweredOff?"Power on":"Power off"}</button>}</div>}
function VMTable({vms,admin,onAction,onMigrate}){if(!vms.length)return <div className="empty"><Boxes size={28}/><b>No virtual machines yet</b><span>Create a VM to get started.</span></div>;return <div className="panel table-panel"><div className="table-wrap"><table><thead><tr><th>Instance</th>{admin&&<th>Tenant</th>}<th>Host</th><th>Resources</th><th>OS image</th><th>Status</th><th>Actions</th></tr></thead><tbody>{vms.map(vm=><tr key={vm._id}><td><b>{vm.name}</b><small className="cell-sub">{vm._id.slice(-7)}</small></td>{admin&&<td>{vm.tenantId?.name}</td>}<td>{vm.hostId?.name||"Unassigned"}</td><td>{vm.vcpu} vCPU · {vm.ramGb} GB</td><td>{vm.image}</td><td><span className={`status ${vm.status.toLowerCase()}`}>{vm.status}</span></td><td><div className="actions">{vm.status==="Running"?<button title="Stop" onClick={()=>onAction(vm,"stop")}><Square size={14}/></button>:vm.status==="Stopped"?<button title="Start" onClick={()=>onAction(vm,"start")}><Play size={14}/></button>:null}{admin&&vm.status==="Running"&&<button title="Migrate" onClick={()=>onMigrate(vm)}><ArrowRightLeft size={14}/></button>}{vm.status!=="Terminated"&&<button title="Terminate" className="danger-icon" onClick={()=>onAction(vm,"terminate")}><Trash2 size={14}/></button>}</div></td></tr>)}</tbody></table></div></div>}
function Modal({title,close,children}){return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&close()}><div className="modal"><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={close}><X size={18}/></button></div>{children}</div></div>}
function TenantBill({tenant,request}){const [bill,setBill]=useState(null);useEffect(()=>{request(`/api/tenants/${tenant._id}/bill`).then(setBill).catch(()=>{});},[tenant._id]);return <tr><td>{tenant.name}<small className="cell-sub">{tenant.email}</small></td><td>{bill?.cpuHours?.toFixed(3)??"…"}</td><td>{bill?.ramHours?.toFixed(3)??"…"}</td><td><b>{bill?money(bill.total):"…"}</b></td></tr>}
