'use strict';
/* Module 5: Owner Dashboard. Approval queue, today's numbers, alerts and analytics. */
U.an = { tab: 'sales', preset: '30', from: '', to: '', group: 'day' };

const soldBills = (from, to) => S.bills.filter(b => invoiced(b) && b.completedAt >= from && b.completedAt < to);   // sales count at the invoice, paid or unpaid
const billDiscount = b => (b.ownerOff || 0) + sum(b.lines, l => Math.round(l.qty * (l.orig - l.price)));

function ReviewModal({requestId}) {
  const r=S.requests.find(x=>x.id===requestId), l=billById(r.billId).lines.find(x=>x.id===r.lineId), wh=r.type==='warehouse';
  const [v,setV]=useState(String(wh?r.warehouse:r.req/100));
  const apply=()=>act(()=>{
    if (wh) decideWarehouse(r,true,Number(v)); else decidePrice(r,true,toPaise(v));
    U.modal=null; toast('Revised request approved.','good');
  });
  return html`<${Modal} title=${wh?'Edit warehouse allocation':'Edit price'} sub=${r.name+' · '+r.qty+' '+saleUnit(l)}
    footer=${html`<button class="btn" onClick=${closeModal}>Go back</button><button class="btn primary" onClick=${apply}>${wh?'Approve allocation':'Approve revised price'}</button>`}>
    <${Field} label=${wh?'From warehouse ('+saleUnit(l)+')':'Selling price per '+saleUnit(l)+' (₹)'}>
      <input class="inp num" inputmode="decimal" id="review-value" value=${v} onInput=${e=>setV(e.target.value)} /><//>
    ${wh ? html`<p>From shop · ${fmtQty(l.qty-Number(v))} ${saleUnit(l)}</p>` : html`
      <p>Original ${rs(l.orig)} · Mid ${rs(l.mid)} · Base ${rs(l.base)}</p>
      ${Number.isFinite(toPaise(v)) && html`<div class="inset">
        <div>Discount per ${saleUnit(l)} · ${rs(l.orig-toPaise(v))}</div>
        ${l.mode==='case' && html`<div>Equivalent · ${unitPrice(toPaise(v),l)}</div>`}
        <div>Total discount · ${rs(Math.round((l.orig-toPaise(v))*l.qty))}</div>
        <b>Revised amount · ${rs(Math.round(toPaise(v)*l.qty))}</b></div>`}`}
  <//>`;
}
const unitPrice = (price,l) => '₹'+(price/100/l.per).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:4})+' / '+l.unit;
function RequestCard({r}) {
  const b=billById(r.billId), l=b.lines.find(x=>x.id===r.lineId), wh=r.type==='warehouse', cs=l.mode==='case', u=saleUnit(l);
  const cell=(label,value,note)=>html`<div><span class="lab">${label}</span><b>${value}</b>${note && html`<small>${note}</small>`}</div>`;
  const rate=(label,price)=>cell(label,rs(price)+' / '+u,cs && unitPrice(price,l));
  return html`<div class="request">
    <div class="row between wrap"><b>${l.name}</b><span class="hint">${wh ? 'Confirm stock with the warehouse' : 'Mid '+rs(l.mid)+' · Base '+rs(l.base)}</span></div>
    <div class="review-grid">
      ${cell('Quantity',fmtQty(l.qty)+' '+u,cs && (l.per+' '+l.unit+' each · '+fmtQty(lineUnits(l))+' '+l.unit+' total'))}
      ${wh ? html`${cell('From shop',fmtQty(l.qty-l.warehouse)+' '+u)}${cell('Warehouse stock',fmtQty(l.warehouse)+' '+u,cs && fmtQty(warehouseUnits(l))+' '+l.unit)}${cell('Shop available',stockLabel(prod(l.pid),Math.max(0,freeFor(prod(l.pid),b,l.id))))}` :
        html`${rate('Original',l.orig)}${rate('Requested',r.req)}${rate('Difference',l.orig-r.req)}`}
    </div>
    <div class="row between wrap">
      <span class="hint">${wh?'Release only after payment':'Total discount '+rs(Math.round((l.orig-r.req)*l.qty))}</span>
      <div class="row tight wrap">
        <button class="btn good small" onClick=${()=>act(()=>decide(r,true))}>Approve</button>
        <button class="btn small" onClick=${()=>openModal('review',{requestId:r.id})}>${wh?'Edit quantity':'Edit price'}</button>
        <button class="btn small danger-outline" title=${wh?'Return to staff for a new allocation':'Restore original price'} onClick=${()=>act(()=>decide(r,false))}>Reject</button>
      </div>
    </div>
  </div>`;
}
function LiveBilling() {
  const bills=S.bills.filter(b=>['open','hold','ready'].includes(b.status) && billHasContent(b)).sort((a,b)=>Number(b.status==='ready')-Number(a.status==='ready') || b.createdAt-a.createdAt);
  const ready=bills.filter(b=>b.status==='ready').length, held=bills.filter(b=>b.status==='hold').length;
  return html`<section class="card live">
    <div class="row wrap between"><h2>Live billing</h2><span><${Pill} c="info">${bills.length-ready-held} in progress<//>${held>0 && html`<${Pill}>${held} on hold<//>`}<${Pill} c="good">${ready} billing done<//></span></div>
    ${!bills.length && html`<p class="hint">New bills appear here as soon as staff add an item or customer.</p>`}
    ${bills.map(b=>{
      const done=b.status==='ready', pend=pendingFor(b).length, u=user(b.assignee);
      return html`<div key=${b.id} class="live-row">
        <div><b>${b.customer.name || 'New customer'}</b><div class="hint">${b.customer.phone} · ${b.lines.length} items · ${rs(billTotals(b).total)}</div></div>
        <div>${u.name} · ${u.staffId}<div class="hint">${fmtT(b.createdAt)} · ${ago(b.createdAt)}</div></div>
        <div><${Pill} c=${b.checkout?'warn':done?'good':'info'}>${b.checkout?'Payment in progress':done?'Billing done':b.status==='hold'?'On hold':'In progress'}<//>
          ${pend>0 && html`<div class="small warn-text">${pend} awaiting approval</div>`}
          ${b.lines.some(l=>l.warehouse) && html`<div class="small muted">Warehouse stock</div>`}</div>
        <div class="row wrap tight end"><button class="btn small" onClick=${()=>openModal('bill',{billId:b.id})}>View bill</button>
          ${done && html`<button class="btn primary small" onClick=${()=>openCheckout(b)}>${b.checkout?'Resume payment':'Take payment'}</button>
            ${!b.checkout && html`<button class="btn small" onClick=${()=>fileUnpaid(b)}>Save unpaid</button>`}`}
        </div>
      </div>`;
    })}
  </section>`;
}

function ApprovalQueue() {
  const pend = S.requests.filter(r => r.status === 'pending').sort((a, b) => a.at - b.at);
  const priceBills = [...new Set(pend.filter(r => r.type === 'price').map(r => r.billId))];
  const other = pend.filter(r => r.type === 'return' || r.type === 'cancel');
  if (!pend.length) return html`<section class="card queue"><div class="row between"><h2>Approval queue</h2><${Pill} c="good">Nothing waits<//></div><p class="hint">Discounts, warehouse allocations, returns and cancellations appear here.</p></section>`;
  return html`<section class="card queue">
    <div class="row between"><h2>Approval queue</h2><${Pill} c="warn">${pend.length} waiting<//></div>
    ${priceBills.map(bid => { const b = billById(bid), rs_ = pend.filter(r => r.billId === bid && r.type === 'price'), diff = sum(rs_, r => Math.round(r.qty * (r.orig - r.req)));
      return html`<div class="q-item" key=${bid}>
        <div class="row between wrap"><div><span class="q-kind price">Price request</span> <b>${b.customer.name || 'New customer'}</b><span class="muted"> · asked by ${user(rs_[0].by).name} · ${ago(rs_[0].at)} · bill total ${b ? rs(billTotals(b).total) : ''}</span></div>
          ${rs_.length > 1 && html`<button class="btn primary small" onClick=${() => act(() => { rs_.forEach(r => decidePrice(r, true)); toast('All prices approved. Staff can complete billing.', 'good'); })}>Approve all ${rs_.length}${diff > 0 ? ' (' + rs(diff) + ' less)' : ''}</button>`}</div>
        ${rs_.map(r=>html`<${RequestCard} key=${r.id} r=${r} />`)}
      </div>`; })}
    ${pend.filter(r=>r.type==='warehouse').map(r=>html`<div class="q-item" key=${r.id}>
      <div><span class="q-kind">Warehouse request</span> <b>${billById(r.billId).customer.name || 'New customer'}</b> · ${user(r.by).name} · ${ago(r.at)}</div>
      <${RequestCard} r=${r} /></div>`)}
    ${other.map(r => { const b = billById(r.billId), ret = r.type === 'return' ? S.returns.find(x => x.id === r.refId) : null;
      return html`<div class="q-item" key=${r.id}>
        <div class="row between wrap"><div><span class=${'q-kind ' + r.type}>${r.type === 'return' ? 'Return' : 'Bill cancellation'}</span> <button class="link mono" onClick=${() => openModal('bill', { billId: b.id })}>${b.no}</button><span class="muted"> · ${b.customer.name} · asked by ${user(r.by).name} · ${ago(r.at)}</span></div>
          <div class="row tight"><button class="btn small good" onClick=${() => act(() => { decide(r, true); toast(r.type === 'return' ? 'Return approved. Credit note made. Good items are back in stock.' : 'Bill cancelled. Stock returned. A new bill is on hold for the staff member.', 'good'); })}>Approve</button><button class="btn small danger-outline" onClick=${() => act(() => decide(r, false))}>Reject</button></div></div>
        ${ret ? html`<div class="small">${ret.items.map(i => { const l = b.lines.find(x => x.id === i.lineId); return fmtQty(i.qty) + ' ' + (l.mode === 'case' ? l.cont : l.unit) + ' ' + l.name + ' (' + i.cond + ')'; }).join(', ')} · refund <b class="num">${rs(returnValue(ret).amount)}</b></div>`
          : html`<div class="small">Reason: ${r.reason} · bill total <b class="num">${rs(billTotals(b).total)}</b></div>`}
      </div>`; })}
  </section>`;
}

