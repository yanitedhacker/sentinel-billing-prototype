'use strict';
/* Sentinel prototype: data model, seed data and business rules.
   Everything a real server would decide (prices, tax, stock, rights) is decided here. */
const { html, render, useState, useEffect, useRef } = htmPreact;

const LS_KEY = 'sentinel-demo-v1';
const DAY = 86400000;
let S = null;                       // saved data
const U = { route: 'dashboard', modal: null, confirm: null, toasts: [], userMenu: false };

/* ---------- small helpers ---------- */
let _uid = 0;
const uid = p => p + '_' + Date.now().toString(36) + (++_uid).toString(36) + Math.random().toString(36).slice(2, 5);
const rs = n => (n < 0 ? '−' : '') + '₹' + (Math.abs(n) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rs0 = n => (n < 0 ? '−' : '') + '₹' + Math.round(Math.abs(n) / 100).toLocaleString('en-IN');
const toPaise = v => { const n = parseFloat(String(v).replace(/[₹,\s]/g, '')); return isFinite(n) ? Math.round(n * 100) : NaN; };
const round2 = n => Math.round(n * 100) / 100;
const fmtQty = n => Number.isInteger(n) ? String(n) : String(round2(n));
const pad = (n, w) => String(n).padStart(w, '0');
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fmtD = t => new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtT = t => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
const fmtDT = t => fmtD(t) + ', ' + fmtT(t);
const isoD = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); };
const ago = t => { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; return Math.round(h / 24) + ' d ago'; };
const fyOf = t => { const d = new Date(t); const s = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return String(s).slice(2) + '-' + String(s + 1).slice(2); };
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
const RIGHTS = [['createProduct', 'Create products'], ['addStock', 'Add stock'], ['markOOS', 'Mark out of stock'], ['raiseReturn', 'Raise returns and cancellations']];

/* ---------- lookups ---------- */
const unit = id => S.units.find(u => u.id === id) || { name: '?', short: '?', decimals: false };
const cont = id => S.containers.find(c => c.id === id) || { name: '?' };
const cat = id => S.categories.find(c => c.id === id) || { name: '?' };
const user = id => S.users.find(u => u.id === id) || { name: 'Unknown', role: 'staff', rights: {} };
const prod = id => S.products.find(p => p.id === id);
const billById = id => S.bills.find(b => b.id === id);
const me = () => S.currentUserId ? user(S.currentUserId) : null;
const isOwner = () => !!me() && me().role === 'owner';
const ownerUser = () => S.users.find(u => u.role === 'owner');
const can = r => { const m = me(); return !!m && (m.role === 'owner' || !!m.rights[r]); };
const needOnline = what => { if (!S.online) throw new Error('No connection. ' + what + ' waits until the connection returns.'); };

function log(action, detail, by) { S.audit.push({ id: uid('a'), at: Date.now(), by: by || S.currentUserId, action, detail }); }

/* ---------- stock ---------- */
function splitStock(p, qty) { if (qty == null) qty = p.stock; const a = Math.abs(qty); const cases = Math.floor(a / p.per + 1e-9); return { neg: qty < 0, cases, loose: round2(a - cases * p.per) }; }
function stockLabel(p, qty) {
  const s = splitStock(p, qty), u = unit(p.unitId).short, c = cont(p.contId).name;
  if (!s.cases && !s.loose) return '0 ' + u;
  return (s.neg ? '−' : '') + [s.cases ? s.cases + ' ' + c : '', s.loose ? fmtQty(s.loose) + ' ' + u : ''].filter(Boolean).join(' + ');
}
const isOOS = p => p.manualOOS || p.stock <= 0;
function pStatus(p) {
  if (p.deleted) return { k: 'removed', t: 'Removed', c: 'muted' };
  if (p.stock < 0) return { k: 'oos', t: 'Negative stock', c: 'bad' };
  if (p.manualOOS) return { k: 'oos', t: 'Out of stock (manual)', c: 'bad' };
  if (p.stock <= 0) return { k: 'oos', t: 'Out of stock', c: 'bad' };
  if (p.low && p.stock <= p.low) return { k: 'low', t: 'Low stock', c: 'warn' };
  return { k: 'ok', t: 'In stock', c: 'good' };
}
const lineUnits = l => l.mode === 'case' ? l.qty * l.per : l.qty;
const saleUnit = l => l.mode === 'case' ? l.cont : l.unit;
const warehouseUnits = l => round2((l.warehouse || 0) * (l.mode === 'case' ? l.per : 1));
const shopUnits = l => round2(lineUnits(l) - warehouseUnits(l));
function validQty(l,q) {
  if (!Number.isFinite(q) || q <= 0 || round2(q) !== q) throw new Error('Enter a positive quantity with up to two decimals.');
  if ((l.mode === 'case' || !l.decimals) && !Number.isInteger(q)) throw new Error(saleUnit(l) + ' takes whole numbers only.');
}
function checkSplit(b,l,q,w) {
  validQty(l,q); if (w !== 0) validQty(l,w);
  if (w > q) throw new Error('Warehouse quantity cannot exceed the order.');
  const p = prod(l.pid);
  if (!p || p.deleted) throw new Error('Product removed.');
  const free = p.manualOOS ? 0 : Math.max(0,freeFor(p,b,l.id));
  if (round2((q-w) * (l.mode === 'case' ? l.per : 1)) > free) throw new Error('Only ' + stockLabel(p, free) + ' available at the shop. Increase the warehouse quantity.');
}
function allocateStock(b,l,q,w,mode=l.mode) {
  editable(b);
  const changedMode = mode !== l.mode;
  if (changedMode && b.lines.some(x=>x!==l && x.pid===l.pid && x.mode===mode)) throw new Error('Allocate stock on the existing line for this unit.');
  checkSplit(b,{...l,mode},q,w);
  if (w) needOnline('Warehouse approval');
  const changed = q !== l.qty || changedMode;
  if (changedMode) {
    const pr = prod(l.pid).prices[mode];
    Object.assign(l,{mode,price:pr.orig,orig:pr.orig,mid:pr.mid,base:pr.base});
  }
  clearRequests(b,l,'warehouse');
  Object.assign(l, { qty:q, warehouse:w, fulfilment:w ? 'pending' : null });
  if (changed) refreshPrice(b,l);
  if (w) {
    const r = {id:uid('r'), type:'warehouse', billId:b.id, lineId:l.id, name:l.name, mode:l.mode, qty:q, warehouse:w, by:S.currentUserId, status:'pending', at:Date.now()};
    S.requests.push(r); log('warehouse.request', l.name + ' · ' + w + ' ' + saleUnit(l)); beep();
  }
}
function addAllocated(b,p,mode,q,w) {
  editable(b);
  if (b.lines.some(l => l.pid === p.id && l.mode === mode)) throw new Error('Use Dispatch from warehouse on the existing bill line.');
  const l = productLine(p,mode,'manual');
  allocateStock(b,l,q,w); b.lines.push(l); return l;
}
function decideWarehouse(r,ok,qty) {
  const l = requestLine(r), b = billById(r.billId), w = qty == null ? r.warehouse : qty;
  if (ok) { validQty(l,w); checkSplit(b,l,l.qty,w); l.warehouse = w; }
  l.fulfilment = ok ? 'approved' : 'rejected';
  Object.assign(r,{status:l.fulfilment, decidedAt:Date.now(), decidedBy:S.currentUserId, approvedQty:ok ? w : 0});
  log('warehouse.' + r.status, l.name + ' · ' + r.warehouse + ' requested, ' + r.approvedQty + ' approved');
}
function dispatchRows() {
  return S.bills.filter(b => b.status === 'completed' || b.status === 'cancelled').flatMap(b => b.lines.filter(l => l.warehouse && (l.dispatchedAt || b.status === 'completed')).map(l => ({ b,l,units:warehouseUnits(l),at:l.dispatchedAt || b.paidAt })));
}
function dispatch(b,l) {
  ownerOnly();
  if (b.status !== 'completed' || !b.paidAt || b.cancelPending || !b.lines.includes(l) || !l.warehouse || l.fulfilment !== 'approved' || l.dispatchedAt) throw new Error('Only paid, approved warehouse items awaiting dispatch can be released.');
  l.dispatchedAt = Date.now(); l.dispatchedBy = S.currentUserId;
  log('warehouse.dispatch', b.no + ' · ' + l.name + ' × ' + l.warehouse + ' ' + saleUnit(l));
}
function markPosted(b,l) {
  ownerOnly();
  if (!b.lines.includes(l) || !l.dispatchedAt || l.postedAt) throw new Error('Select a dispatched item awaiting a server update.');
  l.postedAt = Date.now(); l.postedBy = S.currentUserId;
  log('warehouse.posted', b.no + ' · ' + l.name + ' manually reconciled');
}
function refreshPrice(b,l) {
  clearRequests(b,l,'price');
  if (l.price < l.orig) {
    l.approval = isOwner() ? 'owner' : 'needed';
    if (S.online && !isOwner()) sendForApproval(b);
  } else l.approval = null;
}
function reserved(pid, exceptBillId) {
  let r = 0;
  for (const b of S.bills) {
    if (b.id === exceptBillId || !['open','hold','waiting','ready'].includes(b.status)) continue;
    const was = b.editing && b._before ? sum(JSON.parse(b._before).lines.filter(l=>l.pid===pid),shopUnits) : 0;
    r += Math.max(was,usedInBill(b,pid));
  }
  return round2(r);
}
const usedInBill = (bill, pid, exceptLineId) => sum(bill.lines.filter(l => l.pid === pid && l.id !== exceptLineId), shopUnits);
const freeFor = (p, bill, exceptLineId) => round2(p.stock - reserved(p.id, bill.id) - usedInBill(bill, p.id, exceptLineId));
function stockMove(p, qty, kind, note) { p.stock = round2(p.stock + qty); S.stockEntries.push({ id: uid('se'), pid: p.id, qty, kind, note: note || '', by: S.currentUserId, at: Date.now() }); }

