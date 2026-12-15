'use strict';
/* Shared interface pieces: dialogs, inputs, codes, the printed bill, export, charts. */

const Pill = ({ c, children }) => html`<span class=${'pill ' + (c || 'muted')}>${children}</span>`;
const Field = ({ label, hint, children, cls }) => html`<label class=${'field ' + (cls || '')}><span class="lab">${label}</span>${children}${hint && html`<span class="hint">${hint}</span>`}</label>`;
const Group = ({ label, hint, children, cls }) => html`<div class=${'field ' + (cls || '')}><span class="lab">${label}</span>${children}${hint && html`<span class="hint">${hint}</span>`}</div>`;
const Empty = ({ children }) => html`<div class="empty">${children}</div>`;

function NumInput({ value, onCommit, cls, id, disabled, placeholder, label }) {
  const [t, setT] = useState(null);
  const shown = t !== null ? t : (value === '' || value == null ? '' : String(value));
  return html`<input id=${id} class=${cls || 'inp num'} type="text" inputmode="decimal" autocomplete="off" disabled=${disabled} placeholder=${placeholder} aria-label=${label} value=${shown}
    onInput=${e => setT(e.target.value)} onFocus=${e => e.target.select()}
    onBlur=${() => { if (t !== null) { const v = t; setT(null); onCommit(v); } }}
    onKeyDown=${e => { if (e.key === 'Enter') e.target.blur(); }} />`;
}

function Modal({ title, sub, wide, children, footer }) {
  return html`<div class="scrim" onMouseDown=${e => { if (e.target === e.currentTarget) closeModal(); }}>
    <div class=${'modal ' + (wide ? 'wide' : '')} role="dialog" aria-modal="true" aria-label=${title}>
      <div class="modal-head"><div><h2>${title}</h2>${sub && html`<p class="sub">${sub}</p>`}</div><button class="btn ghost" onClick=${closeModal} aria-label="Close">Close</button></div>
      <div class="modal-body">${children}</div>
      ${footer && html`<div class="modal-foot">${footer}</div>`}
    </div></div>`;
}