function DashboardView() {
  const now = Date.now(), t0 = startOfDay(now), today = soldBills(t0, t0 + DAY), yest = soldBills(t0 - DAY, t0);
  const sales = sum(today, b => billTotals(b).total), ysales = sum(yest, b => billTotals(b).total);
  const live = S.products.filter(p => !p.deleted), low = live.filter(p => pStatus(p).k === 'low'), oos = live.filter(p => pStatus(p).k === 'oos'), neg = live.filter(p => p.stock < 0);
  const hold = S.bills.filter(b => b.status === 'hold' && billHasContent(b)), wait = S.bills.filter(b => b.status === 'open' && billHasContent(b));
  const unpaid = S.bills.filter(b => b.status === 'unpaid');
  const stale = S.devices.filter(d => d.registered && (d.pending > 0 || now - d.lastSync > 3600000)), flagged = S.bills.filter(b => b.flags.length), noPrint = S.containers.filter(c => c.active && !c.print);
  const days = Array.from({ length: 14 }, (_, i) => { const a = t0 - (13 - i) * DAY, bs = soldBills(a, a + DAY); return { label: new Date(a).getDate() + '/' + (new Date(a).getMonth() + 1), tip: fmtD(a), value: sum(bs, b => billTotals(b).total), extra: bs.length + ' bills' }; });
  const alert = (c, n, text, btn, fn) => n > 0 && html`<div class=${'alert ' + c}><span class="alert-n num">${n}</span><span class="grow">${text}</span>${btn && html`<button class="btn small" onClick=${fn}>${btn}</button>`}</div>`;
  return html`<div class="stack">
    <${LiveBilling} />
    ${S.guide && html`<div class="banner"><span>Demo · Open a second tab in this browser and switch to a staff member. Complete billing there, then collect payment here.</span><button class="btn small" onClick=${()=>act(()=>{S.guide=false;})}>Hide</button></div>`}
    <${ApprovalQueue} />
    <div class="kpis">
      <div class="kpi"><span class="lab">Today's sales</span><b class="num">${rs0(sales)}</b><span class="muted small">Yesterday ${rs0(ysales)}</span></div>
      <div class="kpi"><span class="lab">Bills today</span><b class="num">${today.length}</b><span class="muted small">Yesterday ${yest.length}</span></div>
      <div class="kpi"><span class="lab">Average bill value</span><b class="num">${rs0(today.length ? sales / today.length : 0)}</b><span class="muted small">Yesterday ${rs0(yest.length ? ysales / yest.length : 0)}</span></div>
      <div class="kpi"><span class="lab">Given below original price today</span><b class="num">${rs0(sum(today, billDiscount))}</b><span class="muted small">All of it approved</span></div>
    </div>
    <div class="grid2 wide-gap">
      <section class="card"><h3>Alerts</h3><div class="alerts">
        ${alert('bad', neg.length, 'Stock count below zero: ' + neg.map(p => p.name).join(', ') + '. Two offline devices sold the same last items.', 'Open products', () => { U.pFilter = 'oos'; go('products'); })}
        ${alert('bad', oos.length, 'products out of stock', 'See the list', () => { U.pFilter = 'oos'; go('products'); })}
        ${alert('warn', low.length, 'products at their stock alert level', 'See the list', () => { U.pFilter = 'low'; go('products'); })}
        ${alert('warn', unpaid.length, 'unpaid invoices, ' + rs0(sum(unpaid, b => billTotals(b).total)) + ' to collect', 'Open bills', () => { U.bFilter = 'unpaid'; go('bills'); })}
        ${alert('warn', hold.length + wait.length, 'bills not finished: ' + hold.length + ' on hold, ' + wait.length + ' in progress')}
        ${alert('warn', stale.length, 'devices not synced: ' + stale.map(d => d.name + ' (' + ago(d.lastSync) + (d.pending ? ', ' + d.pending + ' bills' : '') + ')').join(', '), 'Devices', () => go('staff'))}
        ${alert('warn', flagged.length, 'offline bills flagged for a check', 'Open bills', () => { U.bFilter = 'flagged'; go('bills'); })}
        ${alert('info', noPrint.length, 'container types have no full words for the bill print: ' + noPrint.map(c => c.name).join(', '), 'Settings', () => go('shop-settings'))}
      </div></section>
      <section class="card"><div class="row between"><h3>Sales, last 14 days</h3><button class="link" onClick=${() => go('analytics')}>Open analytics</button></div><${BarChart} data=${days} fmt=${rs0} height=${190} /></section>
    </div>
  </div>`;
}

