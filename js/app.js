'use strict';
/* Shell: sign-in, navigation, connection state, and the place where dialogs mount. */
const ROUTES = [
  { id: 'dashboard', t: 'Dashboard', owner: true }, { id: 'billing', t: 'Billing' }, { id: 'products', t: 'Products' }, { id: 'new-product', t: 'New product' },
  { id: 'bills', t: 'Bills and returns' }, { id: 'warehouse', t: 'Warehouse dispatch', owner: true }, { id: 'staff', t: 'Staff', owner: true }, { id: 'analytics', t: 'Analytics', owner: true }, { id: 'audit', t: 'Audit log', owner: true }, { id: 'shop-settings', t: 'Settings', owner: true }];
const VIEWS = { dashboard: DashboardView, billing: BillingView, products: ProductsView, 'new-product': NewProductView, bills: BillsView, warehouse: WarehouseView, staff: StaffView, analytics: AnalyticsView, audit: AuditView, 'shop-settings': SettingsView };
const MODALS = { review: ReviewModal, allocate: AllocationModal, pay: PayModal, manual: ManualModal, custom: CustomLineModal, camera: CameraModal, product: ProductModal, labels: LabelsModal, 'edit-product': EditProductModal, bill: BillModal, return: ReturnModal, credit: CreditModal, staff: StaffModal, stock: StockAlertsModal };

function startSession(u) {
  S.currentUserId = u.id; const dev = u.role === 'owner' ? 'O' : 'A';
  if (!S.sessions.some(s => s.userId === u.id && s.device === dev)) S.sessions.push({ id: uid('se'), userId: u.id, device: dev, at: Date.now() });
  U.viewBillId = null; U.modal = null; U.userMenu = false;
}
function switchUser(id, route) { const u = user(id); act(() => { startSession(u); log('auth.login', u.name + ' signed in on ' + (u.role === 'owner' ? "the owner's phone" : 'Counter 1')); }); go(route || (u.role === 'owner' ? 'dashboard' : 'billing')); }
function signOut() { act(() => { const m = me(); S.sessions = S.sessions.filter(s => !(s.userId === m.id && s.device === (m.role === 'owner' ? 'O' : 'A'))); log('auth.logout', m.name + ' signed out'); S.currentUserId = null; U.userMenu = false; U.modal = null; }); }