function ConfirmHost() {
  const c = U.confirm; const [r, setR] = useState('');
  if (!c) return null;
  const close = () => { U.confirm = null; setR(''); rerender(); };
  const ok = () => { if (c.reason && !r.trim()) { toast('Enter the ' + c.reason.toLowerCase() + '.', 'bad'); return; } const rr = r; U.confirm = null; setR(''); act(() => c.onOk(rr)); };
  return html`<div class="scrim top" onMouseDown=${e => { if (e.target === e.currentTarget) close(); }}>
    <div class="modal small" role="alertdialog" aria-modal="true" aria-label=${c.title}>
      <div class="modal-body"><h2>${c.title}</h2>${c.body && html`<p class="sub">${c.body}</p>`}
        ${c.reason && html`<${Field} label=${c.reason}><input id="confirm-reason" class="inp" value=${r} onInput=${e => setR(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') ok(); }} /><//>`}
      </div>
      <div class="modal-foot"><button class="btn" onClick=${close}>${c.cancel || 'Go back'}</button><button class=${'btn ' + (c.danger ? 'danger' : 'primary')} onClick=${ok}>${c.ok}</button></div>
    </div></div>`;
}
const Toasts = () => html`<div class="toasts" role="status" aria-live="polite">${U.toasts.map(t => html`<div key=${t.id} class=${'toast ' + t.kind}>${t.msg}</div>`)}</div>`;

/* ---------- barcode, QR, labels ---------- */
function Barcode({ value, h }) {
  const ref = useRef(null);
  htmPreact.useLayoutEffect(() => { try { JsBarcode(ref.current, value, { format: 'CODE128', height: h || 40, width: 1.5, margin: 4, fontSize: 12, displayValue: false }); } catch (e) { /* library missing */ } }, [value, h]);
  return html`<svg ref=${ref} class="barcode" role="img" aria-label=${'Barcode ' + value}></svg>`;
}
function QR({ value, size }) {
  let svg = '';
  try { const q = qrcode(0, 'M'); q.addData(value); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { /* library missing */ }
  return html`<div class="qr" style=${'width:' + (size || 92) + 'px;height:' + (size || 92) + 'px'} role="img" aria-label=${'QR code ' + value} dangerouslySetInnerHTML=${{ __html: svg }}></div>`;
}
function LabelCard({ p, kind }) {
  return html`<div class="label-card">
    <div class="label-name">${p.name}</div>
    <div class="label-codes">${kind !== 'qr' && html`<${Barcode} value=${p.code} />`}${kind !== 'barcode' && html`<${QR} value=${p.code} size=${kind === 'qr' ? 84 : 64} />`}</div>
    <div class="label-foot"><span class="mono">${p.serial}</span><b>${p.per} ${unit(p.unitId).short} / ${cont(p.contId).name}</b></div>
    <div class="label-foot"><span>Regular price / ${unit(p.unitId).short}</span><b>${rs(p.prices.loose.orig)}</b></div>
  </div>`;
}

/* ---------- export, print ---------- */
let _dl = null;
(async () => { try { if (window.claude && window.claude.use) { _dl = await window.claude.use('downloads'); rerender(); } } catch (e) { /* stays null */ } })();
const topWindow = (() => { try { return window.self === window.top; } catch (e) { return false; } })();
const canSave = () => !!_dl || topWindow;
async function saveFile(filename, data, type) {
  if (_dl) { try { await _dl.save({ filename, data }); toast('Saved ' + filename + '.', 'good'); } catch (e) { if (!e || e.code !== 'declined') toast('The file could not be saved here.', 'bad'); } return; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); toast('Downloaded ' + filename + '.', 'good'); } catch (e) { toast('The file could not be saved here.', 'bad'); }
}
/* A typed name such as "=HYPERLINK(...)" must reach Excel as text, not as a formula. Plain numbers, negative ones too, stay numbers. */
function exportCell(c) {
  const s = String(c == null ? '' : c);
  return /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
}
function exportRows(name, header, rows) {
  const csv = '﻿' + [header].concat(rows).map(r => r.map(c => { const s = exportCell(c); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  if (canSave()) return saveFile(name + '.csv', csv, 'text/csv');
  const tsv = [header].concat(rows).map(r => r.map(c => exportCell(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
  try { navigator.clipboard.writeText(tsv).then(() => toast('Copied. Paste it into Excel.', 'good'), () => toast('Copy was blocked by the browser.', 'bad')); } catch (e) { toast('Copy was blocked by the browser.', 'bad'); }
}
const ExportBtn = ({ name, header, rows }) => html`<button class="btn" onClick=${() => exportRows(name, header, rows)}>${canSave() ? 'Export to Excel' : 'Copy for Excel'}</button>`;
function printNode(sel, filename) {
  if (sel !== '#label-sheet' && !isOwner()) throw new Error('Only the owner can print invoices.');
  if (topWindow) { try { document.body.classList.add('printing'); window.print(); } finally { setTimeout(() => document.body.classList.remove('printing'), 500); } return; }
  const n = document.querySelector(sel); if (!n) return;
  const css = '.paper{font:13px/1.45 system-ui,sans-serif;color:#111;max-width:780px;margin:24px auto}table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #ccc;text-align:left;vertical-align:top}.r{text-align:right}.paper-head{display:flex;justify-content:space-between;gap:16px}.paper h1{font-size:20px;margin:0}.muted{color:#555}.sum{margin-left:auto;max-width:300px}.sum div{display:flex;justify-content:space-between}.grand{font-weight:700;font-size:15px;border-top:2px solid #111;padding-top:4px}.stamp{color:#b00;font-weight:700}.label-sheet{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.label-card{border:1px dashed #999;padding:8px;font:12px system-ui}';
  saveFile(filename, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + filename + '</title><style>' + css + '</style></head><body>' + n.outerHTML + '</body></html>', 'text/html');
}
const PrintBtn = ({ sel, filename, primary }) => canSave() ? html`<button class=${'btn ' + (primary ? 'primary' : '')} onClick=${() => printNode(sel, filename)}>${topWindow ? 'Print' : 'Save to print'}</button>` : html`<span class="hint">Printing is switched off in this preview frame.</span>`;

/* ---------- pick a unit or a container type, or create a new one on the spot ---------- */
function UnitPicker({ id, value, onChange, disabled }) {
  const [n, setN] = useState(null);
  const make = () => act(() => { const u = createUnit(n.name, n.short, n.decimals); setN(null); onChange(u.id); toast('Unit ' + u.name + ' created.', 'good'); });
  return html`<div class="picker"><select id=${id} class="inp" aria-label="Unit" disabled=${disabled} value=${n ? '__new' : value} onChange=${e => { if (e.target.value === '__new') setN({ name: '', short: '', decimals: false }); else { setN(null); onChange(e.target.value); } }}>
      <option value="">Select a unit</option>${S.units.filter(x => x.active || x.id === value).map(x => html`<option key=${x.id} value=${x.id}>${x.name} (${x.short})</option>`)}<option value="__new">+ Create a new unit</option></select>
    ${n && html`<div class="inset"><div class="grid2">
        <${Field} label="New unit name"><input id=${id + '-new-name'} class="inp" placeholder="For example Dozen" value=${n.name} onInput=${e => setN(Object.assign({}, n, { name: e.target.value }))} /><//>
        <${Field} label="Short form"><input id=${id + '-new-short'} class="inp" placeholder="For example dz" value=${n.short} onInput=${e => setN(Object.assign({}, n, { short: e.target.value }))} /><//></div>
      <label class="check"><input id=${id + '-new-dec'} type="checkbox" checked=${n.decimals} onChange=${e => setN(Object.assign({}, n, { decimals: e.target.checked }))} /> Decimals permitted, for example 2.5 kg. Leave it off for whole numbers only.</label>
      <div class="row end"><button class="btn small" onClick=${() => setN(null)}>Discard</button><button class="btn small primary" onClick=${make}>Create the unit</button></div></div>`}</div>`;
}
function ContainerPicker({ id, value, onChange }) {
  const [n, setN] = useState(null);
  const make = () => act(() => { const c = createContainer(n.name, n.print); setN(null); onChange(c.id); toast('Container type ' + c.name + ' created.', 'good'); });
  return html`<div class="picker"><select id=${id} class="inp" aria-label="Container type" value=${n ? '__new' : value} onChange=${e => { if (e.target.value === '__new') setN({ name: '', print: '' }); else { setN(null); onChange(e.target.value); } }}>
      <option value="">Select a container type</option>${S.containers.filter(x => x.active || x.id === value).map(x => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}<option value="__new">+ Create a new container type</option></select>
    ${n && html`<div class="inset"><div class="grid2">
        <${Field} label="New container type"><input id=${id + '-new-name'} class="inp" placeholder="For example Box" value=${n.name} onInput=${e => setN(Object.assign({}, n, { name: e.target.value }))} /><//>
        <${Field} label="Full words for the print"><input id=${id + '-new-print'} class="inp" placeholder="For example Box" value=${n.print} onInput=${e => setN(Object.assign({}, n, { print: e.target.value }))} /><//></div>
      <div class="row end"><button class="btn small" onClick=${() => setN(null)}>Discard</button><button class="btn small primary" onClick=${make}>Create the container type</button></div></div>`}</div>`;
}

/* ---------- the printed bill: item (pieces per container), quantity, rate, discount, amount ---------- */
function Invoice({ bill }) {
  const b = bill, t = billTotals(b), sh = S.shop, fmt = sh.billFormat, thermal = fmt === 'Thermal';
  const pm = id => (S.paymentModes.find(m => m.id === id) || { name: id }).name;
  const packs = Object.entries(b.packing || {}).filter(([, n]) => n > 0).map(([id, n]) => n + ' ' + (cont(id).print || cont(id).name)).join(', ');
  const old = b.replaces ? billById(b.replaces) : null, numbered = !!b.no;
  return html`<div class=${'paper fmt-' + fmt.toLowerCase()} id="bill-paper">
    <div class="paper-head">
      <div><h1>${sh.name}</h1><div class="muted">${sh.address}</div><div class="muted">Phone ${sh.phone} · GSTIN <span class="mono">${sh.gstin}</span></div></div>
      <div class="r"><div class="doc-kind">${numbered ? 'Invoice' : 'Draft bill'}</div>
        <div class="mono"><b>${b.no || 'Not numbered yet'}</b></div><div class="muted">${fmtDT(b.completedAt || b.createdAt)}</div><div class="muted">Prepared by ${user(b.by).name}${b.paidBy && ' · Payment by '+user(b.paidBy).name}</div>
        ${b.status === 'cancelled' && html`<div class="stamp">CANCELLED</div>`}${(b.status === 'unpaid' || (numbered && b.editing)) && html`<div class="stamp">UNPAID</div>`}</div>
    </div>
    <div class="paper-cust"><b>${b.customer.name || 'Customer'}</b> · ${b.customer.phone}${b.customer.business && html`<span> · GSTIN <span class="mono">${b.customer.gstin}</span></span>`}
      ${b.customer.address && html`<div class="muted">${b.customer.address}</div>`}</div>
    <div class="tablewrap"><table class="paper-table">
      <thead><tr><th>#</th><th>Item</th><th class="r">Quantity</th>${!thermal && html`<th class="r">Rate</th>`}${!thermal && html`<th class="r">Total discount</th>`}<th class="r">Amount</th></tr></thead>
      <tbody>${b.lines.map((l, i) => { const a = lineAmount(l), d = Math.round(l.qty * (l.orig - l.price)) + (l.ownerOff || 0); return html`<tr key=${l.id}><td>${i + 1}</td>
        <td>${l.name}${!l.custom && html` <span class="muted">(${l.per} ${l.unit} per ${l.cont})</span>`}${l.warehouse>0 && html`<div><b>Warehouse stock · ${fmtQty(l.warehouse)} ${saleUnit(l)}</b> · Shop ${fmtQty(l.qty-l.warehouse)} ${saleUnit(l)}</div>`}${thermal && html`<div class="muted">Rate ${rs(l.orig)}${d > 0 ? ', discount ' + rs(d) : ''}</div>`}</td>
        <td class="r">${fmtQty(l.qty)} ${l.mode === 'case' ? l.cont : l.unit}</td>${!thermal && html`<td class="r">${rs(l.orig)}</td>`}${!thermal && html`<td class="r">${d > 0 ? rs(d) : '–'}</td>`}<td class="r">${rs(a)}</td></tr>`; })}</tbody>
    </table></div>
    <div class="paper-bottom">
      <div class="paper-notes">
        ${b.lines.some(l=>l.warehouse) && html`<b>Warehouse release · ${b.status==='completed'?'Paid, check dispatch register':'Do not release'}</b>`}
        <div><b>Packing:</b> ${packs || 'not entered'}</div>
        ${b.payments.length > 0 && html`<div><b>Paid:</b> ${b.payments.map(p => pm(p.mode) + ' ' + rs(p.amount)).join(', ')}</div>`}
        ${b.status === 'unpaid' && html`<div><b>Not paid.</b> Amount due ${rs(t.total)}.</div>`}
        ${old && html`<div class="muted">Replaces cancelled bill ${old.no}.</div>`}
        ${b.status === 'cancelled' && html`<div class="stamp">Cancelled on ${fmtD(b.cancelledAt)}: ${b.cancelReason}</div>`}
      </div>
      <div class="sum">
        ${(t.discount > 0 || b.ownerOff>0) && html`<div><span>Amount at rate</span><span>${rs(t.goods + t.discount + (b.ownerOff || 0))}</span></div>`}
        ${t.discount > 0 && html`<div><span>Product discounts</span><span>−${rs(t.discount)}</span></div>`}
        ${b.ownerOff>0 && html`<div><span>Owner discount</span><span>−${rs(b.ownerOff)}</span></div>`}
        ${b.labour > 0 && html`<div><span>Labour</span><span>${rs(b.labour)}</span></div>`}
        ${b.transport > 0 && html`<div><span>Transport</span><span>${rs(b.transport)}</span></div>`}
        <div class="grand"><span>Total</span><span>${rs(t.total)}</span></div>
      </div>
    </div>
    <div class="paper-foot muted">${sh.footer}</div>
  </div>`;
}

/* ---------- a small bar chart (one series, one axis) ---------- */
function BarChart({ data, fmt, height }) {
  const [hi, setHi] = useState(-1);
  const W = 720, H = height || 200, L = 58, B = 24, T = 10, R = 8, n = data.length || 1;
  const max = Math.max(1, ...data.map(d => d.value));
  const mag = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / mag * 2) / 2 * mag;
  const y = v => T + (H - T - B) * (1 - v / top), bw = (W - L - R) / n, every = Math.ceil(n / 10);
  const d = hi >= 0 ? data[hi] : null;
  return html`<div class="chart" onMouseLeave=${() => setHi(-1)}>
    <svg viewBox=${'0 0 ' + W + ' ' + H} role="img" aria-label="Bar chart">
      ${[0, 0.5, 1].map(f => html`<g key=${f}><line class="grid" x1=${L} x2=${W - R} y1=${y(top * f)} y2=${y(top * f)} /><text class="axis" x=${L - 8} y=${y(top * f) + 4} text-anchor="end">${fmt(top * f)}</text></g>`)}
      ${data.map((p, i) => { const h = Math.max(p.value > 0 ? 2 : 0, H - B - y(p.value)), x = L + i * bw + Math.min(2, bw * 0.12), w = Math.max(2, bw - Math.min(4, bw * 0.24)), rr = Math.min(4, w / 2, h);
        return html`<g key=${i} onMouseEnter=${() => setHi(i)} onFocus=${() => setHi(i)} tabindex="0">
          <rect x=${L + i * bw} y=${T} width=${bw} height=${H - T - B} fill="transparent" />
          <path class=${'bar ' + (hi === i ? 'on' : '')} d=${'M' + x + ' ' + (H - B) + ' V' + (H - B - h + rr) + ' q0 -' + rr + ' ' + rr + ' -' + rr + ' H' + (x + w - rr) + ' q' + rr + ' 0 ' + rr + ' ' + rr + ' V' + (H - B) + ' Z'} />
          ${i % every === 0 && html`<text class="axis" x=${L + i * bw + bw / 2} y=${H - 7} text-anchor="middle">${p.label}</text>`}</g>`; })}
    </svg>
    ${d && html`<div class="tip" style=${'left:' + Math.min(82, Math.max(8, (L + hi * bw + bw / 2) / W * 100)) + '%'}><b>${d.tip || d.label}</b><span>${fmt(d.value)}</span>${d.extra && html`<span class="muted">${d.extra}</span>`}</div>`}
  </div>`;
}
/* horizontal share bars: label, value, width by share of the largest */
function ShareBars({ rows, fmt }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return html`<div class="sharebars">${rows.map(r => html`<div class="sb-row" key=${r.label}><span class="sb-lab">${r.label}</span><span class="sb-track"><span class="sb-fill" style=${'width:' + Math.max(1, r.value / max * 100) + '%'}></span></span><span class="sb-val num">${fmt(r.value)}</span></div>`)}</div>`;
}