/* ---------- Analytics ---------- */
function RTable({ head, rows, right }) {
  right = right || [];
  return html`<div class="tablewrap"><table class="data compact"><thead><tr>${head.map((h, i) => html`<th key=${h} class=${right.includes(i) ? 'r' : ''}>${h}</th>`)}</tr></thead>
    <tbody>${rows.length ? rows.map((r, j) => html`<tr key=${j}>${r.map((c, i) => html`<td key=${i} class=${right.includes(i) ? 'r num' : ''}>${c}</td>`)}</tr>`) : html`<tr><td colspan=${head.length}><${Empty}>Nothing in this period.<//></td></tr>`}</tbody></table></div>`;
}
const Report = ({ title, name, head, rows, right, children, note }) => html`<section class="card"><div class="row between wrap"><h3>${title}</h3><${ExportBtn} name=${name} header=${head} rows=${rows} /></div>${note && html`<p class="hint">${note}</p>`}${children}<${RTable} head=${head} rows=${rows} right=${right} /></section>`;

function AnalyticsView() {
  const a = U.an, now = Date.now(), t0 = startOfDay(now), setA = o => { Object.assign(a, o); rerender(); };
  let from, to = t0 + DAY;
  if (a.preset === 'today') from = t0; else if (a.preset === '7') from = t0 - 6 * DAY; else if (a.preset === '30') from = t0 - 29 * DAY;
  else if (a.preset === 'fy') { const d = new Date(now); from = new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1).getTime(); }
  else { from = a.from ? new Date(a.from + 'T00:00').getTime() : t0 - 29 * DAY; to = a.to ? new Date(a.to + 'T00:00').getTime() + DAY : t0 + DAY; }
  const bills = soldBills(from, to), total = sum(bills, b => billTotals(b).total), R = n => (n / 100).toFixed(2);
  const lines = bills.flatMap(b => b.lines.map(l => ({ l, b }))), staff = S.users.filter(u => bills.some(b => b.by === u.id) || (u.role === 'staff' && u.active));
  const reqs = S.requests.filter(r => r.type === 'price' && r.at >= from && r.at < to);
  const tabs = [['sales', 'Sales'], ['products', 'Products'], ['discounts', 'Discounts'], ['staff', 'Staff'], ['stock', 'Stock'], ['payments', 'Payments'], ['charges', 'Charges'], ['returns', 'Returns'], ['gst', 'GST']];
  const group = (arr, key, init, add) => { const m = new Map(); for (const x of arr) { const k = key(x); if (!m.has(k)) m.set(k, init(x)); add(m.get(k), x); } return [...m.values()]; };
  let body;
  if (a.tab === 'sales') {
    const keyOf = t => { const d = new Date(t); if (a.group === 'month') return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }); if (a.group === 'week') { const s = new Date(startOfDay(t)); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return 'Week of ' + s.getDate() + ' ' + s.toLocaleDateString('en-IN', { month: 'short' }); } return fmtD(t); };
    const g = group(bills.slice().sort((x, y) => x.completedAt - y.completedAt), b => keyOf(b.completedAt), b => ({ label: keyOf(b.completedAt), sales: 0, n: 0 }), (o, b) => { o.sales += billTotals(b).total; o.n++; });
    body = html`<${Report} title=${'Sales by ' + a.group} name="sales" head=${['Period', 'Bills', 'Sales (₹)', 'Average bill (₹)']} right=${[1, 2, 3]} rows=${g.map(o => [o.label, o.n, R(o.sales), R(o.sales / o.n)])}>
      <div class="seg">${['day', 'week', 'month'].map(k => html`<button key=${k} class=${a.group === k ? 'on' : ''} onClick=${() => setA({ group: k })}>By ${k}</button>`)}</div>
      <${BarChart} data=${g.map(o => ({ label: a.group === 'day' ? o.label.slice(0, 6) : o.label.replace('Week of ', ''), tip: o.label, value: o.sales, extra: o.n + ' bills' }))} fmt=${rs0} /><//>`;
  } else if (a.tab === 'products') {
    const g = group(lines, x => x.l.pid, x => ({ p: prod(x.l.pid), name: x.l.name, units: 0, value: 0, n: 0 }), (o, x) => { o.units += lineUnits(x.l); o.value += lineAmount(x.l); o.n++; }).sort((x, y) => y.value - x.value);
    const none = S.products.filter(p => !p.deleted && !g.some(o => o.p && o.p.id === p.id));
    const row = o => [o.name, o.p ? stockLabel(o.p, o.units) : fmtQty(o.units), o.n, R(o.value)];
    body = html`<${Report} title="Top sellers" name="top-sellers" head=${['Product', 'Quantity sold', 'Bill lines', 'Sales (₹)']} right=${[2, 3]} rows=${g.slice(0, 8).map(row)}><${ShareBars} rows=${g.slice(0, 8).map(o => ({ label: o.name, value: o.value }))} fmt=${rs0} /><//>
      <${Report} title="Slow sellers" name="slow-sellers" head=${['Product', 'Quantity sold', 'Bill lines', 'Sales (₹)']} right=${[2, 3]} rows=${g.slice(-5).reverse().map(row)} />
      <${Report} title="Products with no sale in this period" name="no-sale" head=${['Product', 'Serial number', 'Stock']} rows=${none.map(p => [p.name, p.serial, stockLabel(p)])} />`;
  } else if (a.tab === 'discounts') {
    const low = lines.filter(x => x.l.price < x.l.orig), amt = x => Math.round(x.l.qty * (x.l.orig - x.l.price));
    const byS = group(low, x => x.b.by, x => ({ name: user(x.b.by).name, v: 0, n: 0 }), (o, x) => { o.v += amt(x); o.n++; }).sort((x, y) => y.v - x.v);
    const byP = group(low, x => x.l.pid, x => ({ name: x.l.name, v: 0, n: 0 }), (o, x) => { o.v += amt(x); o.n++; }).sort((x, y) => y.v - x.v);
    const ap = reqs.filter(r => r.status === 'approved').length, rj = reqs.filter(r => r.status === 'rejected').length;
    body = html`<div class="kpis"><div class="kpi"><span class="lab">Money given below original price</span><b class="num">${rs0(sum(bills,billDiscount))}</b><span class="muted small">${total ? (sum(bills,billDiscount) / total * 100).toFixed(1) : 0}% of sales</span></div>
      <div class="kpi"><span class="lab">Requests approved</span><b class="num">${ap}</b></div><div class="kpi"><span class="lab">Requests rejected</span><b class="num">${rj}</b></div><div class="kpi"><span class="lab">Bills below original without approval</span><b class="num">${new Set(low.filter(x => x.l.approval !== 'approved' && x.l.approval !== 'owner').map(x => x.b.id)).size}</b><span class="muted small">The target is 0</span></div></div>
      <${Report} title="Additional owner discounts" name="owner-discounts" head=${['Invoice','Customer','Owner discount (₹)']} rows=${bills.filter(b=>b.ownerOff).map(b=>[b.no,b.customer.name,R(b.ownerOff)])} />
      <${Report} title="By staff member" name="discounts-by-staff" head=${['Staff member', 'Lines', 'Given below original (₹)']} right=${[1, 2]} rows=${byS.map(o => [o.name, o.n, R(o.v)])}><${ShareBars} rows=${byS.map(o => ({ label: o.name, value: o.v }))} fmt=${rs0} /><//>
      <${Report} title="By product" name="discounts-by-product" head=${['Product', 'Lines', 'Given below original (₹)']} right=${[1, 2]} rows=${byP.map(o => [o.name, o.n, R(o.v)])} />`;
  } else if (a.tab === 'staff') {
    const rows = staff.map(u => { const bs = bills.filter(b => b.by === u.id), rq = reqs.filter(r => r.by === u.id), dec = rq.filter(r => r.status === 'approved' || r.status === 'rejected'), rj = rq.filter(r => r.status === 'rejected').length;
      return [u.name + (u.role === 'owner' ? ' (owner)' : ''), bs.length, R(sum(bs, b => billTotals(b).total)), rq.length, dec.length ? Math.round(rj / dec.length * 100) + '%' : 'None']; });
    body = html`<${Report} title="Staff" name="staff" head=${['Staff member', 'Bills', 'Sales value (₹)', 'Price requests', 'Reject rate']} right=${[1, 2, 3, 4]} rows=${rows} note="A bill made by the owner needs no approval, so the owner has no requests." />`;
  } else if (a.tab === 'stock') {
    const live = S.products.filter(p => !p.deleted), val = p => { const s = splitStock(p, Math.max(p.stock, 0)); return s.cases * p.prices.case.orig + Math.round(s.loose * p.prices.loose.orig); };
    const rows = live.map(p => [p.name, stockLabel(p), pStatus(p).t, R(val(p))]);
    body = html`<div class="kpis"><div class="kpi"><span class="lab">Stock value at original price</span><b class="num">${rs0(sum(live, val))}</b><span class="muted small">Today, not for the period</span></div>
      <div class="kpi"><span class="lab">Low stock</span><b class="num">${live.filter(p => pStatus(p).k === 'low').length}</b></div><div class="kpi"><span class="lab">Out of stock</span><b class="num">${live.filter(p => pStatus(p).k === 'oos').length}</b></div></div>
      <${Report} title="Low-stock list" name="low-stock" head=${['Product', 'Stock', 'Low-stock level']} rows=${live.filter(p => pStatus(p).k === 'low').map(p => [p.name, stockLabel(p), stockLabel(p, p.low)])} />
      <${Report} title="Out-of-stock list" name="out-of-stock" head=${['Product', 'Stock', 'Why']} rows=${live.filter(p => pStatus(p).k === 'oos').map(p => [p.name, stockLabel(p), pStatus(p).t])} />
      <${Report} title="Stock value at original price" name="stock-value" head=${['Product', 'Stock', 'Status', 'Value (₹)']} right=${[3]} rows=${rows} />`;
  } else if (a.tab === 'payments') {
    const g = group(bills.flatMap(b => b.payments), p => p.mode, p => ({ name: (S.paymentModes.find(m => m.id === p.mode) || { name: p.mode }).name, v: 0, n: 0 }), (o, p) => { o.v += p.amount; o.n++; }).sort((x, y) => y.v - x.v);
    body = html`<${Report} note=${'Unpaid invoices are not in this split. ' + bills.filter(b => b.status === 'unpaid').length + ' invoice(s) in this period are unpaid, ' + rs0(sum(bills.filter(b => b.status === 'unpaid'), b => billTotals(b).total)) + '.'} title="Split by payment mode" name="payments" head=${['Payment mode', 'Payments', 'Amount (₹)', 'Share']} right=${[1, 2, 3]} rows=${g.map(o => [o.name, o.n, R(o.v), (sum(g,x=>x.v) ? o.v / sum(g,x=>x.v) * 100 : 0).toFixed(1) + '%'])}><${ShareBars} rows=${g.map(o => ({ label: o.name, value: o.v }))} fmt=${rs0} /><//>`;
  } else if (a.tab === 'charges') {
    const lab = bills.filter(b => b.labour > 0), tr = bills.filter(b => b.transport > 0);
    body = html`<${Report} title="Labour and transport" name="charges" head=${['Charge', 'Bills', 'Total (₹)']} right=${[1, 2]} rows=${[['Labour cost', lab.length, R(sum(lab, b => b.labour))], ['Transport cost', tr.length, R(sum(tr, b => b.transport))]]} note="GST on these charges is an open question for the accountant. This prototype adds no GST to them." />`;
  } else if (a.tab === 'returns') {
    const rets = S.returns.filter(r => (r.status === 'approved' || r.status === 'refunded') && r.decidedAt >= from && r.decidedAt < to);
    const items = rets.flatMap(r => r.items.map(i => { const l = billById(r.billId).lines.find(x => x.id === i.lineId); return { r, i, l, v: refundAmount(l,i) }; }));
    const byP = group(items, x => x.l.pid, x => ({ name: x.l.name, n: 0, v: 0, dmg: 0 }), (o, x) => { o.n++; o.v += x.v; if (x.i.cond === 'damaged') o.dmg++; }), byS = group(rets, r => r.by, r => ({ name: user(r.by).name, n: 0, v: 0 }), (o, r) => { o.n++; o.v += returnValue(r).amount; });
    body = html`<div class="kpis"><div class="kpi"><span class="lab">Returns</span><b class="num">${rets.length}</b></div><div class="kpi"><span class="lab">Return value</span><b class="num">${rs0(sum(rets, r => returnValue(r).amount))}</b></div></div>
      <${Report} title="Returns by product" name="returns-by-product" head=${['Product', 'Return lines', 'Damaged', 'Value (₹)']} right=${[1, 2, 3]} rows=${byP.map(o => [o.name, o.n, o.dmg, R(o.v)])} />
      <${Report} title="Returns by staff member" name="returns-by-staff" head=${['Staff member', 'Returns', 'Value (₹)']} right=${[1, 2]} rows=${byS.map(o => [o.name, o.n, R(o.v)])} />`;
  } else {
    const { rows, missing } = gstReport(bills);
    const note = 'Only items with a GST rate appear here. A rate of 0% counts.' + (missing ? ' Sales without a rate total ' + rs(missing) + ' and are excluded.' : '') + ' Returns are reported separately.';
    body = html`<${Report} title="Tax collected by rate" name="gst-by-rate" head=${['GST rate', 'Taxable value (₹)', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Total tax (₹)']} right=${[1, 2, 3, 4, 5]} rows=${rows.map(o => [o.rate + '%', R(o.taxable), R(o.cgst), R(o.sgst), R(o.igst), R(o.cgst + o.sgst + o.igst)])} note=${note} />`;
  }
  return html`<div class="stack">
    <div class="toolbar wrap">
      <div class="seg">${[['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['fy', 'This financial year'], ['custom', 'Dates']].map(([k, t]) => html`<button key=${k} class=${a.preset === k ? 'on' : ''} onClick=${() => setA({ preset: k, from: a.from || isoD(from), to: a.to || isoD(to - DAY) })}>${t}</button>`)}</div>
      ${a.preset === 'custom' && html`<span class="row"><input id="an-from" type="date" class="inp" aria-label="From" value=${a.from} onInput=${e => setA({ from: e.target.value })} /><span class="muted">to</span><input id="an-to" type="date" class="inp" aria-label="To" value=${a.to} onInput=${e => setA({ to: e.target.value })} /></span>`}
      <span class="muted grow r">${fmtD(from)} to ${fmtD(to - DAY)} · ${bills.length} bills · ${rs0(total)}</span>
    </div>
    <div class="tabs">${tabs.map(([k, t]) => html`<button key=${k} class=${a.tab === k ? 'on' : ''} onClick=${() => setA({ tab: k })}>${t}</button>`)}</div>
    ${body}
  </div>`;
}