/* ---------- bills ---------- */
function newBill() {
  return { id: uid('b'), no: null, device: S.deviceId, status: 'open', by: S.currentUserId, assignee: S.currentUserId, createdAt: Date.now(),
    customer: { name: '', phone: '', business: false, gstin: '', address: '', state: S.shop.state }, lines: [], packing: {}, labour: 0, transport: 0, payments: [], offline: false, synced: true, flags: [] };
}
function openBill() {
  let b = S.bills.find(x => x.status === 'open' && x.assignee === S.currentUserId);
  if (!b) { b = newBill(); S.bills.push(b); }
  return b;
}
const invoiced = b => b.status === 'completed' || b.status === 'unpaid';      // has a number; unpaid ones can still be edited
const billHasContent = b => !!b.editing || b.lines.length > 0 || !!b.customer.name || !!b.customer.phone;
function activate(bill) {            // make this bill the one on screen
  if (bill.status === 'ready' && bill.checkout) throw new Error('Payment is in progress.');
  if (bill.checkout || (bill.status !== 'unpaid' && (bill.assignee !== S.currentUserId || !['ready','open','hold'].includes(bill.status))) || ((bill.status === 'unpaid' || bill.editing) && !isOwner())) throw new Error('This bill is locked.');
  const cur = S.bills.find(x => x.status === 'open' && x.assignee === S.currentUserId);
  if (cur && cur.id !== bill.id) { if (billHasContent(cur)) cur.status = 'hold'; else S.bills = S.bills.filter(x => x.id !== cur.id); }
  bill.status = 'open'; bill.assignee = S.currentUserId; bill.decided = false;
}
function startNewBill() {
  const cur = S.bills.find(x => x.status === 'open' && x.assignee === S.currentUserId);
  if (cur) { if (!billHasContent(cur)) return cur; cur.status = 'hold'; log('bill.hold', 'Put a bill for ' + (cur.customer.name || 'a customer') + ' on hold'); }
  const b = newBill(); S.bills.push(b); return b;
}
function findByCode(raw) {
  const code = String(raw).trim().toUpperCase(); if (!code) return {};
  let p = S.products.find(x => x.code.toUpperCase() === code); if (p) return { p };
  p = S.products.find(x => (x.oldCodes || []).some(c => c.toUpperCase() === code)); if (p) return { p, old: true };
  return {};
}
function addLine(bill, p, method, mode, qty) {
  editable(bill);
  if (p.deleted) throw new Error('Product removed. ' + p.name + ' is no longer sold.');
  if (isOOS(p)) throw new Error('Out of stock: ' + p.name);
  const free = freeFor(p, bill);
  if (free <= 0) throw new Error('No more stock of ' + p.name + '. The rest is on this bill or reserved by another active bill.');
  if (!mode) mode = 'loose';            // a new line starts in the loose unit (pieces); staff switch to the container when needed
  if (qty == null) qty = mode === 'case' ? 1 : Math.min(1, free);
  const ex = bill.lines.find(l => l.pid === p.id && l.mode === mode);
  if (ex) { setLineQty(bill, ex, round2(ex.qty + qty)); return ex; }
  const l = productLine(p,mode,method);
  setLineQty(bill, l, qty);
  bill.lines.push(l); return l;
}
function productLine(p,mode,method) {
  const pr = p.prices[mode], u = unit(p.unitId);
  const l = { id: uid('l'), pid: p.id, serial: p.serial, name: p.name, gst: p.gst, unit: u.short, cont: cont(p.contId).name, per: p.per, decimals: !!u.decimals,
    mode, qty: 0, price: pr.orig, orig: pr.orig, mid: pr.mid, base: pr.base, approval: null, method };
  return l;
}
/* An item that is not in the product list. It has no product record and no stock count. It needs no owner approval. */
function addCustomLine(bill, f) {
  editable(bill);
  const name = String(f.name || '').trim();
  if (!name) throw new Error('Enter the item name.');
  const ex = S.products.find(p => !p.deleted && p.name.toLowerCase() === name.toLowerCase());
  if (ex) throw new Error(ex.name + ' is in the product list. Scan it or search it.');
  if (!f.unitId) throw new Error('Select the unit.');
  const u = unit(f.unitId), q = parseFloat(f.qty), price = toPaise(f.price);
  if (!isFinite(q) || q <= 0) throw new Error('Enter a quantity larger than zero.');
  if (!u.decimals && !Number.isInteger(q)) throw new Error(u.name + ' takes whole numbers only.');
  if (!(price > 0)) throw new Error('Enter the rate for one ' + u.short + '.');
  const l = { id: uid('l'), pid: 'custom:' + name.toLowerCase(), custom: true, serial: '', name, gst: null, unit: u.short, cont: '', per: 1, decimals: !!u.decimals,
    mode: 'loose', qty: round2(q), price, orig: price, mid: price, base: price, approval: null, method: 'manual' };
  bill.lines.push(l);
  log('line.unlisted', 'Item not in the product list added to a bill: ' + name + ', ' + fmtQty(l.qty) + ' ' + u.short + ' at ' + rs(price));
  return l;
}
function createUnit(name, short, decimals) {
  name = String(name || '').trim(); if (!name) throw new Error('Enter the unit name.');
  const ex = S.units.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (ex) throw new Error(ex.active ? 'The unit ' + ex.name + ' is in the list already.' : 'The unit ' + ex.name + ' exists but is switched off. The owner can switch it on in Settings.');
  const u = { id: uid('un'), name, short: String(short || '').trim() || name.slice(0, 3).toLowerCase(), decimals: !!decimals, source: isOwner() ? 'Owner' : 'Staff', active: true };
  S.units.push(u); log('settings.units', 'Unit ' + u.name + ' (' + u.short + ') created, ' + (u.decimals ? 'decimals permitted' : 'whole numbers only')); return u;
}
function createContainer(name, print) {
  name = String(name || '').trim(); if (!name) throw new Error('Enter the container type name.');
  const ex = S.containers.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (ex) throw new Error(ex.active ? 'The container type ' + ex.name + ' is in the list already.' : 'The container type ' + ex.name + ' exists but is switched off. The owner can switch it on in Settings.');
  const c = { id: uid('ct'), name, print: String(print || '').trim() || name, source: isOwner() ? 'Owner' : 'Staff', active: true };
  S.containers.push(c); log('settings.containers', 'Container type ' + c.name + ' created'); return c;
}
function setLineQty(bill, l, raw) {
  editable(bill);
  const q = Number(raw); validQty(l,q);
  if (l.custom) { l.qty = q; return; }
  if (l.warehouse) { if (q !== l.qty) allocateStock(bill,l,q,l.warehouse); return; }
  checkSplit(bill,l,q,0);
  if (q !== l.qty) { l.qty = q; refreshPrice(bill,l); }
}
function setLineMode(bill, l, mode) {
  editable(bill);
  const p = prod(l.pid);
  checkSplit(bill,{...l,mode},1,0);
  clearRequests(bill,l); l.warehouse = 0; l.fulfilment = null;
  const pr = p.prices[mode];
  Object.assign(l, { mode, qty: 1, price: pr.orig, orig: pr.orig, mid: pr.mid, base: pr.base, approval: null });
}
function setLinePrice(bill, l, paise) {
  editable(bill);
  if (!Number.isSafeInteger(paise)) throw new Error('Enter a price.');
  if (l.custom) { if (!(paise > 0)) throw new Error('Enter a price above zero.'); l.price = l.orig = l.mid = l.base = paise; l.approval = null; return; }
  if (paise < l.base) throw new Error('Refused. ' + rs(paise) + ' is below the base price ' + rs(l.base) + '.');
  if (paise > l.orig) throw new Error('The price cannot be above the original price ' + rs(l.orig) + '.');
  if (!S.online && paise < l.orig) throw new Error('Connect to request a discount.');
  l.price = paise; refreshPrice(bill,l);
}
const lineAmount = l => Math.round(l.qty * l.price) - (l.ownerOff || 0);
function billTotals(b) {
  const inter = !!b.customer.state && b.customer.state !== S.shop.state;
  let goods = 0, taxable = 0, tax = 0, discount = 0; const by = {};
  for (const l of b.lines) {
    const amt = lineAmount(l);
    goods += amt; discount += Math.round(l.qty * (l.orig - l.price));
    if (l.gst == null) continue;   // no rate entered; an explicit 0% still belongs in the report
    const tv = Math.round(amt * 100 / (100 + l.gst)), t = amt - tv;
    taxable += tv; tax += t;
    const r = by[l.gst] || (by[l.gst] = { rate: l.gst, taxable: 0, tax: 0 }); r.taxable += tv; r.tax += t;
  }
  const charges = (b.labour || 0) + (b.transport || 0), half = Math.floor(tax / 2);
  return { inter, goods, taxable, tax, cgst: inter ? 0 : half, sgst: inter ? 0 : tax - half, igst: inter ? tax : 0, charges, total: goods + charges, discount, rows: Object.values(by) };
}
function gstReport(bills) {
  const by = {}; let missing = 0;
  for (const b of bills) {
    const t = billTotals(b);
    missing += t.goods - t.taxable - t.tax;
    let carry = 0;
    for (const r of t.rows) {
      const o = by[r.rate] || (by[r.rate] = { rate: r.rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 });
      o.taxable += r.taxable;
      if (t.inter) o.igst += r.tax;
      else {
        // Alternate odd paise between rates so the split matches the whole invoice.
        const half = Math.floor((r.tax + carry) / 2);
        carry = (r.tax + carry) % 2;
        o.cgst += half; o.sgst += r.tax - half;
      }
    }
  }
  return { missing, rows: Object.values(by).sort((a, b) => a.rate - b.rate) };
}
const packingText = b => Object.entries(b.packing || {}).filter(([, n]) => n > 0).map(([id, n]) => n + ' ' + cont(id).name).join(' + ');
function billProblems(b) {
  const out = [];
  if (!b.lines.length) out.push('Add at least one line.');
  if (!b.customer.name.trim()) out.push('Enter the customer name.');
  if (!/^\d{10}$/.test(b.customer.phone.replace(/\s/g, ''))) out.push('Enter a 10-digit phone number.');
  if (b.customer.business && !/^[0-9A-Z]{15}$/i.test(b.customer.gstin.trim())) out.push('Enter the 15-character GSTIN of the business customer.');
  if (!Object.values(b.packing || {}).some(n => n > 0)) out.push('Enter the packing details. Select at least one type with a number above zero.');
  return out;
}
function ownerOnly() { if (!isOwner()) throw new Error('Only the owner can do this.'); }
function editable(b) {
  if (!b || b.status !== 'open' || b.assignee !== S.currentUserId || b.checkout || (b.editing && !isOwner())) throw new Error('This bill is locked. Open it for editing first.');
}
function pendingFor(b) { return S.requests.filter(r => r.billId === b.id && r.status === 'pending'); }
function clearRequests(b,l,type) {
  for (const r of pendingFor(b)) if (r.lineId === l.id && (!type || r.type === type)) {
    r.status = 'withdrawn'; r.decidedAt = Date.now(); log(r.type + '.withdraw', l.name + ' · request withdrawn');
  }
}
function removeLine(b,l) {
  editable(b); clearRequests(b,l); b.lines = b.lines.filter(x => x !== l);
}
function sendForApproval(b) {
  editable(b); needOnline('Approval');
  for (const l of b.lines) if (l.approval === 'needed') {
    l.approval = 'pending';
    S.requests.push({ id: uid('r'), type: 'price', billId: b.id, lineId: l.id, pid: l.pid, name: l.name, qty: l.qty, mode: l.mode, unitLabel: saleUnit(l), orig: l.orig, req: l.price, by: S.currentUserId, status: 'pending', at: Date.now() });
    log('price.request', l.name + ' · ' + rs(l.price) + ' × ' + l.qty + ' ' + saleUnit(l)); beep();
  }
}
function requestLine(r) {
  ownerOnly(); needOnline('Approval');
  const b = billById(r.billId), l = b && b.lines.find(x => x.id === r.lineId);
  if (!l || !S.requests.includes(r) || r.status !== 'pending' || r.qty !== l.qty || r.mode !== l.mode) throw new Error('This request has changed. Review the latest bill.');
  return l;
}
function decidePrice(r, ok, revised) {
  const l = requestLine(r), price = ok ? (revised == null ? r.req : revised) : l.orig;
  if (!Number.isInteger(price) || price < l.base || price > l.orig) throw new Error('Choose a price between base ' + rs(l.base) + ' and original ' + rs(l.orig) + '.');
  l.price = price; l.approval = ok ? 'approved' : 'rejected';
  Object.assign(r, { status: ok ? 'approved' : 'rejected', decidedAt: Date.now(), decidedBy: S.currentUserId, finalPrice: price });
  log(ok ? (price === r.req ? 'price.approve' : 'price.revise') : 'price.reject', r.name + ' · ' + user(r.by).name + ' requested ' + rs(r.req) + ', decided ' + rs(price) + ' × ' + r.qty);
}
function withdrawRequest(r) {
  const b = billById(r.billId); editable(b);
  const l = b.lines.find(x => x.id === r.lineId);
  if (l) { clearRequests(b,l,'price'); l.price = l.orig; l.approval = null; }
}
function finishBilling(b) {
  editable(b); readyToInvoice(b);
  b.status = 'ready'; b.readyAt = Date.now(); b.preparedBy = S.currentUserId;
  log('bill.ready', b.customer.name + ' · ' + rs(billTotals(b).total) + ' ready for payment');
}
function reopenBilling(b) {
  if (b.status !== 'ready' || b.checkout || b.assignee !== S.currentUserId || (b.editing && !isOwner())) throw new Error('This bill is locked for payment.');
  activate(b); log('bill.reopen', b.customer.name + ' returned to billing');
}
function beginCheckout(b) {
  ownerOnly();
  if (!['ready','unpaid'].includes(b.status)) throw new Error('Complete billing before payment.');
  readyToInvoice(b); b.checkout = true;
}
function cancelCheckout(b) { ownerOnly(); if (b) delete b.checkout; }
function requirePayment(b) {
  ownerOnly();
  if (!b.checkout || !['ready','unpaid'].includes(b.status)) throw new Error('Open the latest bill for payment.');
}
function finalDiscount(b, mode, text) {
  ownerOnly();
  if (text === '') return 0;
  const total = billTotals(b).total;
  if (!/^\d+(\.\d{0,2})?$/.test(String(text))) throw new Error('Enter a positive amount with up to two decimal places.');
  const off = mode === 'percent' ? Math.round(total * Number(text) / 100) : mode === 'target' ? total - toPaise(text) : toPaise(text);
  checkDiscount(b,off); return off;
}
const margin = l => Math.max(0, Math.round(l.qty * l.price) - Math.round(l.qty * l.base));
const availableDiscount = b => sum(b.lines,margin);
function checkDiscount(b,off) {
  if (!Number.isSafeInteger(off) || off < 0 || off > availableDiscount(b)) throw new Error('The base price floor allows a final discount of up to ' + rs(availableDiscount(b)) + '.');
  if (off && !S.online) throw new Error('Connect before giving a discount.');
}
function applyDiscount(b,off) {
  let room = availableDiscount(b), left = off;
  for (const l of b.lines) {
    const cap = margin(l);
    l.ownerOff = room ? Math.round(left * cap / room) : 0;
    left -= l.ownerOff; room -= cap;
  }
  b.ownerOff = off;
  if (off) log('bill.discount', b.customer.name + ' · additional owner discount ' + rs(off));
}
function holdBill(b) {
  editable(b);
  if (!billHasContent(b)) throw new Error('This bill is empty. There is nothing to hold.');
  if (b.status === 'open') b.status = 'hold';
  log('bill.hold', 'Put a bill for ' + (b.customer.name || 'a customer') + ' on hold');
}
function discardBill(b) {
  editable(b);
  if (b.editing) { revertEdit(b); return; }       // an invoice with a number is never deleted
  S.requests.filter(r => r.billId === b.id && r.status === 'pending').forEach(r => { r.status = 'withdrawn'; r.decidedAt = Date.now(); });
  S.bills = S.bills.filter(x => x.id !== b.id);
  if (billHasContent(b)) log('bill.discard', 'Discarded draft for ' + (b.customer.name || 'a customer') + '. Reserved stock released.');
}
function nextNo(prefix, t) { const fy = fyOf(t || Date.now()), k = prefix + '|' + fy; S.counters[k] = (S.counters[k] || 0) + 1; return prefix + '/' + fy + '/' + pad(S.counters[k], 4); }
/* Stock leaves at the invoice, paid or unpaid. A product that reaches its alert level raises a stock alert for everyone. */
function takeStock(b) {
  for (const l of b.lines) {
    if (l.custom || !shopUnits(l)) continue;
    const p = prod(l.pid), was = pStatus(p).k; stockMove(p, -shopUnits(l), 'sale', b.no);
    const now = pStatus(p).k;
    if (now !== was && (now === 'low' || now === 'oos')) { S.alerts.push({ id: uid('al'), pid: p.id, at: Date.now(), k: now }); toast('Stock alert: ' + p.name + (now === 'oos' ? ' is out of stock.' : ' is down to ' + stockLabel(p) + '.'), 'warn'); }
  }
  b.stockOut = true;
}
function readyToInvoice(b) {
  const pr = billProblems(b); if (pr.length) throw new Error(pr[0]);
  if (pendingFor(b).some(r=>['price','warehouse'].includes(r.type))) throw new Error('Wait for owner approval before completing this bill.');
  for (const l of b.lines) {
    if (l.price < l.base || l.price > l.orig) throw new Error('Check the price of ' + l.name + '.');
    if (l.price < l.orig && !['approved','owner'].includes(l.approval)) throw new Error('The discount needs owner approval.');
    if (l.warehouse && l.fulfilment !== 'approved') throw new Error('Warehouse approval is required for ' + l.name + '.');
    if (!S.online && !b.stockOut && (l.price < l.orig || l.warehouse)) throw new Error('Connect to complete a discounted or warehouse bill.');
    if (!b.stockOut && !l.custom) checkSplit(b,l,l.qty,l.warehouse || 0);
  }
}
function invoice(b) {            // number, date and stock: the same for a paid and an unpaid invoice
  if (!b.no) { b.device = S.deviceId; b.no = nextNo(S.devices.find(d => d.id === S.deviceId).prefix); }
  if (!b.completedAt) b.completedAt = Date.now();
  if (!b.stockOut) takeStock(b);
  b.completedBy = b.completedBy || b.by; b.offline = !!b.offline || !S.online; b.synced = S.online;
}
const finishEdit = b => { delete b.editing; delete b._before; delete b._beforeTotal; };
function completeBill(b, payments, off = 0) {
  requirePayment(b); readyToInvoice(b); checkDiscount(b,off);
  const due = billTotals(b).total - off;
  if (payments.some(p=>!Number.isSafeInteger(p.amount) || p.amount < 0 || !S.paymentModes.some(m=>m.id===p.mode && m.active)) || sum(payments,p=>p.amount) !== due) throw new Error('The amounts must add up to the total of ' + rs(due) + '.');
  applyDiscount(b,off); delete b.checkout;
  const t = billTotals(b);
  if (b.editing) log('bill.edit', b.no + ' edited: ' + rs(b._beforeTotal) + ' to ' + rs(t.total));
  const had = !!b.no;
  invoice(b);
  b.status = 'completed'; b.paidAt = Date.now(); b.paidBy = S.currentUserId; b.payments = payments.filter(p => p.amount > 0);
  finishEdit(b);
  log(had ? 'bill.paid' : 'bill.complete', b.no + ' for ' + b.customer.name + ', ' + rs(t.total) + (had ? ' paid' : '') + (b.offline ? ' (made offline)' : ''));
  return b;
}
function saveUnpaid(b) {
  ownerOnly();
  if (b.checkout) throw new Error('Close payment before saving an unpaid invoice.');
  if (b.status !== 'ready') editable(b);
  readyToInvoice(b);
  const edited = !!b.editing, before = b._beforeTotal;
  delete b.checkout; invoice(b); b.status = 'unpaid'; b.payments = [];
  finishEdit(b);
  const t = billTotals(b).total;
  log(edited ? 'bill.edit' : 'bill.unpaid', edited ? b.no + ' edited: ' + rs(before) + ' to ' + rs(t) : b.no + ' for ' + b.customer.name + ', ' + rs(t) + ', invoiced unpaid');
  return b;
}
function editUnpaid(b) {
  ownerOnly(); if (b.checkout) throw new Error('Close payment before editing.');
  if (b.status !== 'unpaid') throw new Error('Only an unpaid invoice can be edited. For a paid bill, use cancel and make a new bill.');
  b._before = JSON.stringify({ lines: b.lines, customer: b.customer, packing: b.packing, labour: b.labour, transport: b.transport });
  b._beforeTotal = billTotals(b).total;
  for (const l of b.lines) if (!l.custom && shopUnits(l)) stockMove(prod(l.pid), shopUnits(l), 'edit', b.no);
  b.stockOut = false;
  activate(b); b.editing = true;
}
function revertEdit(b) {
  ownerOnly(); if (!b.editing || b.checkout) throw new Error('No active edit.');
  S.requests.filter(r => r.billId === b.id && r.status === 'pending').forEach(r => { r.status = 'withdrawn'; r.decidedAt = Date.now(); });
  Object.assign(b, JSON.parse(b._before)); b.status = 'unpaid'; finishEdit(b);
  for (const l of b.lines) if (!l.custom && shopUnits(l)) stockMove(prod(l.pid), -shopUnits(l), 'sale', b.no);
  b.stockOut = true;
  log('bill.edit.discard', b.no + ': changes discarded, the invoice is as it was');
}

