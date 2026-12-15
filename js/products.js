'use strict';
/* Module 1 (Product Generation) and Module 3 (Product and stock). */
U.pSearch = ''; U.pFilter = 'all';

function ProductsView() {
  const q = U.pSearch.trim().toLowerCase(), owner = isOwner();
  const byCode = q ? findByCode(q).p : null;
  let list = S.products.filter(p => (owner || !p.deleted));
  if (q) list = list.filter(p => p === byCode || p.name.toLowerCase().includes(q) || p.serial.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || cat(p.catId).name.toLowerCase().includes(q));
  if (U.pFilter !== 'all') list = list.filter(p => pStatus(p).k === U.pFilter);
  const count = k => S.products.filter(p => (owner || !p.deleted) && pStatus(p).k === k).length;
  return html`<div class="stack">
    <div class="toolbar">
      <input id="product-search" class="inp grow" placeholder="Search by name, serial number or category, or scan a label" value=${U.pSearch} onInput=${e => { U.pSearch = e.target.value; rerender(); }} />
      <div class="seg">${[['all', 'All'], ['ok', 'In stock'], ['low', 'Low ' + count('low')], ['oos', 'Out of stock ' + count('oos')]].concat(owner ? [['removed', 'Removed ' + count('removed')]] : []).map(([k, t]) => html`<button key=${k} class=${U.pFilter === k ? 'on' : ''} onClick=${() => { U.pFilter = k; rerender(); }}>${t}</button>`)}</div>
      <button class="btn primary" disabled=${!can('createProduct')} title=${can('createProduct') ? '' : 'The owner has not given you this right'} onClick=${() => go('new-product')}>New product</button>
    </div>
    <section class="card flush"><div class="tablewrap"><table class="data click">
      <thead><tr><th>Product</th><th>Stock</th><th class="r">Per container: original / mid / base</th><th class="r">Per unit: original / mid / base</th><th>Status</th></tr></thead>
      <tbody>${list.length === 0 && html`<tr><td colspan="5"><${Empty}>No product matches.<//></td></tr>`}
        ${list.map(p => { const st = pStatus(p), res = reserved(p.id); return html`<tr key=${p.id} tabindex="0" onClick=${() => openModal('product', { pid: p.id })} onKeyDown=${e => { if (e.key === 'Enter') openModal('product', { pid: p.id }); }}>
          <td><b>${p.name}</b><div class="muted small"><span class="mono">${p.serial}</span> · ${cat(p.catId).name} · ${cont(p.contId).name} of ${p.per} ${unit(p.unitId).short}</div></td>
          <td class="num">${stockLabel(p)}${res > 0 && html`<div class="muted small">${stockLabel(p, res)} reserved</div>`}</td>
          <td class="r num">${rs0(p.prices.case.orig)} / ${rs0(p.prices.case.mid)} / ${rs0(p.prices.case.base)}</td>
          <td class="r num">${rs(p.prices.loose.orig)} / ${rs(p.prices.loose.mid)} / ${rs(p.prices.loose.base)}</td>
          <td><${Pill} c=${st.c}>${st.t}<//></td></tr>`; })}
      </tbody></table></div></section>
  </div>`;
}

const KIND = { opening: 'Opening stock', add: 'Stock entry', sale: 'Bill', return: 'Return', cancel: 'Bill cancelled', correction: 'Correction', edit: 'Bill opened for edit' };
function ProductModal({ pid }) {
  const p = prod(pid), owner = isOwner(), st = pStatus(p), u = unit(p.unitId), c = cont(p.contId);
  const [add, setAdd] = useState({ cases: '', loose: '', labels:'0', kind:'barcode' }); const [fix, setFix] = useState(null); const [pr, setPr] = useState(null);
  const hist = S.stockEntries.filter(e => e.pid === p.id).slice(-8).reverse(), res = reserved(p.id);
  const savePrices = () => act(() => {
    const np = { case: {}, loose: {} };
    for (const m of ['case', 'loose']) for (const k of ['orig', 'mid', 'base']) { np[m][k] = toPaise(pr[m][k]); if (!isFinite(np[m][k])) throw new Error('Enter all six prices.'); }
    validateProduct(Object.assign({}, p, { prices: np, gst: p.gst }));
    const was = p.prices; p.prices = np; setPr(null);
    log('price.set', p.name + ': per ' + c.name + ' ' + rs(was.case.orig) + '/' + rs(was.case.mid) + '/' + rs(was.case.base) + ' to ' + rs(np.case.orig) + '/' + rs(np.case.mid) + '/' + rs(np.case.base) + '; per ' + u.short + ' to ' + rs(np.loose.orig) + '/' + rs(np.loose.mid) + '/' + rs(np.loose.base));
    toast('Prices saved. The labels stay valid, because the code holds no price.', 'good');
  });
  const priceCell = (m, k) => pr ? html`<input class="inp num" aria-label=${m + ' ' + k} value=${pr[m][k]} onInput=${e => setPr(Object.assign({}, pr, { [m]: Object.assign({}, pr[m], { [k]: e.target.value }) }))} />` : html`<span class="num">${rs(p.prices[m][k])}</span>`;
  return html`<${Modal} title=${p.name} sub=${p.serial + ' · ' + cat(p.catId).name + (p.gst == null ? ' · GST not set' : ' · GST ' + p.gst + '%')} wide=${true}>
    <div class="pm-grid">
      <div class="stack">
        <div class="kv"><div><span>Status</span><${Pill} c=${st.c}>${st.t}<//></div><div><span>Stock</span><b class="num">${stockLabel(p)}</b></div><div><span>Reserved by active bills</span><b class="num">${res ? stockLabel(p, res) : 'None'}</b></div>
          <div><span>Unit</span><b>${u.name} (${u.decimals ? 'decimals permitted' : 'whole numbers only'})</b></div><div><span>Container</span><b>${c.name} of ${p.per} ${u.short}</b></div><div><span>Stock alert level</span><b class="num">${p.low ? stockLabel(p, p.low) : 'Not set'}</b></div></div>

        <div><div class="row between"><h3>Prices</h3>${owner && !p.deleted && (pr ? html`<span class="row"><button class="btn small" onClick=${() => setPr(null)}>Discard</button><button class="btn small primary" onClick=${savePrices}>Save prices</button></span>`
          : html`<button class="btn small" onClick=${() => setPr({ case: { orig: p.prices.case.orig / 100, mid: p.prices.case.mid / 100, base: p.prices.case.base / 100 }, loose: { orig: p.prices.loose.orig / 100, mid: p.prices.loose.mid / 100, base: p.prices.loose.base / 100 } })}>Change prices</button>`)}</div>
          <table class="data compact prices"><thead><tr><th></th><th class="r">Original</th><th class="r">Mid</th><th class="r">Base (floor)</th></tr></thead>
            <tbody><tr><td>Per ${c.name}</td><td class="r" data-price="Original">${priceCell('case', 'orig')}</td><td class="r" data-price="Mid">${priceCell('case', 'mid')}</td><td class="r" data-price="Base">${priceCell('case', 'base')}</td></tr>
              <tr><td>Per ${u.short}</td><td class="r" data-price="Original">${priceCell('loose', 'orig')}</td><td class="r" data-price="Mid">${priceCell('loose', 'mid')}</td><td class="r" data-price="Base">${priceCell('loose', 'base')}</td></tr></tbody></table>
          ${!owner && html`<p class="hint">Only the owner sets prices.</p>`}</div>

        ${!p.deleted && html`<div><h3>Add stock</h3>
          ${can('addStock') ? html`<div class="row wrap end-align">
            <${Field} label=${c.name}><input id="add-cases" class="inp num short" inputmode="numeric" placeholder="0" value=${add.cases} onInput=${e => setAdd(Object.assign({}, add, { cases: e.target.value }))} /><//>
            <${Field} label=${'Loose ' + u.short}><input id="add-loose" class="inp num short" inputmode="decimal" placeholder="0" value=${add.loose} onInput=${e => setAdd(Object.assign({}, add, { loose: e.target.value }))} /><//>
            <${LabelInputs} f=${add} setF=${setAdd} />
            <button class="btn primary" onClick=${()=>act(()=>{
              const plan=stockPlan(p,add.cases,add.loose,add.labels);
              if (!plan.units && !plan.labels) throw new Error('Enter stock or a label count.');
              ask({title:'Review stock and labels',body:planText(p,plan,p.stock),ok:'Confirm',onOk:()=>{
                if (plan.units) addStock(p,add.cases,add.loose);
                setAdd({...add,cases:'',loose:'',labels:'0'});
                if (plan.labels) U.modal={type:'labels',pid:p.id,initial:plan.labels,format:add.kind};
                else toast('Stock added.','good');
              }});
            })}>Review stock and labels</button>
            ${owner && html`<button class="btn" onClick=${() => setFix(fix ? null : { cases: splitStock(p).cases, loose: splitStock(p).loose, reason: '' })}>Correct the count</button>`}
          </div>${!S.online && html`<p class="hint">Stock entry waits for the connection.</p>`}` : html`<p class="hint">The owner has not given you the right to add stock.</p>`}
          ${fix && html`<div class="inset"><p class="hint">Set the true count. A reason is mandatory, for example damage or a physical count.</p><div class="row wrap end-align">
            <${Field} label=${c.name}><input id="fix-cases" class="inp num short" value=${fix.cases} onInput=${e => setFix(Object.assign({}, fix, { cases: e.target.value }))} /><//>
            <${Field} label=${'Loose ' + u.short}><input id="fix-loose" class="inp num short" value=${fix.loose} onInput=${e => setFix(Object.assign({}, fix, { loose: e.target.value }))} /><//>
            <${Field} label="Reason" cls="grow"><input id="fix-reason" class="inp" value=${fix.reason} onInput=${e => setFix(Object.assign({}, fix, { reason: e.target.value }))} /><//>
            <button class="btn primary" onClick=${() => act(() => { correctStock(p, fix.cases, fix.loose, fix.reason); setFix(null); toast('Count corrected and logged.', 'good'); })}>Save correction</button></div></div>`}
        </div>`}

        <div><h3>Stock history</h3><table class="data compact"><tbody>${hist.map(e => html`<tr key=${e.id}><td class="muted">${fmtDT(e.at)}</td><td>${KIND[e.kind] || e.kind}${e.note && e.kind !== 'opening' && e.kind !== 'add' ? ' · ' + e.note : ''}</td><td>${user(e.by).name}</td><td class=${'r num ' + (e.qty < 0 ? '' : 'good-text')}>${e.qty > 0 ? '+' : '−'}${stockLabel(p, Math.abs(e.qty))}</td></tr>`)}</tbody></table></div>
      </div>

      <div class="stack">
        <div class="codebox"><${Barcode} value=${p.code} h=${46} /><${QR} value=${p.code} size=${96} /><div class="mono">${p.code}</div><p class="hint">Both codes hold the same serial number and no price.</p></div>
        <button class="btn" disabled=${p.deleted} onClick=${() => openModal('labels', { pid: p.id })}>Reprint labels</button>
        ${owner && !p.deleted && html`<button class="btn" onClick=${() => ask({ title: 'Make a new code for this product?', body: 'The old code stops immediately. Every old label of ' + p.name + ' then shows an error at the scanner. Use Reprint for a lost or damaged label.', ok: 'Re-generate the code', danger: true, onOk: () => { regenCode(p); toast('New code made. Print new labels.', 'good'); } })}>Re-generate code</button>`}
        ${!p.deleted && html`<button class="btn" disabled=${!can('markOOS')} title=${can('markOOS') ? '' : 'The owner has not given you this right'} onClick=${() => act(() => { p.manualOOS = !p.manualOOS; log('product.oos', p.name + (p.manualOOS ? ' marked out of stock by hand' : ': manual out-of-stock switch turned off')); })}>${p.manualOOS ? 'Turn off the out-of-stock switch' : 'Mark out of stock'}</button>`}
        ${owner && !p.deleted && html`<button class="btn" onClick=${() => openModal('edit-product', { pid: p.id })}>Edit product details</button>`}
        ${owner && (p.deleted ? html`<button class="btn primary" onClick=${() => act(() => { p.deleted = false; log('product.restore', p.name + ' restored with its stock count and history'); toast('Product restored.', 'good'); })}>Restore product</button>`
          : html`<button class="btn danger-outline" onClick=${() => ask({ title: 'Remove this product?', body: p.name + ' disappears from billing and search. Old bills and reports keep it. You can restore it with its stock and history.', ok: 'Remove the product', danger: true, onOk: () => { p.deleted = true; log('product.delete', p.name + ' removed from billing and search'); } })}>Soft delete</button>`)}
        ${(p.oldCodes || []).length > 0 && html`<p class="hint">Stopped codes: ${p.oldCodes.join(', ')}</p>`}
      </div>
    </div>
  <//>`;
}