function WarehouseView() {
  const [date,setDate]=useState(isoD(Date.now())), [filter,setFilter]=useState(()=>dispatchRows().some(x=>!x.l.dispatchedAt)?'waiting':'daily');
  const all=dispatchRows().sort((a,b)=>b.at-a.at), day=all.filter(x=>x.l.dispatchedAt && isoD(x.at)===date);
  const waiting=all.filter(x=>!x.l.dispatchedAt), pending=all.filter(x=>x.l.dispatchedAt && !x.l.postedAt);
  const rows=filter==='waiting'?waiting:filter==='pending'?pending:day, grouped=new Map();
  for (const {l,units} of day) {
    const key=[l.pid,l.cont,l.per,l.unit].join('|');
    if (!grouped.has(key)) grouped.set(key,{l,qty:0});
    grouped.get(key).qty+=units;
  }
  const summary=[...grouped.values()].map(({l,qty})=>{
    const s=splitStock(l,round2(qty));
    return [l.serial,l.name,s.cases+' '+l.cont,fmtQty(s.loose)+' '+l.unit,fmtQty(qty),l.unit];
  });
  const status=l=>l.postedAt?'Server updated':l.dispatchedAt?'Dispatched':'Pending dispatch';
  const counts=[['waiting','Pending dispatch',waiting.length],['daily','Dispatched on date',day.length],['pending','Awaiting server update',pending.length]];
  return html`<div class="stack">
    <div class="row wrap between"><p class="hint">Only paid orders can be released. Update the godown server manually, then record the update here.</p>
      <${Field} label="Dispatch date"><input type="date" class="inp" value=${date} onChange=${e=>{setDate(e.target.value);setFilter('daily');}} /><//></div>
    <div class="kpis">${counts.map(([k,t,n])=>html`<button key=${k} class=${'kpi dispatch-tab '+(filter===k?'selected':'')} onClick=${()=>setFilter(k)}><span class="lab">${t}</span><b>${n}</b></button>`)}</div>
    <section class="card">
      <div class="row between wrap"><h2>${counts.find(x=>x[0]===filter)[1]} · ${filter==='daily'?date:'all dates'}</h2>
        <${ExportBtn} name=${'dispatch-'+filter+'-'+date} header=${['Invoice','Customer','Serial','Product','Quantity','Unit','Loose equivalent','Loose unit','Status','Dispatch time','Dispatched by','Server update','Updated by','Bill status']} rows=${rows.map(({b,l,units})=>[b.no,b.customer.name,l.serial,l.name,l.warehouse,saleUnit(l),units,l.unit,status(l),l.dispatchedAt?fmtDT(l.dispatchedAt):'',l.dispatchedBy?user(l.dispatchedBy).name:'',l.postedAt?fmtDT(l.postedAt):'',l.postedBy?user(l.postedBy).name:'',b.status])} /></div>
      ${!rows.length && html`<${Empty}>No matching warehouse items.<//>`}
      ${rows.map(({b,l,units,at})=>html`<div class="live-row" key=${l.id}>
        <div><button class="link" onClick=${()=>openModal('bill',{billId:b.id})}>${b.no}</button><div>${b.customer.name}</div></div>
        <div><b>${l.name}</b><div>${l.warehouse} ${saleUnit(l)} · ${fmtQty(units)} ${l.unit} total</div></div>
        <div><${Pill} c=${l.postedAt?'good':'warn'}>${status(l)}<//><div class="small">${fmtDT(at)} ${l.dispatchedBy && user(l.dispatchedBy).name}</div>
          ${b.status==='cancelled' && html`<span class="warn-text">Invoice cancelled after dispatch</span>`}</div>
        ${!l.dispatchedAt ? html`<button class="btn primary" disabled=${b.cancelPending} onClick=${()=>ask({title:'Confirm physical dispatch?',body:l.name+' · '+l.warehouse+' '+saleUnit(l)+' for '+b.customer.name,ok:'Confirm dispatch',onOk:()=>dispatch(b,l)})}>Mark dispatched</button>`
          : !l.postedAt ? html`<button class="btn" onClick=${()=>ask({title:'Already updated the godown server?',body:'This records your manual update. No data is sent.',ok:'Confirm update',onOk:()=>markPosted(b,l)})}>Mark server updated</button>` : html`<span class="hint">${user(l.postedBy).name} · ${fmtDT(l.postedAt)}</span>`}
      </div>`)}
    </section>
    <${Report} title=${'Daily dispatch totals · '+date} name=${'warehouse-totals-'+date} head=${['Serial','Product','Full containers','Loose remainder','Total units','Unit']} rows=${summary} note="Physical dispatches only. Reconciled items remain in daily totals." />
  </div>`;
}