/* ---------- returns and cancellations ---------- */
const returnedQty = (billId, lineId) => sum(S.returns.filter(r => r.billId === billId && r.status !== 'rejected'), r => sum(r.items.filter(i => i.lineId === lineId), i => i.qty));
const refundAmount = (l,i) => i.amount == null ? Math.round(lineAmount(l) * i.qty / l.qty) : i.amount;
function returnValue(r) {
  const b = billById(r.billId); let amount = 0, taxable = 0, tax = 0;
  for (const i of r.items) {
    const l = b.lines.find(x => x.id === i.lineId), a = refundAmount(l,i);
    amount += a;
    if (l.gst == null) continue;
    const tv = Math.round(a * 100 / (100 + l.gst)); taxable += tv; tax += a - tv;
  }
  return { amount, tax, taxable };
}
function raiseReturn(billId, items) {
  needOnline('A return'); if (!can('raiseReturn')) throw new Error('You do not have the right to raise a return.');
  const b = billById(billId); items = items.filter(i => i.qty > 0);
  if (!items.length) throw new Error('Select at least one line and a quantity to return.');
  for (const i of items) { const l = b.lines.find(x => x.id === i.lineId), max = round2(l.qty - returnedQty(billId, l.id)); if (i.qty > max) throw new Error('Refused. ' + l.name + ': only ' + fmtQty(max) + ' can still be returned.'); }
  for (const i of items) {
    const l = b.lines.find(x=>x.id === i.lineId);
    validQty(l,i.qty);
    if (l.warehouse && !l.dispatchedAt && i.qty + returnedQty(b.id,l.id) > l.qty - l.warehouse) throw new Error('These warehouse items have not been dispatched. Cancel and replace the bill instead.');
    const prior = S.returns.filter(r=>r.billId === b.id && r.status !== 'rejected').flatMap(r=>r.items.filter(j=>j.lineId === l.id));
    const balance = lineAmount(l) - sum(prior,j=>refundAmount(l,j));
    i.amount = i.qty === round2(l.qty-returnedQty(b.id,l.id)) ? balance : Math.min(balance,refundAmount(l,i));
  }
  const r = { id: uid('ret'), billId, items, status: 'pending', by: S.currentUserId, at: Date.now(), no: null };
  S.returns.push(r);
  S.requests.push({ id: uid('r'), type: 'return', billId, refId: r.id, by: S.currentUserId, status: 'pending', at: Date.now() });
  log('return.request', 'Return raised against ' + b.no + ', value ' + rs(returnValue(r).amount)); beep();
}
function decideReturn(req, ok) {
  ownerOnly();
  const r = S.returns.find(x => x.id === req.refId), b = billById(r.billId);
  req.status = ok ? 'approved' : 'rejected'; req.decidedAt = Date.now(); req.decidedBy = S.currentUserId;
  r.status = ok ? 'approved' : 'rejected'; r.decidedAt = Date.now();
  if (ok) {
    r.no = nextNo('CN');
    for (const i of r.items) if (i.cond === 'good') { const l = b.lines.find(x => x.id === i.lineId); if (!l.custom) stockMove(prod(l.pid), l.mode === 'case' ? i.qty * l.per : i.qty, 'return', r.no); }
  }
  log(ok ? 'return.approve' : 'return.reject', (ok ? 'Credit note ' + r.no + ' made against ' : 'Return rejected for ') + b.no);
}
function recordRefund(r, mode) { ownerOnly(); r.status = 'refunded'; r.refundMode = mode; r.refundedAt = Date.now(); r.refundedBy = S.currentUserId; log('return.refund', 'Refund ' + rs(returnValue(r).amount) + ' by ' + mode + ' for credit note ' + r.no); }
function requestCancel(billId, reason) {
  needOnline('A cancellation'); if (!can('raiseReturn')) throw new Error('You do not have the right to raise a cancellation.');
  if (!reason.trim()) throw new Error('Enter the reason for the cancellation.');
  const b = billById(billId); b.cancelPending = true;
  S.requests.push({ id: uid('r'), type: 'cancel', billId, reason: reason.trim(), by: S.currentUserId, status: 'pending', at: Date.now() });
  log('cancel.request', 'Cancellation asked for ' + b.no + ': ' + reason.trim()); beep();
}
function decideCancel(req, ok) {
  ownerOnly();
  const b = billById(req.billId);
  req.status = ok ? 'approved' : 'rejected'; req.decidedAt = Date.now(); req.decidedBy = S.currentUserId; b.cancelPending = false;
  if (ok) {
    b.status = 'cancelled'; b.cancelReason = req.reason; b.cancelledAt = Date.now();
    for (const l of b.lines) { const back = round2(shopUnits(l) - (l.mode === 'case' ? l.per : 1) * returnedQty(b.id, l.id)); if (back > 0 && !l.custom) stockMove(prod(l.pid), back, 'cancel', b.no); }
    const to = user(req.by).active ? req.by : ownerUser().id;
    const nb = Object.assign(newBill(), { status: 'hold', by: to, assignee: to, replaces: b.id, customer: Object.assign({}, b.customer), packing: Object.assign({}, b.packing), labour: b.labour, transport: b.transport,
      lines: b.lines.filter(l => l.custom || !prod(l.pid).deleted).map(l => Object.assign({}, l, { id: uid('l'), ownerOff:0, fulfilment:l.warehouse ? 'needed' : null, dispatchedAt:null, postedAt:null, dispatchedBy:null, postedBy:null, approval:l.price < l.orig ? 'needed' : null })) });
    S.bills.push(nb);
  }
  log(ok ? 'cancel.approve' : 'cancel.reject', b.no + (ok ? ' cancelled. Stock returned. A new bill is on hold for the correction.' : ' stays valid.'));
}
function decide(req, ok) { if (req.type === 'price') decidePrice(req, ok); else if (req.type === 'warehouse') decideWarehouse(req,ok); else if (req.type === 'return') decideReturn(req, ok); else decideCancel(req, ok); }