function LabelInputs({f,setF}) {
  return html`<${Field} label="Stickers to print"><input class="inp num short" id="pf-labels" inputmode="numeric" value=${f.labels} onInput=${e=>setF({...f,labels:e.target.value})} /><//>
    <${Field} label="Label format"><select class="inp" id="pf-format" value=${f.kind} onChange=${e=>setF({...f,kind:e.target.value})}>
      <option value="barcode">Barcode</option><option value="qr">QR code</option><option value="both">Both together</option>
    </select><//>`;
}
function planText(p,plan,stock) {
  const u=unit(p.unitId).short;
  return p.name+' · Prepare '+plan.labels+' sticker(s) for printing. Add '+fmtQty(plan.units)+' '+u+' to inventory. New balance '+fmtQty(round2(stock+plan.units))+' '+u+'.';
}
function LabelsModal({ pid, initial, format }) {
  const p = prod(pid); const [kind,setKind]=useState(format || 'barcode'), [n,setN]=useState(String(initial || 12));
  let count=0;
  try { count=stockPlan(p,0,0,n).labels; } catch(e) { /* invalid count disables print */ }
  return html`<${Modal} title="Print labels" sub=${p.name+' · '+p.code+' · Printing never changes stock.'} wide=${true}
    footer=${html`<span class="hint grow">${count ? count+' sticker(s) ready. Preview shows '+Math.min(12,count)+'.' : 'Choose 1 to 500 labels.'}</span>
      <button class="btn" onClick=${closeModal}>Done</button>${count>0 && html`<${PrintBtn} sel="#label-sheet" filename=${'labels-'+p.serial+'.html'} primary=${true} />`}`}>
    <div class="row wrap end-align">
      <${Field} label="Code on the label"><div class="seg">${[['barcode','Barcode'],['qr','QR code'],['both','Both together']].map(([k,t])=>html`<button key=${k} class=${kind===k?'on':''} onClick=${()=>setKind(k)}>${t}</button>`)}</div><//>
      <${Field} label="Number of labels"><input id="label-count" class="inp num short" inputmode="numeric" value=${n} onInput=${e=>setN(e.target.value)} /><//>
    </div>
    <div class="paper label-paper" id="label-sheet"><div class="label-sheet">${Array.from({length:count}).map((_,i)=>html`<${LabelCard} key=${i} p=${p} kind=${kind} />`)}</div></div>
  <//>`;
}