function LoginView() {
  const [sel, setSel] = useState(null); const [a, setA] = useState(''); const [b, setB] = useState('');
  const people = S.users.filter(u => u.active), u = sel ? user(sel) : null;
  const enter = () => act(() => {
    if (u.locked) throw new Error('This ID is locked after repeated failures. The owner must reset the PIN.');
    const ok = u.role === 'owner' ? (a === u.pin && b === u.totp) : a === u.pin;
    if (!ok) { u.fails = (u.fails || 0) + 1; if (u.fails >= 5 && u.role !== 'owner') { u.locked = true; log('auth.lock', u.name + ' locked after 5 failed sign-in attempts', u.id); } throw new Error(u.role === 'owner' ? 'The password or the one-time code is wrong.' : 'Wrong PIN. ' + Math.max(0, 5 - u.fails) + ' attempt(s) left before the ID locks.'); }
    u.fails = 0; startSession(u); log('auth.login', u.name + ' signed in' + (S.online ? '' : ' offline with the PIN')); U.route = u.role === 'owner' ? 'dashboard' : 'billing';
  });
  return html`<div class="login">
    <div class="login-card">
      <div class="brand big"><span class="mark">S</span><div><b>Sentinel</b><span>${S.shop.name} · wholesale billing</span></div></div>
      ${!u ? html`<h2>Who is signing in?</h2><div class="people">${people.map(p => html`<button key=${p.id} class="person" onClick=${() => { setSel(p.id); setA(''); setB(''); }}><span class="avatar">${p.name[0]}</span><span><b>${p.name}</b><span class="muted small">${p.role === 'owner' ? 'Owner' : 'Staff · ' + p.staffId}</span></span>${p.locked && html`<${Pill} c="warn">Locked<//>`}</button>`)}</div>
        <p class="hint">Staff sign in with a staff ID and PIN on a registered device. The owner signs in with a password and a one-time code.${!S.online ? ' There is no connection: a known staff member can unlock billing with the PIN.' : ''}</p>`
      : html`<h2>${u.name}</h2>
        ${u.role === 'owner' ? html`<${Field} label="Password"><input id="login-password" class="inp" type="password" value=${a} onInput=${e => setA(e.target.value)} /><//>
          <${Field} label="One-time code from the authenticator app"><input id="login-code" class="inp mono" inputmode="numeric" maxlength="6" value=${b} onInput=${e => setB(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') enter(); }} /><//>
          <p class="hint">Sample sign-in for this prototype: password <span class="mono">${u.pin}</span>, code <span class="mono">${u.totp}</span>. <button class="link" onClick=${() => { setA(u.pin); setB(u.totp); }}>Fill them in</button></p>`
        : html`<${Field} label=${'PIN for staff ID ' + u.staffId}><input id="login-pin" class="inp mono" type="password" inputmode="numeric" maxlength="4" value=${a} onInput=${e => setA(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') enter(); }} /><//>
          <p class="hint">Sample PIN for this prototype: <span class="mono">${u.pin}</span>. <button class="link" onClick=${() => setA(u.pin)}>Fill it in</button></p>`}
        <div class="row"><button class="btn grow" onClick=${() => setSel(null)}>Someone else</button><button class="btn primary grow" onClick=${enter}>Sign in</button></div>`}
    </div>
  </div>`;
}

function App() {
  const m = me();
  if (!m || !m.active) return html`<${LoginView} /><${Toasts} />`;
  const owner = m.role === 'owner';
  let route = ROUTES.find(r => r.id === U.route) || ROUTES[0];
  if (route.owner && !owner) route = ROUTES[1];
  const View = VIEWS[route.id], M = U.modal && MODALS[U.modal.type];
  const pend = S.requests.filter(r => r.status === 'pending').length;
  const mine = S.bills.filter(b => b.assignee === m.id && (b.status === 'hold' || b.status === 'ready') && billHasContent(b)).length;
  const unsynced = S.bills.filter(b => invoiced(b) && !b.synced).length;
  const alertList = alertProducts(), alertNew = S.alerts.some(a => a.at > (m.alertsSeenAt || 0) && alertList.some(p => p.id === a.pid));
  const releases = owner ? dispatchRows().filter(x=>!x.l.dispatchedAt).length : 0;
  const blocked = route.owner && !S.online;
  return html`<div class="shell">
    <aside class="nav">
      <div class="brand"><span class="mark">S</span><div><b>Sentinel</b><span>${S.shop.name}</span></div></div>
      <nav>${ROUTES.filter(r => owner || !r.owner).map(r => html`<a key=${r.id} href=${'#' + r.id} class=${route.id === r.id ? 'on' : ''} onClick=${e => { e.preventDefault(); go(r.id); }}>${r.t}
        ${r.id === 'dashboard' && pend > 0 && html`<span class="badge">${pend}</span>`}${r.id === 'warehouse' && releases > 0 && html`<span class="badge soft">${releases}</span>`}${r.id === 'billing' && mine > 0 && html`<span class="badge soft">${mine}</span>`}</a>`)}</nav>
      <div class="nav-foot">Prototype with sample data. One shop, version 1 scope.</div>
    </aside>
    <div class="main">
      <header class="top">
        <h1>${route.t}</h1>
        <div class="top-right">
          <button class=${'conn ' + (S.online ? 'on' : 'off')} onClick=${() => act(() => setOnline(!S.online))} title="Demo: click to cut or restore the internet connection">
            <span class="dot"></span><span><b>${S.online ? 'Online' : 'Offline'}</b><span class="conn-sub">${S.online ? 'Last sync ' + ago(S.lastSync) : unsynced + ' bill(s) wait to sync · last sync ' + ago(S.lastSync)}</span></span></button>
          <button class=${'btn ' + (alertNew ? 'warnbtn' : '')} onClick=${() => act(()=>{ const seen = m.alertsSeenAt || 0; m.alertsSeenAt = Date.now(); openModal('stock', { seen }); })}>Stock alerts ${alertList.length}${alertNew ? ' · new' : ''}</button>
          ${owner && html`<button class=${'btn ' + (pend ? 'primary' : '')} onClick=${() => go('dashboard')}>${pend ? pend + ' to approve' : 'Nothing to approve'}</button>`}
          <div class="usermenu">
            <button class="userbtn" aria-expanded=${U.userMenu} onClick=${() => { U.userMenu = !U.userMenu; rerender(); }}><span class="avatar">${m.name[0]}</span><span><b>${m.name}</b><span class="muted small">${owner ? 'Owner' : 'Staff · ' + m.staffId}</span></span></button>
            ${U.userMenu && html`<div class="menu"><div class="menu-h">Demo: switch person</div>
              ${S.users.filter(u => u.active && u.id !== m.id).map(u => html`<button key=${u.id} onClick=${() => switchUser(u.id)}><b>${u.name}</b><span class="muted small">${u.role === 'owner' ? 'Owner' : 'Staff · ' + (RIGHTS.filter(([k]) => u.rights[k]).length ? RIGHTS.filter(([k]) => u.rights[k]).length + ' extra right(s)' : 'billing only')}</span></button>`)}
              <button class="menu-out" onClick=${signOut}>Sign out</button></div>`}
          </div>
        </div>
      </header>
      <main class="content">${blocked ? html`<${Empty}><b>The Owner Dashboard needs a connection.</b><br />Billing at the original price continues on the counter devices. Press the connection button at the top to connect again.<//>` : html`<${View} key=${route.id + m.id} />`}</main>
    </div>
    ${M && html`<${M} key=${U.modal.type + (U.modal.billId || U.modal.pid || U.modal.rid || U.modal.uid || '')} ...${U.modal} />`}
    <${ConfirmHost} /><${Toasts} />
  </div>`;
}

/* ---------- start ---------- */
load();
(function () {
  const h = (location.hash || '').slice(1);
  U.route = ROUTES.some(r => r.id === h) ? h : (isOwner() ? 'dashboard' : 'billing');
  window.addEventListener('hashchange', () => { const x = location.hash.slice(1); if (ROUTES.some(r => r.id === x) && x !== U.route) { U.route = x; rerender(); } });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') { if (U.confirm) { U.confirm = null; rerender(); } else if (U.modal) closeModal(); else if (U.userMenu) { U.userMenu = false; rerender(); } } });
  document.addEventListener('click', e => { if (U.userMenu && !e.target.closest('.usermenu')) { U.userMenu = false; rerender(); } });
  window.addEventListener('storage',e=>{ if (e.key===LS_KEY) syncShop(); });
  setInterval(rerender, 60000);
  document.getElementById('app').textContent = '';
  rerender();
})();