/* ---------- products ---------- */
function productRate(value) {
  if (value == null || value === '') return null;
  const rate = Number(value);
  if (!Number.isFinite(rate) || !S.gstRates.includes(rate)) throw new Error('Select a GST rate from the list or leave it blank.');
  return rate;
}
function validateProduct(f) {
  if (!f.name.trim()) throw new Error('Enter the product name.');
  if (!f.catId) throw new Error('Select a category.');
  productRate(f.gst);
  if (!f.unitId) throw new Error('Assign a unit. The system generates no code without it.');
  if (!f.contId) throw new Error('Select the container type. The system generates no code without it.');
  if (!(f.per > 0)) throw new Error('Enter the units in one container.');
  for (const m of ['case', 'loose']) {
    const p = f.prices[m];
    if (!(p.orig > 0)) throw new Error('Enter the original price for ' + (m === 'case' ? 'a container' : 'a loose unit') + '.');
    if (!(p.base > 0) || p.base > p.orig) throw new Error('The base price must be above zero and not above the original price.');
    if (!Number.isFinite(p.mid) || p.mid < p.base || p.mid > p.orig) throw new Error('The mid price must be between the base price and the original price.');
  }
}
function stockPlan(p, cases, loose, labels) {
  const n = Number(labels), c = Number(cases), u = Number(loose);
  if (!Number.isSafeInteger(n) || n < 0 || n > 500) throw new Error('Enter 0 to 500 labels.');
  if (!Number.isSafeInteger(c) || c < 0 || !Number.isFinite(u) || u < 0 || round2(u) !== u || (!unit(p.unitId).decimals && !Number.isInteger(u))) throw new Error('Use whole containers and valid, non-negative loose units.');
  return { labels:n, units:round2(c * p.per + u) };
}
function createProduct(f) {
  needOnline('Product creation'); if (!can('createProduct')) throw new Error('You do not have the right to create products.');
  validateProduct(f);
  const open = stockPlan(f, f.cases || 0, f.loose || 0, 0).units;
  S.counters.serial = (S.counters.serial || 100) + 1;
  const serial = 'SN' + pad(S.counters.serial, 6);
  const p = { id: uid('p'), serial, code: serial, oldCodes: [], name: f.name.trim(), catId: f.catId, gst: productRate(f.gst), unitId: f.unitId, contId: f.contId, per: Number(f.per),
    prices: JSON.parse(JSON.stringify(f.prices)), stock: 0, low: Number(f.low) || 0, manualOOS: false, deleted: false, createdAt: Date.now(), createdBy: S.currentUserId };
  S.products.push(p);
  if (open > 0) stockMove(p, open, 'opening', 'Opening stock');
  log('product.create', p.name + ' (' + serial + '), unit ' + unit(p.unitId).name + ', opening stock ' + stockLabel(p));
  return p;
}
function addStock(p, cases, loose) {
  needOnline('Stock entry'); if (!can('addStock')) throw new Error('You do not have the right to add stock.');
  const q = stockPlan(p,cases,loose,0).units;
  if (!(q > 0)) throw new Error('Enter the added quantity.');
  stockMove(p, q, 'add', 'Stock entry'); log('stock.add', p.name + ': added ' + stockLabel(p, q) + ', now ' + stockLabel(p));
}
function correctStock(p, cases, loose, reason) {
  if (!reason.trim()) throw new Error('A reason is mandatory, for example damage or a physical count.');
  const q = round2((Number(cases) || 0) * p.per + (Number(loose) || 0)), was = p.stock;
  if (q < reserved(p.id)) throw new Error('Release reserved items before correcting below the reserved count.');
  stockMove(p, round2(q - p.stock), 'correction', reason.trim()); log('stock.correct', p.name + ': ' + stockLabel(p, was) + ' to ' + stockLabel(p) + '. Reason: ' + reason.trim());
}
const productBilled = p => S.bills.some(b => b.status !== 'open' && b.lines.some(l => l.pid === p.id));
function regenCode(p) {
  p.oldCodes = (p.oldCodes || []).concat(p.code);
  p.code = p.serial + '-' + (p.oldCodes.length + 1);
  log('product.regen', p.name + ': new code ' + p.code + '. Old labels stopped.');
}

