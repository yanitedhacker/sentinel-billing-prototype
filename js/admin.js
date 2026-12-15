'use strict';
/* Bills and returns, Module 4 (Staff), Settings and the audit log. */
U.bSearch = ''; U.bFilter = 'all'; U.bLimit = 40; U.aSearch = ''; U.aUser = '';

const FLAGS = { 'old-price': 'Made offline with an old price', 'negative-stock': 'Sold offline past the stock count', 'after-removal': 'Made after the staff member was removed' };
const billStatusPill = b => b.checkout ? html`<${Pill} c="warn">Payment in progress<//>` : b.status==='ready' ? html`<${Pill} c="good">Billing done<//>` : b.status === 'cancelled' ? html`<${Pill} c="bad">Cancelled<//>` : b.editing ? html`<${Pill} c="info">Being edited<//>` : b.status === 'unpaid' ? html`<${Pill} c="warn">Unpaid<//>` : b.cancelPending ? html`<${Pill} c="warn">Cancellation asked<//>` : !b.synced ? html`<${Pill} c="warn">Not synced<//>` : html`<${Pill} c="good">Paid<//>`;

function BillsView() {
  const q = U.bSearch.trim().toLowerCase();
  let list = S.bills.filter(b => invoiced(b) || b.status==='ready' || b.status === 'cancelled' || (b.no && b.editing)).sort((a, b) => (b.completedAt || b.readyAt) - (a.completedAt || a.readyAt));
  const unpaidAll = list.filter(b => b.status === 'unpaid');
  if (q) list = list.filter(b => (b.no || '').toLowerCase().includes(q) || b.customer.name.toLowerCase().includes(q) || b.customer.phone.includes(q));
  if (U.bFilter === 'unpaid') list = list.filter(b => b.status === 'unpaid' || b.editing);
  if (U.bFilter === 'cancelled') list = list.filter(b => b.status === 'cancelled');
  if (U.bFilter === 'flagged') list = list.filter(b => b.flags.length || b.offline);
  if (U.bFilter === 'returns') list = list.filter(b => S.returns.some(r => r.billId === b.id));
  const pm = b => b.payments.length ? b.payments.map(p => (S.paymentModes.find(m => m.id === p.mode) || { name: p.mode }).name).join(' + ') : 'Not paid';
  return html`<div class="stack">
    <div class="toolbar">
      <input id="bill-find" class="inp grow" placeholder="Find a bill by number, customer name or phone. A scan of the bill number works here." value=${U.bSearch} onInput=${e => { U.bSearch = e.target.value; rerender(); }} />
      <div class="seg">${[['all', 'All'], ['unpaid', 'Unpaid ' + unpaidAll.length], ['returns', 'With returns'], ['cancelled', 'Cancelled'], ['flagged', 'Offline or flagged']].map(([k, t]) => html`<button key=${k} class=${U.bFilter === k ? 'on' : ''} onClick=${() => { U.bFilter = k; rerender(); }}>${t}</button>`)}</div>
    </div>
    ${U.bFilter === 'unpaid' && html`<div class="banner info"><div><b>${unpaidAll.length} unpaid invoice(s), ${rs(sum(unpaidAll, b => billTotals(b).total))} to collect.</b> Only the owner can edit unpaid invoices and receive payment.</div></div>`}
    <section class="card flush"><div class="tablewrap"><table class="data click">
      <thead><tr><th>Bill number</th><th>Date</th><th>Customer</th><th>Staff</th><th class="r">Lines</th><th class="r">Total</th><th>Paid by</th><th>Status</th></tr></thead>
      <tbody>${list.length === 0 && html`<tr><td colspan="8"><${Empty}>No bill matches.<//></td></tr>`}
        ${list.slice(0, U.bLimit).map(b => html`<tr key=${b.id} tabindex="0" onClick=${() => openModal('bill', { billId: b.id })} onKeyDown=${e => { if (e.key === 'Enter') openModal('bill', { billId: b.id }); }}>
          <td class="mono"><b>${b.no || 'Awaiting payment'}</b></td><td class="muted">${fmtDT(b.completedAt || b.readyAt)}</td><td>${b.customer.name}<div class="muted small num">${b.customer.phone}</div></td><td>${user(b.by).name}</td>
          <td class="r num">${b.lines.length}</td><td class="r num"><b>${rs(billTotals(b).total)}</b></td><td>${pm(b)}</td>
          <td>${billStatusPill(b)}${b.flags.map(f => html`<${Pill} key=${f} c="warn">flag<//>`)}${S.returns.some(r => r.billId === b.id && r.status !== 'rejected') && html`<${Pill} c="info">return<//>`}</td></tr>`)}
      </tbody></table></div>
      ${list.length > U.bLimit && html`<div class="more"><button class="btn" onClick=${() => { U.bLimit += 40; rerender(); }}>Show 40 more of ${list.length}</button></div>`}
    </section>
  </div>`;
}

const RET_STATUS = { pending: ['warn', 'Waits for the owner'], approved: ['info', 'Approved. Refund to record'], refunded: ['good', 'Refunded'], rejected: ['bad', 'Rejected'] };
function BillModal({ billId, fresh }) {
  const b = billById(billId), rets = S.returns.filter(r => r.billId === b.id), done = b.status === 'completed', unpaid = b.status === 'unpaid', total = billTotals(b).total;
  const [mode, setMode] = useState('Cash');
  return html`<${Modal} title=${b.no ? 'Bill ' + b.no : 'Bill'} sub=${b.customer.name + ' · ' + fmtDT(b.completedAt || b.createdAt)} wide=${true}>
    ${fresh && html`<div class="banner good"><div>${unpaid ? html`<b>Invoice saved as unpaid.</b> ${b.no} is in Bills under Unpaid. You can edit it or take the payment later.` : html`<b>Bill completed.</b> ${b.no} is saved${b.offline ? ' on this device. It goes to the server when the connection returns' : ''}.`} Shop stock reflects this invoice.</div><button class="btn primary" onClick=${() => { U.modal = null; go('billing'); }}>Start the next bill</button></div>`}
    <div class="bm-grid">
      <${Invoice} bill=${b} />
      <div class="stack">
        ${isOwner() && (unpaid || b.status==='ready') && html`<button class="btn primary" onClick=${()=>openCheckout(b)}>${b.checkout?'Resume payment':'Take payment '+rs(total)}</button>`}
        ${isOwner() && unpaid && !b.checkout && html`<button class="btn" onClick=${()=>{act(()=>{editUnpaid(b);U.modal=null;});go('billing');}}>Edit this bill</button>`}
        ${isOwner() && b.status==='ready' && !b.checkout && html`<button class="btn" onClick=${()=>fileUnpaid(b)}>Save unpaid</button>`}
        ${!isOwner() && b.status==='ready' && b.assignee===S.currentUserId && !b.checkout && html`<button class="btn" onClick=${()=>act(()=>{reopenBilling(b);U.modal=null;go('billing');})}>Edit bill</button>`}
        ${b.editing && html`<div class="banner info"><div>${user(b.assignee).name} is editing this invoice in Billing.</div></div>`}
        ${isOwner() && !!b.no && !b.editing && html`<${PrintBtn} sel="#bill-paper" filename=${'bill-' + (b.no || 'draft').replace(/\//g, '-') + '.html'} primary=${!unpaid} />`}
        <p class="hint">Bill format: ${S.shop.billFormat}. The owner changes it in Settings.</p>
        ${done && html`<button class="btn" disabled=${!can('raiseReturn') || !S.online || b.cancelPending} title=${!can('raiseReturn') ? 'The owner has not given you this right' : ''} onClick=${() => openModal('return', { billId: b.id })}>Raise a return</button>`}
        ${done && html`<button class="btn" disabled=${!can('raiseReturn') || !S.online || b.cancelPending || rets.some(r => r.status === 'pending')} onClick=${() => ask({ title: 'Cancel ' + b.no + ' and make a new bill?', body: 'A paid bill is never changed in place. The owner approves the cancellation. The stock returns, and the new bill takes a new number.', reason: 'Reason for the cancellation', ok: 'Ask the owner', onOk: r => { requestCancel(b.id, r); toast('Cancellation sent to the owner.', 'good'); } })}>Edit a paid bill: cancel and make a new bill</button>`}
        ${done && !S.online && html`<p class="hint">Returns and cancellations wait for the connection, because the owner must approve.</p>`}
        ${b.cancelPending && html`<${Pill} c="warn">Cancellation waits for the owner<//>`}
        ${b.offline && html`<${Pill} c=${b.synced ? 'info' : 'warn'}>${b.synced ? 'Made offline, synced' : 'Made offline, not synced yet'}<//>`}
        ${b.flags.map(f => html`<div class="banner warn" key=${f}><div>${FLAGS[f] || f}</div></div>`)}
        ${rets.length > 0 && html`<div><h3>Returns against this bill</h3>${rets.map(r => { const v = returnValue(r), st = RET_STATUS[r.status]; return html`<div class="inset" key=${r.id}>
          <div class="row between"><b class="mono">${r.no || 'Return request'}</b><${Pill} c=${st[0]}>${st[1]}<//></div>
          <div class="muted small">${fmtDT(r.at)} · ${user(r.by).name}</div>
          ${r.items.map(i => { const l = b.lines.find(x => x.id === i.lineId); return html`<div key=${i.lineId} class="small">${fmtQty(i.qty)} ${l.mode === 'case' ? l.cont : l.unit} ${l.name} · ${i.cond}</div>`; })}
          <div class="row between"><span>Refund <b class="num">${rs(v.amount)}</b></span>${r.no && html`<button class="link" onClick=${() => openModal('credit', { rid: r.id })}>Open the credit note</button>`}</div>
          ${r.status === 'approved' && isOwner() && html`<div class="row"><select class="inp" aria-label="Refund payment mode" value=${mode} onChange=${e => setMode(e.target.value)}>${S.paymentModes.filter(m => m.active).map(m => html`<option key=${m.id}>${m.name}</option>`)}</select>
            <button class="btn primary small" onClick=${() => act(() => { recordRefund(r, mode); toast('Refund recorded.', 'good'); })}>Record the refund</button></div>`}
          ${r.status === 'refunded' && html`<div class="muted small">Refunded by ${r.refundMode} on ${fmtDT(r.refundedAt)}</div>`}
        </div>`; })}</div>`}
      </div>
    </div>
  <//>`;
}

function ReturnModal({ billId }) {
  const b = billById(billId); const [it, setIt] = useState({});
  const rows = b.lines.map(l => ({ l, max: round2(l.qty - returnedQty(b.id, l.id)), v: it[l.id] || { qty: '', cond: 'good' } }));
  const items = rows.map(r => ({ lineId: r.l.id, qty: parseFloat(r.v.qty) || 0, cond: r.v.cond })).filter(i => i.qty > 0);
  const value = sum(items, i => refundAmount(b.lines.find(l => l.id === i.lineId),i));
  const up = (id, k, v) => setIt(Object.assign({}, it, { [id]: Object.assign({ qty: '', cond: 'good' }, it[id], { [k]: v }) }));
  return html`<${Modal} title=${'Return against ' + b.no} sub="Select the lines and the quantity. Mark each item as good or damaged. The owner approves the return." wide=${true}
    footer=${html`<span class="grow">Refund at the price the customer paid: <b class="num">${rs(value)}</b></span><button class="btn" onClick=${() => openModal('bill', { billId })}>Go back</button><button class="btn primary" disabled=${!items.length} onClick=${() => act(() => { raiseReturn(b.id, items); U.modal = { type: 'bill', billId }; toast('Return sent to the owner.', 'good'); })}>Send the return to the owner</button>`}>
    <div class="tablewrap"><table class="data compact"><thead><tr><th>Product</th><th class="r">Sold</th><th class="r">Can return</th><th class="r">Price paid</th><th>Return quantity</th><th>Condition</th></tr></thead>
      <tbody>${rows.map(({ l, max, v }) => html`<tr key=${l.id}><td><b>${l.name}</b></td><td class="r num">${fmtQty(l.qty)} ${l.mode === 'case' ? l.cont : l.unit}</td><td class="r num">${fmtQty(max)}</td><td class="r num">${rs(lineAmount(l)/l.qty)}</td>
        <td><input class="inp num short" inputmode="decimal" aria-label=${'Return quantity for ' + l.name} disabled=${max <= 0} placeholder="0" value=${v.qty} onInput=${e => up(l.id, 'qty', e.target.value)} /></td>
        <td><select class="inp" aria-label=${'Condition of ' + l.name} disabled=${max <= 0} value=${v.cond} onChange=${e => up(l.id, 'cond', e.target.value)}><option value="good">Good, goes back into stock</option><option value="damaged">Damaged, stays out of stock</option></select></td></tr>`)}</tbody></table></div>
  <//>`;
}

function CreditModal({ rid }) {
  const r = S.returns.find(x => x.id === rid), b = billById(r.billId), v = returnValue(r);
  return html`<${Modal} title=${'Credit note ' + r.no} sub=${'Against bill ' + b.no} wide=${true} footer=${html`<button class="btn" onClick=${() => openModal('bill', { billId: b.id })}>Back to the bill</button>${isOwner() && html`<${PrintBtn} sel="#credit-paper" filename=${'credit-note-' + r.no.replace(/\//g, '-') + '.html'} primary=${true} />`}`}>
    <div class="paper" id="credit-paper">
      <div class="paper-head"><div><h1>${S.shop.name}</h1><div class="muted">${S.shop.address}</div><div class="muted">GSTIN <span class="mono">${S.shop.gstin}</span></div></div>
        <div class="r"><div class="doc-kind">Credit note</div><div class="mono"><b>${r.no}</b></div><div class="muted">${fmtDT(r.decidedAt)}</div><div class="muted">Original bill ${b.no}, ${fmtD(b.completedAt)}</div></div></div>
      <div class="paper-cust"><b>${b.customer.name}</b> · ${b.customer.phone}${b.customer.business && html`<span> · GSTIN <span class="mono">${b.customer.gstin}</span></span>`}</div>
      <table class="paper-table"><thead><tr><th>Item returned</th><th class="r">Quantity</th><th class="r">Price paid</th><th>Condition</th><th class="r">Amount</th></tr></thead>
        <tbody>${r.items.map(i => { const l = b.lines.find(x => x.id === i.lineId), a = refundAmount(l,i); return html`<tr key=${i.lineId}><td>${l.name}${!l.custom && html` <span class="muted">(${l.per} ${l.unit} per ${l.cont})</span>`}</td><td class="r">${fmtQty(i.qty)} ${l.mode === 'case' ? l.cont : l.unit}</td><td class="r">${rs(lineAmount(l)/l.qty)}</td><td>${i.cond === 'good' ? 'Good, back in stock' : 'Damaged'}</td><td class="r">${rs(a)}</td></tr>`; })}</tbody></table>
      <div class="paper-bottom"><div class="paper-notes"><div>Raised by ${user(r.by).name}. Approved by the owner.</div>${r.status === 'refunded' && html`<div>Refunded by ${r.refundMode} on ${fmtDT(r.refundedAt)}.</div>`}</div>
        <div class="sum"><div class="grand"><span>Refund</span><span>${rs(v.amount)}</span></div></div></div>
    </div>
  <//>`;
}

/* ---------- Module 4: Staff ---------- */
function StaffView() {
  const staff = S.users.filter(u => u.role === 'staff');
  const stats = u => { const bs = S.bills.filter(b => b.by === u.id && invoiced(b)); return bs.length; };
  return html`<div class="stack">
    <div class="toolbar"><p class="hint grow">Each staff member has a personal ID. Shared IDs are not permitted, because the audit log identifies each person.</p><button class="btn primary" onClick=${() => openModal('staff', {})}>Create a staff ID</button></div>
    <section class="card flush"><div class="tablewrap"><table class="data">
      <thead><tr><th>Staff member</th><th>Staff ID</th><th>Rights</th><th class="r">Bills</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${staff.map(u => { const live = S.sessions.filter(s => s.userId === u.id); return html`<tr key=${u.id} class=${u.active ? '' : 'dim'}>
        <td><b>${u.name}</b><div class="muted small num">${u.phone}</div></td><td class="mono">${u.staffId}</td>
        <td><div class="chips">${RIGHTS.filter(([k]) => u.rights[k]).map(([k, t]) => html`<span key=${k} class="chip static">${t}</span>`)}${!RIGHTS.some(([k]) => u.rights[k]) && html`<span class="muted small">Billing only</span>`}</div></td>
        <td class="r num">${stats(u)}</td>
        <td>${u.active ? (live.length ? html`<${Pill} c="good">Signed in<//>` : html`<${Pill} c="muted">Signed out<//>`) : html`<${Pill} c="bad">Removed ${fmtD(u.removedAt)}<//>`}${u.locked && html`<${Pill} c="warn">Locked<//>`}</td>
        <td>${u.active && html`<div class="row wrap tight">
          <button class="btn small" onClick=${() => openModal('staff', { uid: u.id })}>Change rights</button>
          <button class="btn small" onClick=${() => ask({ title: 'Reset the PIN of ' + u.name + '?', body: 'The old PIN stops immediately. Use a sample PIN. This prototype stores it in the browser.', reason: 'New 4-digit PIN', ok: 'Reset the PIN', onOk: r => { if (!/^\d{4}$/.test(r.trim())) throw new Error('The PIN must be 4 digits. Nothing changed.'); u.pin = r.trim(); u.locked = false; u.fails = 0; log('staff.pin', 'PIN reset for ' + u.name + ' (' + u.staffId + ')'); toast('PIN reset.', 'good'); } })}>Reset PIN</button>
          <button class="btn small" disabled=${!live.length} onClick=${() => act(() => { S.sessions = S.sessions.filter(s => s.userId !== u.id); log('staff.logout', 'Forced logout of ' + u.name); toast(u.name + ' is signed out on all devices.', 'good'); })}>Force logout</button>
          <button class="btn small danger-outline" onClick=${() => ask({ title: 'Remove ' + u.name + '?', body: 'The ID is blocked and all sessions end immediately. Bills, requests and log entries stay in the records. Unfinished bills go to the owner.', ok: 'Remove the staff member', danger: true, onOk: () => removeStaff(u) })}>Remove</button>
        </div>`}</td></tr>`; })}</tbody></table></div></section>
    <div class="grid2 wide-gap">
      <section class="card"><h3>Active sessions</h3><table class="data compact"><tbody>${S.sessions.map(s => html`<tr key=${s.id}><td><b>${user(s.userId).name}</b><div class="muted small">${(S.devices.find(d => d.id === s.device) || {}).name} · signed in ${ago(s.at)}</div></td>
        <td class="r">${s.userId === S.currentUserId ? html`<span class="muted small">This session</span>` : html`<button class="btn small" onClick=${() => act(() => { S.sessions = S.sessions.filter(x => x.id !== s.id); log('staff.logout', 'Session of ' + user(s.userId).name + ' ended by the owner'); })}>End session</button>`}</td></tr>`)}</tbody></table>
        <${Field} label="A session ends after this many minutes without activity"><${NumInput} id="idle-min" cls="inp num short" value=${S.shop.idleMinutes} onCommit=${v => act(() => { const n = parseInt(v, 10); if (!(n >= 1)) throw new Error('Enter a number of minutes.'); S.shop.idleMinutes = n; log('settings.session', 'Session period set to ' + n + ' minutes'); })} /><//>
      </section>
      <section class="card"><h3>Registered devices</h3><p class="hint">Staff sign in only on devices that the owner registered. Each device has its own bill number series.</p>
        <table class="data compact"><tbody>${S.devices.map(d => html`<tr key=${d.id} class=${d.registered ? '' : 'dim'}><td><b>${d.name}</b><div class="muted small">Series ${d.prefix} · last sync ${ago(d.lastSync)}${d.pending ? ' · ' + d.pending + ' bills not synced' : ''}</div></td>
          <td class="r">${d.id === 'O' ? '' : d.registered ? html`<button class="btn small" onClick=${() => ask({ title: 'Remove ' + d.name + '?', body: 'Staff can no longer sign in on this device. Its local data is removed at the next contact.', ok: 'Remove the device', danger: true, onOk: () => { d.registered = false; log('device.remove', d.name + ' removed. Local data wiped.'); } })}>Remove</button>` : html`<button class="btn small" onClick=${() => act(() => { d.registered = true; log('device.register', d.name + ' registered'); })}>Register again</button>`}</td></tr>`)}</tbody></table></section>
    </div>
  </div>`;
}

function StaffModal({ uid: id }) {
  const u = id ? user(id) : null;
  const nextId = 'S-' + (Math.max(...S.users.filter(x => x.role === 'staff').map(x => parseInt(x.staffId.slice(2), 10) || 100)) + 1);
  const [f, setF] = useState(() => u ? { name: u.name, phone: u.phone, staffId: u.staffId, pin: '', rights: Object.assign({}, u.rights) } : { name: '', phone: '', staffId: nextId, pin: '', rights: {} });
  const up = (k, v) => setF(Object.assign({}, f, { [k]: v }));
  const saveIt = () => act(() => {
    if (!f.name.trim()) throw new Error('Enter the name.');
    if (!/^\d{10}$/.test(f.phone)) throw new Error('Enter a 10-digit phone number.');
    if (u) { Object.assign(u, { name: f.name.trim(), phone: f.phone, rights: f.rights }); log('staff.rights', 'Rights of ' + u.name + ' set to: ' + (RIGHTS.filter(([k]) => f.rights[k]).map(([, t]) => t).join(', ') || 'billing only')); }
    else {
      if (!f.staffId.trim() || S.users.some(x => x.staffId.toLowerCase() === f.staffId.trim().toLowerCase())) throw new Error('This staff ID is in use. Each person needs a personal ID.');
      if (!/^\d{4}$/.test(f.pin)) throw new Error('The PIN must be 4 digits.');
      S.users.push({ id: uid('u'), role: 'staff', name: f.name.trim(), phone: f.phone, staffId: f.staffId.trim(), pin: f.pin, rights: f.rights, active: true });
      log('staff.create', 'Staff ID ' + f.staffId.trim() + ' created for ' + f.name.trim());
    }
    U.modal = null; toast(u ? 'Rights saved.' : 'Staff ID created.', 'good');
  });
  return html`<${Modal} title=${u ? 'Change rights: ' + u.name : 'Create a staff ID'} footer=${html`<button class="btn" onClick=${closeModal}>Go back</button><button class="btn primary" onClick=${saveIt}>${u ? 'Save' : 'Create the ID'}</button>`}>
    <div class="grid2">
      <${Field} label="Name"><input id="st-name" class="inp" value=${f.name} onInput=${e => up('name', e.target.value)} /><//>
      <${Field} label="Phone number"><input id="st-phone" class="inp num" inputmode="numeric" maxlength="10" value=${f.phone} onInput=${e => up('phone', e.target.value.replace(/\D/g, ''))} /><//>
      <${Field} label="Staff ID"><input id="st-id" class="inp mono" disabled=${!!u} value=${f.staffId} onInput=${e => up('staffId', e.target.value)} /><//>
      ${!u && html`<${Field} label="PIN (4 digits)"><input id="st-pin" class="inp mono" inputmode="numeric" maxlength="4" value=${f.pin} onInput=${e => up('pin', e.target.value.replace(/\D/g, ''))} /><//>`}
    </div>
    <h3>Rights</h3><p class="hint">Every staff member can make a bill and request a lower price. Only the owner can collect payment and print customer invoices.</p>
    ${RIGHTS.map(([k, t]) => html`<label class="check" key=${k}><input id=${'right-' + k} type="checkbox" checked=${!!f.rights[k]} onChange=${e => up('rights', Object.assign({}, f.rights, { [k]: e.target.checked }))} /> ${t}</label>`)}
  <//>`;
}

/* ---------- Settings ---------- */
function ListEditor({ title, hint, rows, cols, onAdd, addLabel, used, kind }) {
  const [name, setName] = useState('');
  return html`<section class="card"><h3>${title}</h3>${hint && html`<p class="hint">${hint}</p>`}
    <div class="tablewrap"><table class="data compact"><thead><tr><th>Name</th>${cols.map(c => html`<th key=${c.t}>${c.t}</th>`)}<th>Source</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(r => html`<tr key=${r.id} class=${r.active ? '' : 'dim'}>
        <td><input class="inp" aria-label=${'Name of ' + r.name} value=${r.name} onInput=${e => act(() => { r.name = e.target.value; })} onBlur=${() => act(() => { if (!r.name.trim()) r.name = 'Unnamed'; })} /></td>
        ${cols.map(c => html`<td key=${c.t}>${c.cell(r)}</td>`)}
        <td>${r.source ? html`<${Pill} c=${r.source === 'Sudarshan' ? 'info' : 'muted'}>${r.source}<//>` : ''}</td>
        <td><button class="btn small" onClick=${() => act(() => { r.active = !r.active; log('settings.' + kind, r.name + (r.active ? ' switched on' : ' switched off')); })}>${r.active ? 'Switch off' : 'Switch on'}</button></td>
        <td>${used(r) ? html`<span class="muted small">In use. Old bills keep it.</span>` : html`<button class="btn small ghost" onClick=${() => act(() => { const a = S[kind]; a.splice(a.indexOf(r), 1); log('settings.' + kind, r.name + ' deleted'); })}>Delete</button>`}</td></tr>`)}</tbody></table></div>
    <div class="row"><input class="inp grow" aria-label=${addLabel} placeholder=${addLabel} value=${name} onInput=${e => setName(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && name.trim()) { act(() => onAdd(name.trim())); setName(''); } }} /><button class="btn" disabled=${!name.trim()} onClick=${() => { act(() => onAdd(name.trim())); setName(''); }}>Add</button></div>
  </section>`;
}
function importSudarshan() {
  let n = 0;
  for (const u of S.sudarshan.units) if (!S.units.some(x => x.name.toLowerCase() === u.name.toLowerCase())) { S.units.push(Object.assign({ id: uid('un'), source: 'Sudarshan', active: true }, u)); n++; }
  for (const c of S.sudarshan.containers) if (!S.containers.some(x => x.name.toLowerCase() === c.name.toLowerCase())) { S.containers.push(Object.assign({ id: uid('ct'), source: 'Sudarshan', active: true }, c)); n++; }
  S.shop.lastImport = Date.now(); log('settings.import', 'Import from Sudarshan: ' + n + ' new entries added. The owner entries did not change.');
  toast(n ? n + ' new entries came from Sudarshan. Your own entries did not change.' : 'Nothing new in Sudarshan. Your lists are up to date.', 'good');
}
function SettingsView() {
  const sh = S.shop, [rate, setRate] = useState('');
  const shopField = (k, label, cls) => html`<${Field} label=${label} cls=${cls}><input id=${'shop-' + k} class="inp" value=${sh[k]} onFocus=${() => { U._was = sh[k]; }} onInput=${e => act(() => { sh[k] = e.target.value; })} onBlur=${() => { if (U._was !== sh[k]) act(() => log('settings.shop', label + ' set to ' + sh[k])); }} /><//>`;
  return html`<div class="stack narrow">
    <section class="card"><h3>Shop details on the bill</h3><div class="grid2">
      ${shopField('name', 'Shop name')}${shopField('gstin', 'GSTIN')}${shopField('address', 'Address', 'span2')}${shopField('phone', 'Phone')}
      <${Field} label="State"><select id="shop-state" class="inp" value=${sh.state} onChange=${e => act(() => { sh.state = e.target.value; log('settings.shop', 'State set to ' + sh.state); })}>${STATES.map(s => html`<option key=${s}>${s}</option>`)}</select><//>
      ${shopField('footer', 'Footer text', 'span2')}
      <${Field} label="Bill format"><div class="seg">${['A4', 'A5', 'Thermal'].map(k => html`<button key=${k} class=${sh.billFormat === k ? 'on' : ''} onClick=${() => act(() => { sh.billFormat = k; log('settings.bill', 'Bill format set to ' + k); })}>${k === 'Thermal' ? 'Thermal roll' : k}</button>`)}</div><//>
    </div></section>

    <section class="card"><div class="row between wrap"><div><h3>Import from Sudarshan</h3><p class="hint">Sentinel keeps its own copy of the unit list and the container type list. A new import adds what is new in Sudarshan. It does not remove or change your own entries, and nothing goes back to Sudarshan. Last import: ${fmtDT(sh.lastImport)}.</p></div>
      <button class="btn primary" disabled=${!S.online} onClick=${() => act(importSudarshan)}>Import from Sudarshan now</button></div></section>

    <${ListEditor} title="Units" kind="units" rows=${S.units} addLabel="New unit name" used=${r => S.products.some(p => p.unitId === r.id)}
      cols=${[{ t: 'Short', cell: r => html`<input class="inp short" aria-label="Short name" value=${r.short} onInput=${e => act(() => { r.short = e.target.value; })} />` },
        { t: 'Numbers', cell: r => html`<select class="inp" aria-label="Number type" value=${r.decimals ? 'd' : 'w'} onChange=${e => act(() => { r.decimals = e.target.value === 'd'; log('settings.units', r.name + ': ' + (r.decimals ? 'decimals permitted' : 'whole numbers only')); })}><option value="w">Whole numbers only</option><option value="d">Decimals permitted</option></select>` }]}
      onAdd=${n => { S.units.push({ id: uid('un'), name: n, short: n.slice(0, 3).toLowerCase(), decimals: false, source: 'Owner', active: true }); log('settings.units', 'Unit ' + n + ' added'); }} />

    <${ListEditor} title="Container types" kind="containers" rows=${S.containers} addLabel="New container type" hint="The packing details on a bill use the same list. The bill print needs the full words."
      used=${r => S.products.some(p => p.contId === r.id) || S.bills.some(b => b.packing && b.packing[r.id])}
      cols=${[{ t: 'Full words for the print', cell: r => html`<input class=${'inp ' + (r.print ? '' : 'missing')} aria-label="Full words" placeholder="To confirm" value=${r.print} onInput=${e => act(() => { r.print = e.target.value; })} />` }]}
      onAdd=${n => { S.containers.push({ id: uid('ct'), name: n, print: n, source: 'Owner', active: true }); log('settings.containers', 'Container type ' + n + ' added'); }} />

    <${ListEditor} title="Categories" kind="categories" rows=${S.categories} addLabel="New category" cols=${[]} used=${r => S.products.some(p => p.catId === r.id)}
      onAdd=${n => { S.categories.push({ id: uid('c'), name: n, active: true }); log('settings.categories', 'Category ' + n + ' added'); }} />

    <section class="card"><h3>GST rates</h3><div class="chips">${S.gstRates.map(r => html`<span class="chip static" key=${r}>${r}%${!S.products.some(p => p.gst === r) && html`<button class="x" aria-label=${'Delete ' + r + '%'} onClick=${() => act(() => { S.gstRates = S.gstRates.filter(x => x !== r); log('settings.gst', 'GST rate ' + r + '% deleted'); })}>×</button>`}</span>`)}</div>
      <div class="row"><input id="gst-new" class="inp num short" inputmode="decimal" placeholder="Rate %" value=${rate} onInput=${e => setRate(e.target.value)} /><button class="btn" disabled=${rate === ''} onClick=${() => { act(() => { const n = parseFloat(rate); if (!(n >= 0 && n <= 100)) throw new Error('Enter a rate between 0 and 100.'); if (!S.gstRates.includes(n)) { S.gstRates.push(n); S.gstRates.sort((a, b) => a - b); log('settings.gst', 'GST rate ' + n + '% added'); } }); setRate(''); }}>Add rate</button></div></section>

    <section class="card"><h3>Payment modes</h3>${S.paymentModes.map(m => html`<label class="check" key=${m.id}><input id=${'pm-' + m.id} type="checkbox" checked=${m.active} onChange=${e => act(() => { if (!e.target.checked && S.paymentModes.filter(x => x.active).length === 1) throw new Error('Keep at least one payment mode.'); m.active = e.target.checked; log('settings.payment', m.name + (m.active ? ' switched on' : ' switched off')); })} /> ${m.name}</label>`)}</section>

    <section class="card"><h3>Demo data</h3><p class="hint">This prototype keeps its data in this browser only. Reset it to load the starting shop again.</p>
      <button class="btn danger-outline" onClick=${() => ask({ title: 'Reset the demo data?', body: 'Every bill, product and change you made in this prototype is replaced by the starting data.', ok: 'Reset', danger: true, onOk: resetDemo })}>Reset demo data</button></section>
  </div>`;
}

/* ---------- Audit log ---------- */
function AuditView() {
  const q = U.aSearch.trim().toLowerCase();
  let list = S.audit.slice().reverse();
  if (U.aUser) list = list.filter(a => a.by === U.aUser);
  if (q) list = list.filter(a => a.detail.toLowerCase().includes(q) || a.action.includes(q));
  return html`<div class="stack">
    <div class="toolbar"><input id="audit-search" class="inp grow" placeholder="Search the log" value=${U.aSearch} onInput=${e => { U.aSearch = e.target.value; rerender(); }} />
      <select id="audit-user" class="inp" value=${U.aUser} onChange=${e => { U.aUser = e.target.value; rerender(); }}><option value="">All people</option>${S.users.map(u => html`<option key=${u.id} value=${u.id}>${u.name}</option>`)}</select>
      <${ExportBtn} name="audit-log" header=${['Time', 'Person', 'Action', 'Detail']} rows=${list.map(a => [fmtDT(a.at), user(a.by).name, a.action, a.detail])} /></div>
    <div class="banner info"><div><b>Append-only.</b> No user can edit or delete an entry, the owner included. ${S.audit.length} entries.</div></div>
    <section class="card flush"><div class="tablewrap"><table class="data"><thead><tr><th>Time</th><th>Person</th><th>Action</th><th>Detail</th></tr></thead>
      <tbody>${list.slice(0, 150).map(a => html`<tr key=${a.id}><td class="muted nowrap">${fmtDT(a.at)}</td><td class="nowrap">${user(a.by).name}</td><td><span class="mono small">${a.action}</span></td><td>${a.detail}</td></tr>`)}</tbody></table></div>
      ${list.length > 150 && html`<div class="more muted">Showing the newest 150 of ${list.length}. Search or export to see the rest.</div>`}</section>
  </div>`;
}