/* ---------- stock alerts: the owner and every staff member see these ---------- */
const alertProducts = () => S.products.filter(p => !p.deleted && ['low', 'oos'].includes(pStatus(p).k));
function StockAlertsModal({ seen }) {
  const list = alertProducts(), isNew = p => S.alerts.some(a => a.pid === p.id && a.at > (seen || 0));
  return html`<${Modal} title="Stock alerts" sub="The owner and every staff member see these. A product shows here when its stock reaches its alert level, or runs out. The owner sets the level for each product." wide=${true}>
    <div class="tablewrap"><table class="data click"><thead><tr><th>Product</th><th>Stock now</th><th>Alert level</th><th>Status</th><th>Last alert</th></tr></thead>
      <tbody>${list.length === 0 && html`<tr><td colspan="5"><${Empty}>No product is at its alert level.<//></td></tr>`}
        ${list.map(p => { const st = pStatus(p), al = S.alerts.filter(a => a.pid === p.id).slice(-1)[0]; return html`<tr key=${p.id} tabindex="0" onClick=${() => openModal('product', { pid: p.id })} onKeyDown=${e => { if (e.key === 'Enter') openModal('product', { pid: p.id }); }}>
          <td><b>${p.name}</b>${isNew(p) && html` <${Pill} c="warn">New<//>`}<div class="muted small"><span class="mono">${p.serial}</span> · ${cont(p.contId).name} of ${p.per} ${unit(p.unitId).short}</div></td>
          <td class="num"><b>${stockLabel(p)}</b></td><td class="num">${p.low ? stockLabel(p, p.low) : 'Not set'}</td><td><${Pill} c=${st.c}>${st.t}<//></td><td class="muted">${al ? ago(al.at) : ''}</td></tr>`; })}</tbody></table></div>
    <p class="hint">${can('addStock') ? 'Open a product to add stock.' : 'Tell the owner or a staff member who can add stock.'}</p>
  <//>`;
}

/* ---------- product form: new product and owner edit ---------- */
const blankProduct = () => ({ labels:'1', kind:'barcode', name: '', catId: '', gst: '', unitId: '', contId: '', per: '', low: '', cases: '', loose: '', pc: { orig: '', mid: '', base: '' }, pl: { orig: '', mid: '', base: '' } });
function ProductFields({ f, setF, edit, lockUnit }) {
  const up = (k, v) => setF(Object.assign({}, f, { [k]: v })), upP = (g, k, v) => setF(Object.assign({}, f, { [g]: Object.assign({}, f[g], { [k]: v }) }));
  const u = f.unitId ? unit(f.unitId) : null, c = f.contId ? cont(f.contId) : null;
  return html`<div class="stack">
    <section class="card"><h3>Product</h3><div class="grid3">
      <${Field} label="Product name" cls="span2"><input id="pf-name" class="inp" value=${f.name} onInput=${e => up('name', e.target.value)} /><//>
      <${Field} label="Category"><select id="pf-cat" class="inp" value=${f.catId} onChange=${e => up('catId', e.target.value)}><option value="">Select</option>${S.categories.filter(x => x.active || x.id === f.catId).map(x => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select><//>
      <${Field} label="GST rate (optional)" hint="Leave blank to exclude this product from GST reports. Select 0% to report it at zero."><select id="pf-gst" class="inp" value=${String(f.gst)} onChange=${e => up('gst', e.target.value)}><option value="">Not set</option>${S.gstRates.map(r => html`<option key=${r} value=${String(r)}>${r}%</option>`)}</select><//>
      <${Field} label="Serial number" hint="The system generates it. It is unique."><input class="inp mono" disabled value=${edit ? edit.serial : 'SN' + pad((S.counters.serial || 100) + 1, 6)} /><//>
    </div></section>
    <section class=${'card ' + (!f.unitId || !f.contId ? 'attention' : '')}><h3>Unit assignment <span class="req">mandatory before a code is generated</span></h3><div class="grid3">
      <${Group} label="Unit (the lowest unit for billing and stock)" hint=${u ? (u.decimals ? u.name + ' takes decimals.' : u.name + ' takes whole numbers only.') : 'Pick a unit from the list, or create a new one.'}><${UnitPicker} id="pf-unit" disabled=${lockUnit} value=${f.unitId} onChange=${v => up('unitId', v)} /><//>
      <${Group} label="Container type (the higher unit)" hint=${c ? '' : 'Pick a container type, or create a new one.'}><${ContainerPicker} id="pf-cont" value=${f.contId} onChange=${v => up('contId', v)} /><//>
      <${Field} label=${'Units in one container' + (u && c ? ' (' + u.short + ' in one ' + c.name + ')' : '')}><input id="pf-per" class="inp num" inputmode="decimal" value=${f.per} onInput=${e => up('per', e.target.value)} /><//>
    </div>${edit && lockUnit === false && productBilled(edit) && html`<p class="hint warn-text">This product is on bills already. A unit change goes into the audit log.</p>`}</section>
    <section class="card"><h3>Prices</h3>
      <p class="hint">Prices include GST when a rate is set. Each scan starts at the original price. The base price is the floor: no bill can go below it. The mid price is between the two.</p>
      <table class="data compact prices"><thead><tr><th></th><th>Original (₹)</th><th>Mid (₹)</th><th>Base (₹)</th></tr></thead><tbody>
        ${[['pc', 'Per ' + (c ? c.name : 'container')], ['pl', 'Per ' + (u ? u.short : 'loose unit')]].map(([g, t]) => html`<tr key=${g}><td>${t}</td>${['orig', 'mid', 'base'].map(k => html`<td key=${k} data-price=${{ orig: 'Original (₹)', mid: 'Mid (₹)', base: 'Base (₹)' }[k]}><input id=${'pf-' + g + '-' + k} class="inp num" inputmode="decimal" aria-label=${t + ' ' + k} value=${f[g][k]} onInput=${e => upP(g, k, e.target.value)} /></td>`)}</tr>`)}
      </tbody></table></section>
    <section class="card"><h3>${edit ? 'Alert level' : 'Opening stock'}</h3><div class="grid3">
      ${!edit && html`<${Field} label=${c ? c.name : 'Containers'}><input id="pf-cases" class="inp num" inputmode="numeric" placeholder="0" value=${f.cases} onInput=${e => up('cases', e.target.value)} /><//>`}
      ${!edit && html`<${Field} label=${'Loose ' + (u ? u.short : 'units')}><input id="pf-loose" class="inp num" inputmode="decimal" placeholder="0" value=${f.loose} onInput=${e => up('loose', e.target.value)} /><//>`}
      ${!edit && html`<${LabelInputs} f=${f} setF=${setF} />`}
      <${Field} label=${'Stock alert level' + (u ? ' (' + u.short + ')' : '')} hint="The owner and staff get a stock alert when the stock reaches this level."><input id="pf-low" class="inp num" inputmode="decimal" placeholder="None" value=${f.low} onInput=${e => up('low', e.target.value)} /><//>
    </div>${!edit && html`<p class="hint">Inventory and stickers are independent. Enter 0 for either quantity. Use Reprint labels on an existing product for replacements.</p>`}</section>
  </div>`;
}
const formToProduct = f => ({ name: f.name, catId: f.catId, gst: productRate(f.gst), unitId: f.unitId, contId: f.contId, per: parseFloat(f.per), low: f.low, cases: f.cases, loose: f.loose,
  prices: { case: { orig: toPaise(f.pc.orig), mid: toPaise(f.pc.mid), base: toPaise(f.pc.base) }, loose: { orig: toPaise(f.pl.orig), mid: toPaise(f.pl.mid), base: toPaise(f.pl.base) } } });

function NewProductView() {
  const [f, setF] = useState(blankProduct()); const [made, setMade] = useState(null);
  if (!can('createProduct')) return html`<${Empty}>The owner has not given you the right to create products. Ask the owner to change your rights in Staff.<//>`;
  if (made && prod(made)) { const p = prod(made); return html`<div class="stack narrow"><section class="card"><div class="banner good"><div><b>Product created.</b> ${p.name} is in the product list with ${stockLabel(p)}. Staff can add it to the next bill with a scan or a search.</div></div>
    <div class="row wrap"><div class="codebox"><${Barcode} value=${p.code} h=${46} /><div class="mono">${p.code}</div></div><div class="codebox"><${QR} value=${p.code} size=${110} /><div class="mono">${p.code}</div></div></div>
    <div class="row wrap"><button class="btn primary" onClick=${() => openModal('labels', { pid: p.id })}>Print labels</button><button class="btn" onClick=${() => { setF(blankProduct()); setMade(null); }}>Create another product</button><button class="btn" onClick=${() => go('products')}>Go to the product list</button></div></section></div>`; }
  const ready = !!f.unitId && !!f.contId;
  return html`<div class="stack narrow">
    ${!S.online && html`<div class="banner warn"><div><b>No connection.</b> Product creation and stock entry wait for the connection.</div></div>`}
    <${ProductFields} f=${f} setF=${setF} />
    <div class="row end generate"><span class="hint grow">${ready ? 'The barcode and the QR code will hold the same serial number. They hold no price.' : 'Assign a unit and a container type first. The system generates no code without them.'}</span>
      <button class="btn primary big" id="generate-btn" disabled=${!ready || !S.online} onClick=${() => act(() => { const data=formToProduct(f); validateProduct(data);
        const plan=stockPlan(data,f.cases,f.loose,f.labels);
        ask({title:'Confirm product generation',body:planText(data,plan,0),ok:'Confirm & Generate',onOk:()=>{
          const p=createProduct(data); setMade(p.id);
          if (plan.labels) U.modal={type:'labels',pid:p.id,initial:plan.labels,format:f.kind};
          toast('Product created. '+plan.labels+' sticker(s) requested.','good');
        }}); })}>Review and generate</button></div>
  </div>`;
}

function EditProductModal({ pid }) {
  const p = prod(pid);
  const [f, setF] = useState(() => ({ name: p.name, catId: p.catId, gst: p.gst == null ? '' : p.gst, unitId: p.unitId, contId: p.contId, per: p.per, low: p.low || '', cases: '', loose: '',
    pc: { orig: p.prices.case.orig / 100, mid: p.prices.case.mid / 100, base: p.prices.case.base / 100 }, pl: { orig: p.prices.loose.orig / 100, mid: p.prices.loose.mid / 100, base: p.prices.loose.base / 100 } }));
  const saveIt = () => act(() => {
    const n = formToProduct(f); validateProduct(n);
    if (n.unitId !== p.unitId) log('product.unit', p.name + ': unit changed from ' + unit(p.unitId).name + ' to ' + unit(n.unitId).name + (productBilled(p) ? ' after the first bill' : ''));
    Object.assign(p, { name: n.name.trim(), catId: n.catId, gst: n.gst, unitId: n.unitId, contId: n.contId, per: n.per, low: Number(n.low) || 0, prices: n.prices });
    log('product.edit', p.name + ' (' + p.serial + ') details changed'); U.modal = { type: 'product', pid: p.id }; toast('Product saved.', 'good');
  });
  return html`<${Modal} title="Edit product" sub=${p.serial} wide=${true} footer=${html`<button class="btn" onClick=${() => openModal('product', { pid })}>Go back</button><button class="btn primary" onClick=${saveIt}>Save product</button>`}>
    <${ProductFields} f=${f} setF=${setF} edit=${p} lockUnit=${false} /><//>`;
}