/* ---------- staff ---------- */
function removeStaff(u) {
  u.active = false; u.removedAt = Date.now();
  S.sessions = S.sessions.filter(s => s.userId !== u.id);
  const o = ownerUser(); let moved = 0;
  for (const b of S.bills) if (b.assignee === u.id && ['open', 'hold', 'waiting', 'ready'].includes(b.status)) { if (!billHasContent(b)) { b._drop = true; continue; } b.assignee = o.id; if (b.status === 'open') b.status = 'hold'; moved++; }
  S.bills = S.bills.filter(b => !b._drop);
  log('staff.remove', u.name + ' (' + u.staffId + ') removed. All sessions ended.' + (moved ? ' ' + moved + ' unfinished bill(s) moved to the owner.' : ''));
}

/* ---------- connection ---------- */
function setOnline(v) {
  S.online = v;
  if (v) {
    const un = S.bills.filter(b => invoiced(b) && !b.synced);
    un.forEach(b => { b.synced = true; b.syncedAt = Date.now(); });
    S.lastSync = Date.now(); const d = S.devices.find(x => x.id === S.deviceId); if (d) { d.lastSync = Date.now(); d.pending = 0; }
    for (const p of S.products) if (p.stock < 0 && !p.negFlag) { p.negFlag = true; }
    toast(un.length ? un.length + ' offline bill(s) sent to the server. All bills are safe.' : 'Connection is back. Everything is in sync.', 'good');
  } else toast('Connection lost. Billing at the original price continues on this device.', 'warn');
}
function beep() {
  try { const C = window.AudioContext || window.webkitAudioContext; const a = new C(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.05; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.15); setTimeout(() => a.close(), 400); } catch (e) { /* sound is optional */ }
}

