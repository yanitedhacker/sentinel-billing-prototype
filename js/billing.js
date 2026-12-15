'use strict';
/* Module 2: Billing. Scan, search and typed lines in one bill. Each line: quantity, rate, discount, amount. */
U.customPrice = {}; U.billSearch = ''; U.viewBillId = null;

function scanInto(b, raw, method) {
  const r = findByCode(raw);
  if (!r.p) throw new Error('No product has the code ' + String(raw).trim() + '. Search by name, or type the line.');
  if (r.old) throw new Error('This label is stopped. ' + r.p.name + ' has a new code. Print a new label.');
  const l = addOrAllocate(b, r.p, method || 'scan'); if (!l) return; U.flashLine = l.id; setTimeout(() => { U.flashLine = null; rerender(); }, 900);
}
const APPROVAL = { needed: ['warn', 'Discount needs owner approval'], pending: ['warn', 'Waiting for owner'], approved: ['good', 'Approved by owner'], rejected: ['bad', 'Rejected. Discount removed'], owner: ['info', 'Owner discount'] };

function BillingView() {
  const m = me(), scanRef = useRef(null);
  const b = openBill();
  const others = S.bills.filter(x => x.assignee === m.id && x.id !== b.id && ['hold','ready'].includes(x.status) && billHasContent(x));
  const t = billTotals(b), problems = billProblems(b);
  const needed = b.lines.filter(l => l.approval === 'needed');
  const blocked = b.lines.some(l=>l.warehouse && l.fulfilment !== 'approved');
  const set = fn => act(()=>{ editable(b); fn(); });
  const focusScan = () => setTimeout(() => { if (scanRef.current && !U.modal && !U.confirm && !document.activeElement.matches('input:not(#scan-input),select,textarea')) scanRef.current.focus(); }, 30);
  const doScan = raw => { if (!String(raw).trim()) return; act(() => scanInto(b, raw)); focusScan(); };
  const q = U.billSearch.trim().toLowerCase();
  const results = q ? S.products.filter(p => !p.deleted && (p.name.toLowerCase().includes(q) || p.serial.toLowerCase().includes(q) || cat(p.catId).name.toLowerCase().includes(q))).slice(0, 7) : [];
  const demo = ['p1', 'p6', 'p9', 'p12', 'p14', 'p3', 'p15'].map(prod).filter(Boolean);
  const pendReqs = S.requests.filter(r => r.billId === b.id && r.status === 'pending');

  return html`<div class="billing">
    <div class="bill-tabs">
      <button class="tab on">${b.editing ? 'Editing '+b.no : 'Current bill'} ${b.customer.name}</button>
      <button class="btn small" onClick=${()=>act(()=>{startNewBill();focusScan();})}>New bill</button>
      ${others.map(o=>html`<div class="tab" key=${o.id}>
        <span>${o.customer.name || 'No name yet'} · ${rs(billTotals(o).total)}</span>
        <${Pill} c=${o.status==='ready'?'good':'warn'}>${o.checkout?'Payment in progress':o.status==='ready'?'Billing done':'On hold'}<//>
        ${!o.checkout && html`<button class="btn small" onClick=${()=>act(()=>o.status==='ready'?reopenBilling(o):activate(o))}>${o.status==='ready'?'Edit bill':'Resume'}</button>`}
        ${isOwner() && o.status==='ready' && html`<button class="btn small primary" onClick=${()=>openCheckout(o)}>${o.checkout?'Resume payment':'Take payment'}</button><button class="btn small" disabled=${o.checkout} onClick=${()=>fileUnpaid(o)}>Save unpaid</button>`}
      </div>`)}
    </div>
    ${pendReqs.length>0 && html`<div class="banner warn"><span>${pendReqs.length} awaiting approval. You can keep adding products.</span><button class="btn small" onClick=${()=>switchUser(ownerUser().id,'dashboard')}>Demo: switch to the owner</button></div>`}
    ${b.replaces && html`<div class="banner info"><div><b>Correction bill.</b> This bill replaces the cancelled bill ${(billById(b.replaces) || {}).no}. It takes a new number at payment.</div></div>`}
    ${b.editing && html`<div class="banner info"><div><b>You are editing the unpaid invoice ${b.no}.</b> Change anything: lines, quantities, rates, discounts, customer, packing and charges. The invoice keeps its number.</div></div>`}
    ${!S.online && html`<div class="banner warn"><div><b>No connection.</b> Bills without a discount continue. A discount waits until the connection returns.</div></div>`}

    <div class="bill-grid">
      <section class="card bill-main">
        <div class="entry">
          <div class="entry-row">
            <${Field} label="1. Scan" cls="grow"><input id="scan-input" ref=${scanRef} class="inp mono" placeholder="Scan a barcode, or type the code and press Enter" autocomplete="off"
              onKeyDown=${e => { if (e.key === 'Enter') { const v = e.target.value; e.target.value = ''; doScan(v); } }} /><//>
            <button class="btn" onClick=${() => openModal('camera', { billId: b.id })}>Phone camera</button>
          </div>
          <div class="entry-row">
            <${Field} label="2. Search" cls="grow search-wrap"><input id="bill-search" class="inp" placeholder="Name, serial number or category" autocomplete="off" value=${U.billSearch} onInput=${e => { U.billSearch = e.target.value; rerender(); }} />
              ${q && html`<div class="results">${results.length ? results.map(p => { const st = pStatus(p); return html`<button key=${p.id} class="result" onClick=${() => { U.billSearch = ''; act(() => addOrAllocate(b, p, 'search')); focusScan(); }}>
                <span><b>${p.name}</b><span class="muted"> · ${p.serial} · ${cat(p.catId).name}</span></span><span class="row"><span class="muted num">${stockLabel(p)}</span><${Pill} c=${st.c}>${st.t}<//></span></button>`; }) : html`<div class="result none"><span>No product matches. Removed products do not show here.</span><button class="link" onClick=${() => { const n = U.billSearch.trim(); U.billSearch = ''; openModal('custom', { billId: b.id, name: n }); }}>Add it as an item not in the list</button></div>`}</div>`}<//>
            <button class="btn" onClick=${() => openModal('manual', { billId: b.id })}>3. Type a line</button>
            <button class="btn" onClick=${() => openModal('custom', { billId: b.id })}>4. Item not in the list</button>
          </div>
          <div class="demo-strip"><span class="hint">Demo labels. Click one to scan it:</span>
            ${demo.map(p => html`<button key=${p.id} class="chip" onClick=${() => doScan(p.code)} title=${p.code}>${p.name.split(' ').slice(0, 2).join(' ')}${isOOS(p) && !p.deleted ? ' (out of stock)' : ''}${p.deleted ? ' (removed)' : ''}</button>`)}
            <button class="chip" onClick=${() => doScan('SN000102')} title="SN000102">Krispo old label</button>
          </div>
        </div>

        <div class="tablewrap"><table class="lines">
          <thead><tr><th>#</th><th>Item</th><th>Quantity</th><th class="r">Rate</th><th>Discount for one</th><th class="r">Amount</th><th></th></tr></thead>
          <tbody>
            ${b.lines.length === 0 && html`<tr><td colspan="7"><${Empty}>No lines yet. Scan a label, search a product, type a line, or add an item that is not in the list.<//></td></tr>`}
            ${b.lines.map((l, i) => { const disc = l.orig - l.price, per = l.mode === 'case' ? l.cont : l.unit;
              const sel = U.customPrice[l.id] ? 'custom' : disc === 0 ? 'orig' : l.price === l.mid ? 'mid' : l.price === l.base ? 'base' : 'custom';
              const ap = APPROVAL[l.approval], rq = pendReqs.find(r => r.lineId === l.id && r.type==='price'), p = l.custom ? null : prod(l.pid), low = p && pStatus(p).k === 'low';
              return html`<tr key=${l.id} class=${U.flashLine === l.id ? 'flash' : ''}>
                <td class="muted">${i + 1}</td>
                <td><b>${l.name}</b>${!l.custom && html` <span class="muted nowrap">(${l.per} ${l.unit} per ${l.cont})</span>`}
                  <div class="muted small">${l.custom ? 'Not in the product list' : html`<span class="mono">${l.serial}</span>`} · ${l.method === 'scan' ? 'scanned' : l.method === 'search' ? 'searched' : 'typed'}</div>
                  ${p && html`<div class="price-ref">
                    ${['loose','case'].map(k=>{const pr=k===l.mode ? l : p.prices[k];return html`<div key=${k}><b>${k==='case'?l.cont:l.unit}</b> Original ${rs(pr.orig)} · Mid ${rs(pr.mid)} · Base ${rs(pr.base)}</div>`;})}
                    <button class="link" onClick=${()=>stockChoice(b,p,l,l.qty)}>Dispatch from warehouse</button>
                    ${l.warehouse>0 && html`<div>Shop ${fmtQty(l.qty-l.warehouse)} · Warehouse stock ${fmtQty(l.warehouse)} ${per} <${Pill} c=${l.fulfilment==='approved'?'good':'warn'}>${l.fulfilment}<//></div>`}
                  </div>`}
                  ${low && html`<div class="small warn-text">Stock alert: ${stockLabel(p)} left</div>`}</td>
                <td><div class="row tight"><${NumInput} cls="inp num qty" label="Quantity" value=${l.qty} onCommit=${v => act(() => {
                    const q=Number(v);
                    if (p && q>0 && (q < (l.warehouse || 0) || round2((q-(l.warehouse || 0))*(l.mode==='case'?l.per:1))>freeFor(p,b,l.id))) stockChoice(b,p,l,q);
                    else setLineQty(b,l,v);
                  })} />
                  ${l.custom ? html`<span class="num">${l.unit}</span>` : html`<select class="inp" aria-label="Unit" value=${l.mode} onChange=${e => act(() => { delete U.customPrice[l.id]; if (p.manualOOS || freeFor(p,b,l.id)<(e.target.value==='case'?p.per:1)) stockChoice(b,p,l,1,e.target.value); else setLineMode(b, l, e.target.value); })}><option value="loose">${l.unit}</option><option value="case">${l.cont} (${l.per} ${l.unit})</option></select>`}</div></td>
                <td class="r num">${l.custom ? html`<${NumInput} cls="inp num price" label="Rate in rupees" value=${l.price / 100} onCommit=${v => act(() => setLinePrice(b, l, toPaise(v)))} />` : rs(l.orig)}<div class="muted small">for one ${per}</div></td>
                <td>${l.custom ? html`<span class="muted small">None</span>` : html`<div class="row tight">
                  <select class="inp" aria-label="Discount" value=${sel} onChange=${e => { const v = e.target.value; if (v === 'custom') { U.customPrice[l.id] = true; rerender(); } else { delete U.customPrice[l.id]; act(() => setLinePrice(b, l, l[v])); } }}>
                    <option value="orig">No discount</option><option value="mid">Mid: ${rs(l.orig - l.mid)} off</option><option value="base">Base: ${rs(l.orig - l.base)} off</option><option value="custom">Other amount</option></select>
                  ${sel === 'custom' && html`<${NumInput} cls="inp num price" label="Discount in rupees for one" value=${disc / 100} onCommit=${v => act(() => { const d = v === '' ? 0 : toPaise(v); if (!(d >= 0)) throw new Error('Enter a discount of zero or more.'); if (d > l.orig - l.base) throw new Error('Refused. The largest discount for one ' + per + ' is ' + rs(l.orig - l.base) + '. That is the base price ' + rs(l.base) + '.'); setLinePrice(b, l, l.orig - d); })} />`}</div>
                  ${sel === 'custom' && html`<div class="muted small">Up to ${rs(l.orig - l.base)} off</div>`}`}
                  ${ap && html`<div class="ap"><${Pill} c=${ap[0]}>${ap[1]}<//>${rq && html`<button class="link" onClick=${() => act(() => withdrawRequest(rq))}>Withdraw</button>`}</div>`}</td>
                <td class="r num"><b>${rs(lineAmount(l))}</b>${disc > 0 && html`<div class="muted small">${rs(Math.round(l.qty * disc))} off</div>`}</td>
                <td><button class="btn ghost small" aria-label=${'Remove ' + l.name} onClick=${() => act(() => removeLine(b,l))}>Remove</button></td>
              </tr>`; })}
          </tbody>
        </table></div>
      </section>

      <aside class="bill-side">
        <section class="card">
          <h3>Customer</h3>
          <div class="grid2">
            <${Field} label="Name"><input id="cust-name" class="inp" value=${b.customer.name} onInput=${e => set(() => { b.customer.name = e.target.value; })} /><//>
            <${Field} label="Phone number"><input id="cust-phone" class="inp num" inputmode="numeric" maxlength="10" value=${b.customer.phone} onInput=${e => set(() => { b.customer.phone = e.target.value.replace(/\D/g, ''); })} /><//>
          </div>
          <label class="check"><input id="cust-business" type="checkbox" checked=${b.customer.business} onChange=${e => set(() => { b.customer.business = e.target.checked; })} /> Business customer (GSTIN, address and state)</label>
          ${b.customer.business && html`<div class="grid2">
            <${Field} label="GSTIN"><input id="cust-gstin" class="inp mono" maxlength="15" value=${b.customer.gstin} onInput=${e => set(() => { b.customer.gstin = e.target.value.toUpperCase(); })} /><//>
            <${Field} label="State"><select id="cust-state" class="inp" value=${b.customer.state} onChange=${e => set(() => { b.customer.state = e.target.value; })}>${STATES.map(s => html`<option key=${s} value=${s}>${s}</option>`)}</select><//>
            <${Field} label="Address" cls="span2"><input id="cust-address" class="inp" value=${b.customer.address} onInput=${e => set(() => { b.customer.address = e.target.value; })} /><//>
          </div>`}
        </section>
        <section class="card">
          <h3>Packing details <span class="req">mandatory</span></h3>
          <div class="pack">${S.containers.filter(c => c.active || b.packing[c.id]).map(c => html`<${Field} key=${c.id} label=${c.name}><${NumInput} id=${'pack-' + c.id} cls="inp num" placeholder="0" value=${b.packing[c.id] || ''} onCommit=${v => act(() => { const n = parseInt(v, 10); if (v !== '' && (!isFinite(n) || n < 0)) throw new Error('Enter a whole number.'); if (n > 0) b.packing[c.id] = n; else delete b.packing[c.id]; })} /><//>`)}</div>
          <h3>Optional charges</h3>
          <div class="grid2">
            <${Field} label="Labour cost (₹)"><${NumInput} id="labour" cls="inp num" placeholder="0" value=${b.labour ? b.labour / 100 : ''} onCommit=${v => act(() => { b.labour = v === '' ? 0 : Math.max(0, toPaise(v) || 0); })} /><//>
            <${Field} label="Transport cost (₹)"><${NumInput} id="transport" cls="inp num" placeholder="0" value=${b.transport ? b.transport / 100 : ''} onCommit=${v => act(() => { b.transport = v === '' ? 0 : Math.max(0, toPaise(v) || 0); })} /><//>
          </div>
        </section>
        <section class="card totals">
          <div class="trow"><span>Amount at rate</span><span class="num">${rs(t.goods + t.discount)}</span></div>
          ${t.discount > 0 && html`<div class="trow warn-text"><span>Discount</span><span class="num">−${rs(t.discount)}</span></div>`}
          ${t.charges > 0 && html`<div class="trow"><span>Labour and transport</span><span class="num">${rs(t.charges)}</span></div>`}
          <div class="trow grand"><span>Total</span><span class="num">${rs(t.total)}</span></div>
          ${problems.length>0 && b.lines.length>0 && html`<ul class="problems">${problems.map(p=>html`<li key=${p}>${p}</li>`)}</ul>`}
          <div class="actions">
            ${needed.length>0 && html`<button class="btn" disabled=${!S.online} onClick=${()=>act(()=>sendForApproval(b))}>Request discount approval</button>`}
            ${blocked && html`<p class="hint warn-text">Resolve warehouse allocations before completing this bill.</p>`}
            <button class="btn primary big" disabled=${problems.length>0 || blocked || !!needed.length || !!pendReqs.length} onClick=${()=>act(()=>{
              finishBilling(b); toast('Billing done for '+b.customer.name+'. Ready for the owner to take payment.','good');
              if (isOwner()) go(S.online ? 'dashboard' : 'bills');
            })}>Complete billing</button>
            ${isOwner() && html`<button class="btn" disabled=${problems.length>0 || blocked || !!pendReqs.length} onClick=${()=>fileUnpaid(b)}>${b.editing?'Save changes, still unpaid':'Save as an unpaid invoice'}</button>`}
            <div class="row"><button class="btn grow" disabled=${!billHasContent(b)} onClick=${() => act(() => { holdBill(b); startNewBill(); toast('Bill on hold. Its stock stays reserved.', 'info'); })}>Hold bill</button>
              ${b.editing ? html`<button class="btn grow" onClick=${() => ask({ title: 'Discard your changes to ' + b.no + '?', body: 'The invoice goes back to how it was before you opened it. It stays unpaid.', ok: 'Discard the changes', cancel: 'Keep editing', danger: true, onOk: () => { discardBill(b); U.viewBillId = null; } })}>Discard changes</button>`
              : html`<button class="btn grow" disabled=${!billHasContent(b)} onClick=${() => ask({ title: 'Cancel this bill?', body: 'The lines are removed and the reserved stock is released.', ok: 'Cancel the bill', cancel: 'Keep the bill', danger: true, onOk: () => { discardBill(b); U.viewBillId = null; } })}>Cancel bill</button>`}</div>
          </div>
        </section>
      </aside>
    </div>
  </div>`;
}

/* ---------- typed line ---------- */
function ManualModal({ billId }) {
  const b = billById(billId); const [text, setText] = useState(''); const [qty, setQty] = useState('1'); const [mode, setMode] = useState('loose');
  const q = text.trim().toLowerCase();
  const p = q && S.products.find(x => x.serial.toLowerCase() === q || x.code.toLowerCase() === q || x.name.toLowerCase() === q);
  const add = () => act(() => {
    if (!p) throw new Error('This is not in the product list. A typed line is for a product that is in the list.');
    if (addOrAllocate(b,p,'manual',mode,Number(qty))) U.modal=null;
  });
  return html`<${Modal} title="Type a line" sub="Use this when the label does not scan. The product must be in the product list." footer=${html`<button class="btn" onClick=${closeModal}>Go back</button><button class="btn primary" onClick=${add}>Add the line</button>`}>
    <${Field} label="Serial number or exact product name" hint=${p ? (p.deleted ? 'Product removed.' : 'Found: ' + p.name + ', ' + stockLabel(p) + ' in stock') : 'Example: SN000106'}>
      <input id="manual-code" class="inp" list="manual-list" value=${text} onInput=${e => setText(e.target.value)} autocomplete="off" /><//>
    <datalist id="manual-list">${S.products.filter(x => !x.deleted).map(x => html`<option key=${x.id} value=${x.serial}>${x.name}</option>`)}</datalist>
    <div class="grid2">
      <${Field} label="Quantity"><input id="manual-qty" class="inp num" inputmode="decimal" value=${qty} onInput=${e => setQty(e.target.value)} /><//>
      <${Field} label="Unit"><select id="manual-mode" class="inp" value=${mode} onChange=${e => setMode(e.target.value)}><option value="loose">${p ? unit(p.unitId).name : 'Loose unit'}</option><option value="case">${p ? cont(p.contId).name : 'Container'}</option></select><//>
    </div>
  <//>`;
}

/* ---------- item that is not in the product list ---------- */
function CustomLineModal({ billId, name }) {
  const b = billById(billId);
  const [f, setF] = useState({ name: name || '', unitId: 'un_pc', qty: '1', price: '' });
  const up = (k, v) => setF(Object.assign({}, f, { [k]: v })), u = unit(f.unitId);
  const add = () => act(() => { addCustomLine(b, f); U.modal = null; toast('Item added to the bill.', 'good'); });
  return html`<${Modal} title="Add an item that is not in the product list" sub="The item goes on this bill only. It gets no product record and no stock count. It needs no owner approval."
    footer=${html`<button class="btn" onClick=${closeModal}>Go back</button><button class="btn primary" onClick=${add}>Add the item</button>`}>
    <${Field} label="Item name"><input id="custom-name" class="inp" value=${f.name} onInput=${e => up('name', e.target.value)} /><//>
    <div class="grid2">
      <${Group} label="Unit"><${UnitPicker} id="custom-unit" value=${f.unitId} onChange=${v => up('unitId', v)} /><//>
      <${Field} label="Quantity"><input id="custom-qty" class="inp num" inputmode="decimal" value=${f.qty} onInput=${e => up('qty', e.target.value)} /><//>
      <${Field} label=${'Rate for one ' + (f.unitId ? u.short : 'unit') + ' (₹)'} cls="span2"><input id="custom-price" class="inp num" inputmode="decimal" placeholder="0.00" value=${f.price} onInput=${e => up('price', e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') add(); }} /><//>
    </div>
  <//>`;
}

/* ---------- phone camera (simulated) ---------- */
function CameraModal({ billId }) {
  const b = billById(billId);
  return html`<${Modal} title="Scan with the phone camera" sub="This preview has no camera access, so the camera is simulated. Tap a QR code to scan it." wide=${true}>
    <div class="qr-grid">${S.products.filter(p => !p.deleted).slice(0, 12).map(p => html`<button key=${p.id} class="qr-tile" onClick=${() => { U.modal = null; act(() => scanInto(b, p.code)); }}><${QR} value=${p.code} size=${92} /><span>${p.name}</span></button>`)}</div>
  <//>`;
}

/* ---------- payment ---------- */
function stockChoice(b,p,l,q,mode) {
  openModal('allocate',{billId:b.id,pid:p.id,lineId:l && l.id,quantity:q,mode:mode || (l && l.mode) || 'loose'});
}
function addOrAllocate(b,p,method,mode='loose',qty=1) {
  const l = b.lines.find(x=>x.pid===p.id && x.mode===mode);
  if (!p.deleted && (isOOS(p) || freeFor(p,b) < qty * (mode==='case'?p.per:1))) {
    stockChoice(b,p,l,qty+(l?l.qty:0),mode); return null;
  }
  return addLine(b,p,method,mode,qty);
}
function AllocationModal({billId,pid,lineId,quantity,mode}) {
  const b=billById(billId), p=prod(pid), l=b.lines.find(x=>x.id===lineId);
  const [m,setM]=useState(mode), [q,setQ]=useState(String(quantity)), [manual,setManual]=useState(l && l.mode===mode && l.warehouse && l.qty===quantity ? String(l.warehouse) : null);
  const free = p.manualOOS ? 0 : Math.max(0, freeFor(p,b,lineId));
  const max = m==='case' ? Math.floor(free / p.per) : free, u = m==='case' ? cont(p.contId).name : unit(p.unitId).short;
  const suggested=Math.max(0,round2(Number(q)-max)), w=manual===null ? String(suggested) : manual;
  const apply=()=>act(()=>{
    if (l) allocateStock(b,l,Number(q),Number(w),m); else addAllocated(b,p,m,Number(q),Number(w));
    U.modal=null; toast(Number(w) ? 'Warehouse request sent to the owner.' : 'Allocated to the shop.', 'good');
  });
  return html`<${Modal} title="Dispatch from warehouse" sub=${p.name + ' · ' + p.per + ' ' + unit(p.unitId).short + ' per ' + cont(p.contId).name}
    footer=${html`<button class="btn" onClick=${closeModal}>Cancel</button><button class="btn primary" onClick=${apply}>${Number(w) ? 'Request approval' : 'Use shop stock'}</button>`}>
    <div class="grid2"><${Field} label="Order quantity"><input id="order-qty" class="inp" inputmode="decimal" value=${q} onInput=${e=>{setQ(e.target.value);setManual(null);}} /><//>
    <${Field} label="Selling unit"><select class="inp" disabled=${!!l} value=${m} onChange=${e=>{setM(e.target.value);setManual(null);}}><option value="loose">${unit(p.unitId).short}</option><option value="case">${cont(p.contId).name}</option></select><//></div>
    <div class="banner"><span>Available at shop</span><b>${fmtQty(max)} ${u}</b></div>
    <${Field} label=${'From warehouse ('+u+')'}><input id="warehouse-qty" class="inp" inputmode="decimal" value=${w} onInput=${e=>setManual(e.target.value)} /><//>
    <div class="row wrap"><button class="btn small" onClick=${()=>setManual(q)}>All from warehouse</button><button class="btn small" onClick=${()=>setManual(null)}>Use shop stock first</button></div>
    <div class="trow"><span>From shop</span><b>${fmtQty(round2(q-w))} ${u}</b></div>
    <p class="hint">The owner must confirm warehouse availability. Release goods only after full payment.</p>
  <//>`;
}
function openCheckout(b) {
  act(()=>{ beginCheckout(b); U.modal={type:'pay',billId:b.id}; });
}
function fileUnpaid(b) {
  act(()=>{ saveUnpaid(b); U.modal={type:'bill',billId:b.id,fresh:true}; });
}
function PayModal({billId}) {
  const b=billById(billId), t=billTotals(b), modes=S.paymentModes.filter(m=>m.active);
  const [amt,setAmt]=useState({}), [hand,setHand]=useState(false), [type,setType]=useState('amount'), [value,setValue]=useState('');
  let off=0, problem='';
  try { off=finalDiscount(b,type,value); } catch(e) { problem=e.message; }
  const due=t.total-off, paise=id=>amt[id] ? toPaise(amt[id]) : 0, paid=sum(modes,m=>paise(m.id)), rest=due-paid;
  const bad=modes.some(m=>amt[m.id] && !/^\d+(\.\d{0,2})?$/.test(amt[m.id]));
  const needHand=!S.online && (paise('upi')>0 || paise('card')>0);
  const done=print=>act(()=>{
    if (needHand && !hand) throw new Error('Confirm the customer payment first.');
    completeBill(b,modes.map(m=>({mode:m.id,amount:paise(m.id)})),finalDiscount(b,type,value));
    U.modal={type:'bill',billId:b.id,fresh:true};
    if (print) setTimeout(()=>{if (document.querySelector('#bill-paper')) printNode('#bill-paper','invoice.html');},100);
  });
  return html`<${Modal} title="Take payment" sub=${b.customer.name+' · '+(b.no || 'Prepared by '+user(b.by).name)} wide=${true}
    footer=${html`<button class="btn" onClick=${closeModal}>Go back</button>
      <button class="btn" disabled=${!!problem || bad || rest!==0} onClick=${()=>done(false)}>Receive payment</button>
      <button class="btn primary" disabled=${!!problem || bad || rest!==0} onClick=${()=>done(true)}>Receive payment & Print bill</button>`}>
    <div class="checkout"><${Invoice} bill=${b} />
    <section class="stack">
      <${Field} label="Additional owner discount" hint=${'Maximum '+rs(availableDiscount(b))+' above product base prices.'}>
        <select class="inp" id="discount-type" value=${type} onChange=${e=>{setType(e.target.value);setValue('');setAmt({});}}><option value="amount">Discount amount (₹)</option><option value="percent">Percentage (%)</option><option value="target">Final selling amount (₹)</option></select><//>
      <input id="final-discount" aria-label="Final discount or amount" class="inp num" inputmode="decimal" placeholder=${type==='target'?String(t.total/100):'0'} value=${value} onInput=${e=>{setValue(e.target.value);setAmt({});}} />
      ${problem && html`<div class="banner warn">${problem}</div>`}
      <div class="trow"><span>Owner discount</span><b>−${rs(off)}</b></div>
      <div class="trow grand"><span>Final payable</span><span>${rs(due)}</span></div>
      <div class="paygrid">${modes.map(m=>html`<div class="payrow" key=${m.id}><label for=${'pay-'+m.id}>${m.name}</label>
        <input class="inp num" id=${'pay-'+m.id} inputmode="decimal" placeholder="0.00" value=${amt[m.id] || ''} onInput=${e=>setAmt({...amt,[m.id]:e.target.value})} />
        <button class="btn small" disabled=${bad || !!problem || rest<=0} onClick=${()=>setAmt({...amt,[m.id]:String((paise(m.id)+rest)/100)})}>${paid?'Add the rest':'Full amount'}</button></div>`)}</div>
      <div class=${'rest '+(!rest?'ok':'')}>${bad?'Check the amounts':rest===0?'Paid in full':rest>0?'Still to pay '+rs(rest):'Over by '+rs(-rest)}</div>
      ${needHand && html`<label class="check"><input type="checkbox" checked=${hand} onChange=${e=>setHand(e.target.checked)} /> I have verified the UPI or card payment.</label>`}
      ${b.replaces && html`<p class="hint">Reconcile the original payment of ${rs(billTotals(billById(b.replaces)).total)} at the counter.</p>`}
    </section></div>
  <//>`;
}
