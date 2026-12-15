'use strict';
/* Run with node --test. Each test gets a fresh shop in an isolated classic script context. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const core = new vm.Script(readFileSync(join(__dirname, '../js/core.js'), 'utf8'), { filename: 'core.js' });

function shop(saved) {
  const ctx = vm.createContext({ htmPreact: {}, localStorage: { getItem: () => saved }, setTimeout: () => {}, clearTimeout: () => {} });
  core.runInContext(ctx);
  vm.runInContext('rerender = () => {}; load();', ctx);
  Object.assign(ctx, vm.runInContext('({ data: S, prod, billById })', ctx));
  return ctx;
}
function product(gst) {
  return { name: 'Sample tea', catId: 'c2', unitId: 'un_pkt', contId: 'ct_cs', per: 10, loose: 20, low: 2, gst,
    prices: { loose: { orig: 11800, mid: 11000, base: 10500 }, case: { orig: 110000, mid: 105000, base: 100000 } } };
}
function draft(s) {
  const b = s.openBill();
  Object.assign(b.customer, { name: 'Sample shop', phone: '9876543210' });
  b.packing.ct_cs = 1;
  return b;
}

test('new products accept an omitted or blank GST rate', () => {
  const s = shop();
  for (const rate of [undefined, '', null]) assert.equal(s.createProduct(product(rate)).gst, null);
});

test('invalid GST rates cannot create a product', () => {
  const s = shop();
  for (const rate of [-1, 110, NaN, 'oops']) assert.throws(() => s.createProduct(product(rate)), /GST/);
});

test('unknown GST stays separate from explicit zero and positive rates on a mixed invoice', () => {
  const s = shop(), b = draft(s);
  for (const rate of ['', 0, 18]) s.addLine(b, s.createProduct(product(rate)), 'search');
  s.addCustomLine(b, { name: 'Extra', unitId: 'un_pc', qty: 1, price: '50' });
  const t = s.billTotals(b);
  assert.equal(t.total, 40400);
  assert.equal(t.taxable, 21800);
  assert.equal(t.tax, 1800);
  assert.equal(t.cgst, 900);
  assert.equal(t.sgst, 900);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows.find(r => r.rate === 0).taxable, 11800);
  assert.equal(t.rows.find(r => r.rate === 18).taxable, 10000);
  b.customer.state = 'Bihar';
  assert.equal(s.billTotals(b).igst, 1800);
});

test('an unlisted item is billed at the entered rate without any GST report row', () => {
  const s = shop();
  s.data.currentUserId = 'u_bikash';
  const b = draft(s);
  s.addCustomLine(b, { name: 'Extra', unitId: 'un_pc', qty: 2, price: '40' });
  s.finishBilling(b);
  s.data.currentUserId = 'u_owner';
  s.saveUnpaid(b);
  assert.equal(s.billTotals(b).total, 8000);
  assert.equal(s.billTotals(b).rows.length, 0);
});

test('saving a product without GST still requires all three valid prices', () => {
  const s = shop(), f = product('');
  f.prices.loose.mid = NaN;
  assert.throws(() => s.createProduct(f), /mid price/i);
});

test('a return without GST refunds the price paid and has no taxable value', () => {
  const s = shop(), b = draft(s), p = s.createProduct(product(null));
  const l = s.addLine(b, p, 'scan');
  s.finishBilling(b); s.beginCheckout(b);
  s.completeBill(b, [{ mode: 'cash', amount: 11800 }]);
  s.raiseReturn(b.id, [{ lineId: l.id, qty: 1, cond: 'good' }]);
  s.decide(s.data.requests.at(-1), true);
  const value = s.returnValue(s.data.returns.at(-1));
  assert.equal(value.amount, 11800);
  assert.equal(value.taxable, 0);
  assert.equal(value.tax, 0);
  assert.equal(p.stock, 20);
});

test('legacy shop data and the saved copy of an invoice being edited are upgraded together', () => {
  const old = shop(), b = draft(old), p = old.prod('p1');
  const l = old.addLine(b, p, 'scan');
  p.hsn = l.hsn = '1905';
  old.addCustomLine(b, { name: 'Test item', unitId: 'un_pc', price: '5', qty: 1 });
  Object.assign(b.lines[1], { hsn: '', gst: 0 });
  old.saveUnpaid(b);
  old.editUnpaid(b);
  const s = shop(JSON.stringify(old.data)), restored = s.billById(b.id);
  assert.equal(s.prod('p1').hsn, undefined);
  assert.equal(restored.lines[0].hsn, undefined);
  s.revertEdit(restored);
  assert.equal(restored.lines[0].hsn, undefined);
  assert.equal(restored.lines[0].gst, 18);
  assert.equal(restored.lines[1].gst, null);
  assert.equal(restored.no, b.no);
  assert.equal(s.billTotals(restored).total, 1500);
});

test('billing-only staff can create units and containers with a Staff source', () => {
  const s = shop();
  s.data.currentUserId = 'u_bikash';
  const u = s.createUnit('Pair', 'pr', false), c = s.createContainer('Crate', 'Crate');
  assert.equal(u.source, 'Staff');
  assert.equal(c.source, 'Staff');
  assert.throws(() => s.createContainer('crate'), /already/);
  assert.throws(() => s.createUnit('PAIR'), /already/);
});

test('a sale to the alert level creates a shared stock alert and defaults to loose units', () => {
  const s = shop(), p = s.prod('p1'), b = draft(s);
  p.low = p.stock - 1;
  const l = s.addLine(b, p, 'scan');
  assert.equal(l.mode, 'loose');
  s.saveUnpaid(b);
  assert.equal(s.data.alerts.at(-1).pid, p.id);
  assert.equal(s.data.alerts.at(-1).k, 'low');
});

test('partial payment is refused and split settlement takes stock only once', () => {
  const s = shop(), p = s.prod('p1'), b = draft(s), stock = p.stock;
  s.addLine(b, p, 'scan');
  s.saveUnpaid(b);
  const no = b.no; s.beginCheckout(b);
  assert.throws(() => s.completeBill(b, [{ mode: 'cash', amount: 400 }]), /total/);
  assert.equal(b.status, 'unpaid');
  assert.equal(b.payments.length, 0);
  s.completeBill(b, [{ mode: 'cash', amount: 400 }, { mode: 'upi', amount: 600 }]);
  assert.equal(b.no, no);
  assert.equal(b.status, 'completed');
  assert.equal(p.stock, stock - 1);
});

test('staff discounts respect the base price and require approval before invoicing', () => {
  const s = shop();
  s.data.currentUserId = 'u_imran';
  const b = draft(s), l = s.addLine(b, s.prod('p1'), 'scan');
  assert.throws(() => s.setLinePrice(b, l, 1), /base price/);
  s.setLinePrice(b, l, l.mid);
  s.sendForApproval(b);
  assert.throws(() => s.saveUnpaid(b), /owner/);
  s.data.currentUserId = 'u_owner';
  s.decide(s.data.requests.at(-1), false);
  assert.equal(l.price, l.orig);
});

test('GST report reconciles odd paise across rates with invoice totals and separates unrated sales', () => {
  const s = shop(), b = draft(s);
  for (const [rate, price] of [[5, 21], [18, 7], [0, 100], [null, 50]]) {
    const f = product(rate);
    f.prices.loose = { orig: price, mid: price, base: price };
    s.addLine(b, s.createProduct(f), 'search');
  }
  const totals = s.billTotals(b);
  assert.equal(totals.cgst, 1);
  assert.equal(totals.sgst, 1);
  const report = s.gstReport([b]);
  assert.equal(report.missing, 50);
  assert.equal(report.rows.length, 3);
  assert.equal(report.rows[0].rate, 0);
  assert.equal(report.rows[0].taxable, 100);
  assert.equal(report.rows.reduce((n, r) => n + r.cgst, 0), 1);
  assert.equal(report.rows.reduce((n, r) => n + r.sgst, 0), 1);
  assert.equal(report.rows.reduce((n, r) => n + r.igst, 0), 0);
});

test('GST report uses the billed rate after a product changes and groups interstate sales', () => {
  const s = shop(), p = s.createProduct(product(18)), b = draft(s);
  b.customer.state = 'Bihar';
  s.addLine(b, p, 'scan');
  s.saveUnpaid(b);
  p.gst = null;
  const next = draft(s);
  s.addLine(next, p, 'scan');
  s.addLine(next, s.createProduct(product(18)), 'scan');
  s.saveUnpaid(next);
  const report = s.gstReport([b, next]);
  assert.equal(report.missing, 11800);
  assert.equal(report.rows.length, 1);
  const r = report.rows[0];
  assert.equal(r.rate, 18);
  assert.equal(r.taxable, 20000);
  assert.equal(r.igst, 1800);
  assert.equal(r.cgst, 900);
  assert.equal(r.sgst, 900);
});

function staffBill() {
  const s = shop(), p = s.createProduct(product(18));
  s.data.currentUserId = 'u_imran';
  const b = draft(s), l = s.addLine(b, p, 'scan');
  return { s, p, b, l };
}
function owner(s) { s.data.currentUserId = 'u_owner'; }
function staff(s) { s.data.currentUserId = 'u_imran'; }
function pay(s, b, off = 0) {
  s.beginCheckout(b);
  s.completeBill(b, [{ mode: 'cash', amount: s.billTotals(b).total - off }], off);
}

test('handover, reopening and checkout lock protect payment and staff attribution', () => {
  const { s, p, b, l } = staffBill();
  assert.throws(() => s.saveUnpaid(b), /owner/i);
  owner(s); assert.throws(() => s.beginCheckout(b), /billing/i);
  staff(s); s.finishBilling(b);
  assert.equal(b.status, 'ready');
  assert.throws(() => s.beginCheckout(b), /owner/i);
  assert.throws(() => s.completeBill(b, [{mode:'cash', amount:11800}]), /owner/i);
  s.reopenBilling(b); s.setLineQty(b,l,2); s.finishBilling(b);
  owner(s); s.beginCheckout(b); staff(s);
  assert.throws(() => s.reopenBilling(b));
  assert.throws(() => s.setLineQty(b,l,3));
  owner(s); s.cancelCheckout(b); pay(s,b);
  assert.equal(b.by, 'u_imran'); assert.equal(b.paidBy,'u_owner');
  assert.equal(p.stock,18); assert.throws(() => s.beginCheckout(b));
});

test('staff keep adding products during review and a change invalidates the original decision', () => {
  const { s, b, l } = staffBill();
  s.setLinePrice(b,l,11000); s.sendForApproval(b);
  const r=s.data.requests.at(-1);
  s.addLine(b,s.prod('p1'),'scan');
  assert.throws(() => s.finishBilling(b), /approval/i);
  assert.throws(() => s.decidePrice(r,true), /owner/i);
  owner(s); assert.throws(() => s.decidePrice(r,true,10000), /base/i);
  s.decidePrice(r,true,11200);
  assert.equal(l.price,11200);
  staff(s); s.setLineQty(b,l,3); s.sendForApproval(b);
  const next = s.data.requests.at(-1);
  assert.equal(next.qty,3); assert.equal(next.status,'pending');
  owner(s); s.decidePrice(next,false); assert.equal(l.price,11800);
});

test('warehouse split deducts shop only and cannot be released until paid', () => {
  const { s, p, b, l } = staffBill();
  s.allocateStock(b,l,30,15);
  const r=s.data.requests.at(-1);
  assert.throws(() => s.finishBilling(b));
  owner(s); s.decideWarehouse(r,true,12);
  staff(s); s.finishBilling(b); owner(s); s.saveUnpaid(b);
  assert.equal(p.stock,2);
  assert.throws(() => s.dispatch(b,l));
  staff(s); assert.throws(() => s.editUnpaid(b), /owner/i);
  owner(s); pay(s,b); assert.equal(p.stock,2);
  assert.throws(() => s.markPosted(b,l));
  staff(s); assert.throws(() => s.dispatch(b,l));
  owner(s); s.dispatch(b,l); assert.throws(() => s.dispatch(b,l));
  s.markPosted(b,l); assert.ok(l.postedAt);
  assert.equal(s.dispatchRows().find(x=>x.l===l).units,12);
});

test('warehouse-only case sale works at zero stock and requires fresh approval on change', () => {
  const { s, p, b, l } = staffBill();
  s.removeLine(b,l); p.stock=0;
  const line=s.addAllocated(b,p,'case',3,3);
  const old=s.data.requests.at(-1);
  s.allocateStock(b,line,4,4);
  owner(s); assert.throws(() => s.decideWarehouse(old,true));
  s.decideWarehouse(s.data.requests.at(-1),false);
  assert.throws(() => s.finishBilling(b));
  staff(s); s.allocateStock(b,line,4,4);
  owner(s); s.decideWarehouse(s.data.requests.at(-1),true);
  staff(s); s.finishBilling(b); owner(s); pay(s,b);
  assert.equal(p.stock,0); assert.equal(s.dispatchRows().find(x=>x.l===line).units,40);
});

test('final amount, percentage and rupees enforce the same floor and a return refunds net price', () => {
  const {s,b,l}=staffBill(); s.finishBilling(b); owner(s);
  for(const [mode,value] of [['amount','11.80'],['percent','10'],['target','106.20']])
    assert.equal(s.finalDiscount(b,mode,value),1180);
  assert.throws(() => s.finalDiscount(b,'amount','13.01'), /base/i);
  s.beginCheckout(b);
  assert.throws(() => s.completeBill(b,[{mode:'cash',amount:10499}],1301), /base/i);
  s.completeBill(b,[{mode:'cash',amount:10620}],1180);
  assert.equal(s.billTotals(b).total,10620);
  assert.equal(s.billTotals(b).tax,1620);
  assert.equal(s.returnValue({billId:b.id,items:[{lineId:l.id,qty:1}]}).amount,10620);
});

test('ready and edited unpaid bills reserve their shop units', () => {
  const {s,p,b,l}=staffBill(); s.setLineQty(b,l,20); s.finishBilling(b);
  owner(s); const other=draft(s);
  assert.throws(()=>s.addLine(other,p,'scan'));
  s.saveUnpaid(b); s.editUnpaid(b); s.removeLine(b,l); b.customer.name='';
  s.startNewBill(); assert.ok(s.billById(b.id));
  assert.throws(()=>s.addLine(s.openBill(),p,'scan'));
  s.revertEdit(b); assert.equal(p.stock,0);
});

test('label counts and stock additions are independent and validated', () => {
  const s=shop(), p=s.createProduct(product(null));
  assert.equal(s.stockPlan(p,0,0,48).labels,48);
  assert.equal(s.stockPlan(p,5,3,0).units,53);
  assert.throws(()=>s.stockPlan(p,0,0,1.5));
  assert.throws(()=>s.stockPlan(p,0,-1,8));
  assert.throws(()=>s.stockPlan(p,0,1.5,8));
});

test('switching a loose line to a warehouse case replaces the loose quantity and revokes the old price', () => {
  const { s,p,b,l } = staffBill();
  p.stock=2;
  s.setLinePrice(b,l,11000);
  const request=s.data.requests.at(-1);
  s.allocateStock(b,l,2,2,'case');
  assert.equal(b.lines.length,1);
  assert.equal(l.mode,'case');
  assert.equal(l.price,110000);
  assert.equal(request.status,'withdrawn');
  owner(s); s.decideWarehouse(s.data.requests.at(-1),true);
  staff(s); s.finishBilling(b); owner(s); pay(s,b);
  assert.equal(p.stock,2);
});

test('checkout cannot be bypassed by issuing an unpaid invoice from another owner tab', () => {
  const {s,b}=staffBill();
  s.finishBilling(b); owner(s); s.beginCheckout(b);
  assert.throws(()=>s.saveUnpaid(b),/payment/i);
  s.cancelCheckout(b); s.saveUnpaid(b);
  assert.equal(b.status,'unpaid');
});

test('final discount allocates exactly to the last paisa while protecting lines at base', () => {
  const {s,p,b,l}=staffBill();
  const second = s.addLine(b,p,'manual','case',1);
  s.setLinePrice(b,l,10500); owner(s); s.decidePrice(s.data.requests.at(-1),true);
  staff(s); s.finishBilling(b); owner(s); pay(s,b,5000);
  assert.equal(l.ownerOff,0);
  assert.equal(second.ownerOff,5000);
  assert.equal(s.billTotals(b).total,115500);
});

test('removing an item withdraws both reviews, and offline approvals cannot be issued', () => {
  const {s,b,l}=staffBill();
  s.allocateStock(b,l,2,1); s.setLinePrice(b,l,11000);
  const requests=s.data.requests.slice(-2);
  s.removeLine(b,l);
  assert.ok(requests.every(r=>r.status==='withdrawn'));
  const other=s.addLine(b,s.prod('p1'),'scan');
  s.data.online=false;
  assert.throws(()=>s.setLinePrice(b,other,other.mid),/connect/i);
  assert.throws(()=>s.allocateStock(b,other,1,1),/connect/i);
});

test('cancelling an undelivered warehouse split restores only deducted shop goods', () => {
  const {s,b,l,p}=staffBill();
  s.allocateStock(b,l,5,3);
  owner(s);s.decideWarehouse(s.data.requests.at(-1),true);
  staff(s);s.finishBilling(b);owner(s);pay(s,b);
  assert.equal(p.stock,18);
  s.requestCancel(b.id,'Wrong item');
  s.decideCancel(s.data.requests.at(-1),true);
  assert.equal(p.stock,20);assert.equal(s.dispatchRows().length,0);
});