/* ---------- persistence and render loop ---------- */
let lastSave = null;
function save() {
  try {
    S.revision = uid('rev');
    localStorage.setItem(LS_KEY, JSON.stringify(S)); lastSave = S.revision;
    sessionStorage.setItem(LS_KEY + '-person', S.currentUserId || '');
  } catch (e) { /* storage may be missing */ }
}
// The demo shares shop records between tabs. Each tab keeps its own sign-in.
function syncShop() {
  let d;
  try { d = JSON.parse(localStorage.getItem(LS_KEY)); } catch (e) { return false; }
  if (!d || !d.revision || d.revision === lastSave) return false;
  const person = S.currentUserId;
  S = d; lastSave = d.revision; S.currentUserId = person;
  U.confirm = null;
  if (U.modal && U.modal.billId) {
    const b = billById(U.modal.billId);
    if (!b || (U.modal.type === 'pay' && !b.checkout)) U.modal = null;
  }
  if (U.modal && U.modal.pid && !prod(U.modal.pid)) U.modal = null;
  if (U.modal && U.modal.requestId && !S.requests.some(r=>r.id===U.modal.requestId && r.status==='pending')) U.modal = null;
  if (me() && !me().active) { S.currentUserId = null; U.modal = null; }
  rerender(); return true;
}
// Earlier demo saves included a retired field and a placeholder 0% for unlisted items.
function upgradeShop(d) {
  d.alerts = d.alerts || [];
  const clean = item => {
    delete item.hsn;
    if (item.custom || item.gst == null || item.gst === '') item.gst = null;
  };
  d.products.forEach(clean);
  for (const b of d.bills) {
    if (b.status === 'waiting') b.status = 'hold';
    if (b.editing) b.assignee = d.users.find(u=>u.role === 'owner').id;
    b.lines.forEach(clean);
    if (b._before) {
      const saved = JSON.parse(b._before);
      saved.lines.forEach(clean); b._before = JSON.stringify(saved);
    }
  }
  return d;
}
function load() {
  let d;
  try { d = JSON.parse(localStorage.getItem(LS_KEY)); } catch (e) { /* missing or corrupt save */ }
  S = d && d.v === 1 && d.products ? upgradeShop(d) : seed();
  lastSave = S.revision;
  try {
    const key = LS_KEY + '-person', person = sessionStorage.getItem(key);
    if (person !== null) S.currentUserId = person || null;
    else sessionStorage.setItem(key, S.currentUserId || '');
  } catch (e) { /* tab storage unavailable */ }
}
function resetDemo() { try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ } S = seed(); U.modal = null; U.confirm = null; go('dashboard'); }
function rerender() { render(html`<${App} />`, document.getElementById('app')); }
function act(fn) { if (syncShop()) { toast('Another tab just updated the shop. Please repeat that action.','warn'); return; } try { fn(); } catch (e) { toast(e.message, 'bad'); } save(); rerender(); }
function toast(msg, kind) { const t = { id: uid('t'), msg, kind: kind || 'info' }; U.toasts.push(t); setTimeout(() => { U.toasts = U.toasts.filter(x => x.id !== t.id); rerender(); }, 5200); rerender(); }
function go(route) { U.route = route; U.userMenu = false; try { if (location.hash !== '#' + route) location.hash = route; } catch (e) { /* ignore */ } rerender(); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }
const openModal = (type, props) => { U.modal = Object.assign({ type }, props || {}); rerender(); };
function closeModal() {
  if (U.modal && U.modal.type === 'pay') { act(() => { cancelCheckout(billById(U.modal.billId)); U.modal = null; }); return; }
  U.modal = null; rerender();
}
const ask = o => { U.confirm = o; rerender(); };

/* ---------- seed data (clearly fictional) ---------- */
function seed() {
  const now = Date.now(), rnd = mulberry32(20261211), pick = a => a[Math.floor(rnd() * a.length)];
  let n = 0; const id = p => p + (++n);
  const s = { v: 1, online: true, lastSync: now - 45000, deviceId: 'A', currentUserId: 'u_owner', counters: { serial: 116 }, guide: true,
    shop: { name: 'Agarwal Traders', address: '12 SRCB Road, Fancy Bazar, Guwahati 781001', phone: '0361 255 0142', state: 'Assam', gstin: '18AAECA1234F1Z5', footer: 'Goods once sold are taken back only with this bill. Thank you.', idleMinutes: 30, billFormat: 'A4', lastImport: now - 26 * DAY },
    units: [
      { id: 'un_pc', name: 'Piece', short: 'pc', decimals: false, source: 'Sudarshan', active: true }, { id: 'un_pkt', name: 'Packet', short: 'pkt', decimals: false, source: 'Sudarshan', active: true },
      { id: 'un_kg', name: 'Kilogram', short: 'kg', decimals: true, source: 'Sudarshan', active: true }, { id: 'un_l', name: 'Litre', short: 'L', decimals: true, source: 'Sudarshan', active: true },
      { id: 'un_jar', name: 'Jar', short: 'jar', decimals: false, source: 'Owner', active: true }],
    containers: [
      { id: 'ct_cs', name: 'C/S', print: '', source: 'Sudarshan', active: true }, { id: 'ct_cry', name: 'Cry', print: '', source: 'Sudarshan', active: true },
      { id: 'ct_bag', name: 'Bag', print: 'Bag', source: 'Sudarshan', active: true }, { id: 'ct_tin', name: 'Tin', print: 'Tin', source: 'Owner', active: true }],
    sudarshan: { units: [{ name: 'Dozen', short: 'dz', decimals: false }, { name: 'Gram', short: 'g', decimals: true }], containers: [{ name: 'Box', print: 'Box' }, { name: 'Drum', print: 'Drum' }] },
    categories: ['Biscuits and snacks', 'Beverages', 'Edible oil', 'Grains and pulses', 'Soap and detergent', 'Confectionery'].map((name, i) => ({ id: 'c' + (i + 1), name, active: true })),
    gstRates: [0, 5, 12, 18, 28],
    paymentModes: [{ id: 'cash', name: 'Cash', active: true }, { id: 'upi', name: 'UPI', active: true }, { id: 'card', name: 'Card', active: true }, { id: 'bank', name: 'Bank transfer', active: true }],
    users: [
      { id: 'u_owner', role: 'owner', name: 'Rakesh Agarwal', phone: '9864000011', staffId: 'OWNER', pin: 'sentinel', totp: '246810', rights: {}, active: true },
      { id: 'u_imran', role: 'staff', name: 'Imran Sheikh', phone: '9864000012', staffId: 'S-101', pin: '1111', rights: { createProduct: true, addStock: true, markOOS: true, raiseReturn: true }, active: true },
      { id: 'u_pooja', role: 'staff', name: 'Pooja Deka', phone: '9864000013', staffId: 'S-102', pin: '2222', rights: { raiseReturn: true, markOOS: true }, active: true },
      { id: 'u_bikash', role: 'staff', name: 'Bikash Das', phone: '9864000014', staffId: 'S-103', pin: '3333', rights: {}, active: true },
      { id: 'u_sunil', role: 'staff', name: 'Sunil Roy', phone: '9864000015', staffId: 'S-100', pin: '0000', rights: { addStock: true }, active: false, removedAt: now - 19 * DAY }],
    devices: [
      { id: 'A', name: 'Counter 1 (Windows computer)', prefix: 'A', registered: true, lastSync: now - 45000, pending: 0 },
      { id: 'B', name: 'Counter 2 (Android phone)', prefix: 'B', registered: true, lastSync: now - 3.2 * 3600000, pending: 2 },
      { id: 'O', name: "Owner's phone", prefix: 'O', registered: true, lastSync: now - 30000, pending: 0 }],
    sessions: [
      { id: 'se1', userId: 'u_owner', device: 'O', at: now - 2 * 3600000 }, { id: 'se2', userId: 'u_imran', device: 'A', at: now - 5 * 3600000 },
      { id: 'se3', userId: 'u_pooja', device: 'B', at: now - 4 * 3600000 }, { id: 'se4', userId: 'u_bikash', device: 'A', at: now - 50 * 60000 }],
    products: [], stockEntries: [], bills: [], requests: [], returns: [], audit: [],
    alerts: [{ id: 'al1', pid: 'p13', at: now - 2 * 3600000, k: 'low' }, { id: 'al2', pid: 'p3', at: now - 20 * 3600000, k: 'oos' }] };

  // name, cat, gst, unit, container, per, loose price (₹), stock (units), low level
  const P = [
    ['Sunrise Glucose Biscuit 100 g', 'c1', 18, 'un_pkt', 'ct_cs', 120, 10, 5160, 1200],
    ['Krispo Salted Wafers 52 g', 'c1', 12, 'un_pkt', 'ct_cs', 60, 20, 1830, 600],
    ['Tazo Masala Namkeen 400 g', 'c1', 12, 'un_pkt', 'ct_cs', 24, 95, 0, 120],
    ['Himgiri Mango Drink 200 ml', 'c2', 12, 'un_pc', 'ct_cry', 24, 20, -6, 240],
    ['ClearSip Soda 750 ml', 'c2', 28, 'un_pc', 'ct_cry', 12, 40, 432, 120],
    ['Swarna Mustard Oil 1 L bottle', 'c3', 5, 'un_pc', 'ct_cs', 12, 165, 708, 144],
    ['Swarna Mustard Oil loose', 'c3', 5, 'un_l', 'ct_tin', 15, 152, 412.5, 60],
    ['Sharbati Wheat Atta', 'c4', 5, 'un_kg', 'ct_bag', 50, 38, 2350, 500],
    ['Sona Masoori Rice', 'c4', 5, 'un_kg', 'ct_bag', 25, 58, 1885, 400],
    ['Toor Dal', 'c4', 5, 'un_kg', 'ct_bag', 30, 142, 642, 300],
    ['Sugar M-30', 'c4', 5, 'un_kg', 'ct_bag', 50, 44, 3120, 500],
    ['Nirmal Detergent Powder 1 kg', 'c5', 18, 'un_pkt', 'ct_cs', 20, 78, 940, 200],
    ['Lifeline Bath Soap 125 g', 'c5', 18, 'un_pc', 'ct_cs', 72, 32, 198, 360],
    ['ChocoBurst Eclairs', 'c6', 18, 'un_pc', 'ct_bag', 200, 1, 9400, 2000],
    ['Festive Gift Hamper 2025', 'c6', 18, 'un_pc', 'ct_cs', 6, 450, 18, 0]];
  P.forEach((r, i) => {
    const loose = r[6] * 100, cs = Math.round(r[6] * r[5] * 0.95) * 100, lv = (o, st) => ({ orig: o, mid: Math.round(o * 0.96 / st) * st, base: Math.round(o * 0.92 / st) * st });
    s.products.push({ id: 'p' + (i + 1), serial: 'SN' + pad(101 + i, 6), code: 'SN' + pad(101 + i, 6), oldCodes: [], name: r[0], catId: r[1], gst: r[2], unitId: r[3], contId: r[4], per: r[5],
      prices: { case: lv(cs, 100), loose: lv(loose, loose >= 2000 ? 50 : 5) }, stock: r[7], low: r[8], manualOOS: false, deleted: false, createdAt: now - (60 - i) * DAY, createdBy: 'u_owner' });
  });
  s.products[4].manualOOS = true; s.products[14].deleted = true; s.products[3].negFlag = true;
  s.products[1].oldCodes = ['SN000102']; s.products[1].code = 'SN000102-2';
  for (const p of s.products) s.stockEntries.push({ id: id('se'), pid: p.id, qty: Math.max(p.stock, 0) + p.per * 20, kind: 'opening', note: 'Opening stock', by: 'u_owner', at: p.createdAt });

  const C = [
    ['Maa Kamakhya Stores', '9864010021', '18ABCFM4521K1Z3', 'Paltan Bazar, Guwahati', 'Assam'], ['Brahmaputra Kirana', '9435010342'], ['Lakhimi General Store', '9706010877'],
    ['Shillong Hills Mart', '9862010455', '17AAKFS8891Q1Z6', 'Police Bazar, Shillong', 'Meghalaya'], ['Siliguri Wholesale Point', '9832010619', '19AAGCS2231M1Z8', 'Bidhan Market, Siliguri', 'West Bengal'],
    ['New Dispur Provision', '9864010733'], ['Jalukbari Variety Store', '9435010290'], ['Hotel Nandan Kitchen', '9864010158', '18AADCH7745P1Z2', 'GS Road, Guwahati', 'Assam'], ['Barpeta Road Traders', '9706010564'], ['Pragjyotish Tea Stall', '9854010912']];
  const cust = c => ({ name: c[0], phone: c[1], business: !!c[2], gstin: c[2] || '', address: c[3] || '', state: c[4] || 'Assam' });
  const sell = s.products.filter(p => !p.deleted), prodOf = pid => s.products.find(p => p.id === pid);
  const mkLine = (p, at, by, forceLow) => {
    const dec = s.units.find(u => u.id === p.unitId).decimals, mode = rnd() < 0.72 ? 'case' : 'loose', pr = p.prices[mode];
    const qty = mode === 'case' ? 1 + Math.floor(rnd() * 5) : (dec ? round2(2 + Math.floor(rnd() * (p.per - 3) * 2) / 2) : 1 + Math.floor(rnd() * Math.min(p.per - 1, 30)));
    const l = { id: id('l'), pid: p.id, serial: p.serial, name: p.name, gst: p.gst, unit: s.units.find(u => u.id === p.unitId).short, cont: s.containers.find(c => c.id === p.contId).name, per: p.per, decimals: dec,
      mode, qty, price: pr.orig, orig: pr.orig, mid: pr.mid, base: pr.base, approval: null, method: pick(['scan', 'scan', 'scan', 'scan', 'search', 'manual']) };
    const r = rnd();
    if (forceLow || r < 0.24) { l.price = pick([pr.mid, pr.mid, pr.base, Math.round((pr.mid + pr.base) / 2 / 5) * 5]); if (l.price >= l.orig) l.price = pr.mid; l.approval = by === 'u_owner' ? 'owner' : 'approved'; }
    else if (r < 0.29 && by !== 'u_owner') l.approval = 'rejected';
    return l;
  };
  const mkReq = (b, l, status, at) => ({ id: id('r'), type: 'price', billId: b.id, lineId: l.id, pid: l.pid, name: l.name, qty: l.qty, mode: l.mode, unitLabel: l.mode === 'case' ? l.cont : l.unit, orig: l.orig,
    req: status === 'rejected' ? (l.mid) : l.price, by: b.by, status, at: at - 6 * 60000, decidedAt: status === 'pending' ? null : at - 3 * 60000, decidedBy: status === 'pending' ? null : 'u_owner' });
  const pack = b => { const m = {}; for (const l of b.lines) { const k = prodOf(l.pid).contId; m[k] = (m[k] || 0) + (l.mode === 'case' ? l.qty : 0); } for (const k in m) if (!m[k]) delete m[k]; if (!Object.keys(m).length) m.ct_bag = 1; return m; };
  const tot = b => sum(b.lines, l => Math.round(l.qty * l.price)) + b.labour + b.transport;
  const today0 = startOfDay(now), list = [];
  for (let d = 30; d >= 0; d--) {
    const cnt = d === 0 ? 6 : 5 + Math.floor(rnd() * 7);
    for (let i = 0; i < cnt; i++) {
      let at = today0 - d * DAY + (9 * 60 + rnd() * 660) * 60000;
      if (d === 0) at = now - (cnt - i) * (12 + rnd() * 20) * 60000;
      const by = pick(['u_imran', 'u_imran', 'u_imran', 'u_imran', 'u_pooja', 'u_pooja', 'u_pooja', 'u_bikash', 'u_bikash', 'u_owner']);
      const b = { id: id('b'), no: null, device: rnd() < 0.8 ? 'A' : 'B', status: 'completed', by, assignee: by, completedBy: by, createdAt: at - 4 * 60000, completedAt: at, customer: cust(pick(C)), lines: [], packing: {},
        labour: rnd() < 0.3 ? (5 + Math.floor(rnd() * 26)) * 1000 : 0, transport: rnd() < 0.2 ? (1 + Math.floor(rnd() * 8)) * 10000 : 0, payments: [], offline: false, synced: true, flags: [] };
      const k = 2 + Math.floor(rnd() * 5), used = {};
      for (let j = 0; j < k; j++) { const p = pick(sell); if (used[p.id]) continue; used[p.id] = 1; b.lines.push(mkLine(p, at, by)); }
      b.packing = pack(b); const t = tot(b), r = rnd();
      b.payments = r < 0.5 ? [{ mode: 'cash', amount: t }] : r < 0.8 ? [{ mode: 'upi', amount: t }] : r < 0.88 ? [{ mode: 'card', amount: t }] : r < 0.95 ? [{ mode: 'bank', amount: t }] : [{ mode: 'cash', amount: Math.round(t * 0.4 / 100) * 100 }, { mode: 'upi', amount: t - Math.round(t * 0.4 / 100) * 100 }];
      list.push(b);
    }
  }
  list.sort((a, b) => a.completedAt - b.completedAt);
  s.counters['A|' + fyOf(now)] = 2380; s.counters['B|' + fyOf(now)] = 590; s.counters['CN|' + fyOf(now)] = 11;
  for (const b of list) {
    const k = b.device + '|' + fyOf(b.completedAt); s.counters[k] = (s.counters[k] || 0) + 1; b.no = b.device + '/' + fyOf(b.completedAt) + '/' + pad(s.counters[k], 4);
    for (const l of b.lines) { if (l.approval === 'approved') s.requests.push(mkReq(b, l, 'approved', b.completedAt)); if (l.approval === 'rejected') s.requests.push(mkReq(b, l, 'rejected', b.completedAt)); }
    s.audit.push({ id: id('a'), at: b.completedAt, by: b.by, action: 'bill.complete', detail: b.no + ' for ' + b.customer.name + ', ' + rs(tot(b)) });
  }
  s.bills = list;
  const done = list.filter(b => b.completedAt < now - DAY), rec = list.filter(b => b.completedAt >= now - DAY);
  // flags from offline work
  const f1 = done[done.length - 3]; f1.offline = true; f1.flags = ['old-price']; f1.syncedAt = f1.completedAt + 50 * 60000;
  const f2 = done[done.length - 9]; f2.offline = true; f2.flags = ['negative-stock']; f2.syncedAt = f2.completedAt + 2 * 3600000;
  // returns: three refunded, one approved and waiting for the refund, one waiting for the owner
  const mkRet = (b, status, daysAfter, by) => {
    const l = b.lines[0], q = l.mode === 'loose' && l.decimals ? Math.min(l.qty, 2) : 1, at = Math.min(b.completedAt + daysAfter * DAY, now - 3600000);
    const r = { id: id('ret'), billId: b.id, items: [{ lineId: l.id, qty: q, cond: rnd() < 0.6 ? 'good' : 'damaged' }], status, by, at, no: null };
    if (status !== 'pending') { const k = 'CN|' + fyOf(now); s.counters[k]++; r.no = 'CN/' + fyOf(now) + '/' + pad(s.counters[k], 4); r.decidedAt = at + 600000; }
    if (status === 'refunded') { r.refundMode = 'Cash'; r.refundedAt = at + 900000; r.refundedBy = by; }
    s.returns.push(r);
    s.requests.push({ id: id('r'), type: 'return', billId: b.id, refId: r.id, by, status: status === 'pending' ? 'pending' : 'approved', at, decidedAt: status === 'pending' ? null : at + 600000, decidedBy: status === 'pending' ? null : 'u_owner' });
    s.audit.push({ id: id('a'), at, by, action: 'return.request', detail: 'Return raised against ' + b.no });
    return r;
  };
  mkRet(done[20], 'refunded', 2, 'u_imran'); mkRet(done[75], 'refunded', 1, 'u_pooja'); mkRet(done[140], 'refunded', 3, 'u_imran');
  mkRet(done[done.length - 14], 'approved', 1, 'u_pooja');
  const pr1 = mkRet(rec[1] || done[done.length - 1], 'pending', 0, 'u_imran'); pr1.at = now - 14 * 60000; s.requests[s.requests.length - 1].at = pr1.at;
  // one cancellation waits for the owner
  const cb = rec[2] || done[done.length - 2]; cb.cancelPending = true;
  s.requests.push({ id: id('r'), type: 'cancel', billId: cb.id, reason: 'Wrong GSTIN on the bill. The customer needs a corrected bill.', by: 'u_pooja', status: 'pending', at: now - 9 * 60000 });
  // three invoices are not paid yet
  for (const ub of [rec[3], done[done.length - 5], done[done.length - 21]]) if (ub && !ub.cancelPending && !ub.flags.length && !s.returns.some(r => r.billId === ub.id)) { ub.status = 'unpaid'; ub.payments = []; ub.stockOut = true; }
  // one bill waits for price approval, one bill is on hold
  const wb = { id: id('b'), no: null, device: 'B', status: 'hold', by: 'u_pooja', assignee: 'u_pooja', createdAt: now - 7 * 60000, customer: cust(C[0]), lines: [], packing: { ct_cs: 14 }, labour: 15000, transport: 0, payments: [], offline: false, synced: true, flags: [] };
  [[s.products[0], 8, 'mid'], [s.products[11], 6, 'base'], [s.products[5], 4, null]].forEach(([p, q, lvl]) => {
    const pr = p.prices.case, l = { id: id('l'), pid: p.id, serial: p.serial, name: p.name, gst: p.gst, unit: s.units.find(u => u.id === p.unitId).short, cont: 'C/S', per: p.per, decimals: false, mode: 'case', qty: q, price: lvl ? pr[lvl] : pr.orig, orig: pr.orig, mid: pr.mid, base: pr.base, approval: lvl ? 'pending' : null, method: 'scan' };
    wb.lines.push(l); if (lvl) { const r = mkReq(wb, l, 'pending', now); r.at = now - 5 * 60000; s.requests.push(r); }
  });
  const hb = { id: id('b'), no: null, device: 'A', status: 'hold', by: 'u_imran', assignee: 'u_imran', createdAt: now - 26 * 60000, customer: cust(C[6]), lines: [], packing: { ct_bag: 3 }, labour: 0, transport: 0, payments: [], offline: false, synced: true, flags: [] };
  [[s.products[8], 2], [s.products[10], 1]].forEach(([p, q]) => { const pr = p.prices.case; hb.lines.push({ id: id('l'), pid: p.id, serial: p.serial, name: p.name, gst: p.gst, unit: 'kg', cont: 'Bag', per: p.per, decimals: true, mode: 'case', qty: q, price: pr.orig, orig: pr.orig, mid: pr.mid, base: pr.base, approval: null, method: 'search' }); });
  s.bills.push(wb, hb);
  // a few log entries that are not bills
  const A = (t, by, action, detail) => s.audit.push({ id: id('a'), at: t, by, action, detail });
  A(now - 26 * DAY, 'u_owner', 'settings.import', 'Imported units and container types from Sudarshan: 4 units, 3 container types');
  A(now - 19 * DAY, 'u_owner', 'staff.remove', 'Sunil Roy (S-100) removed. All sessions ended.');
  A(now - 12 * DAY, 'u_owner', 'price.set', 'Toor Dal: original price per kg ₹138.00 to ₹142.00');
  A(now - 6 * DAY, 'u_owner', 'stock.correct', 'Lifeline Bath Soap 125 g: 3 C/S + 2 pc to 2 C/S + 54 pc. Reason: Physical count');
  A(now - 5 * DAY, 'u_owner', 'product.regen', 'Krispo Salted Wafers 52 g: new code SN000102-2. Old labels stopped.');
  A(now - 4 * DAY, 'u_owner', 'product.delete', 'Festive Gift Hamper 2025 removed from billing and search');
  A(now - 2 * DAY, 'u_pooja', 'product.oos', 'ClearSip Soda 750 ml marked out of stock by hand');
  A(now - 14 * 60000, 'u_imran', 'return.request', 'Return raised against ' + billNoOf(s, pr1.billId));
  A(now - 9 * 60000, 'u_pooja', 'cancel.request', 'Cancellation asked for ' + cb.no);
  A(now - 5 * 60000, 'u_pooja', 'price.request', 'Two prices below the original price sent for ' + C[0][0]);
  s.audit.sort((a, b) => a.at - b.at);
  return s;
}
function billNoOf(s, bid) { const b = s.bills.find(x => x.id === bid); return b ? b.no : ''; }
