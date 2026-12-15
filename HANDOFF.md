# Sentinel billing prototype: handoff

This document is for whoever continues the work, person or AI assistant. It says what the project is, how to run it, how the code is laid out, which rules it implements, which decisions the owner of the project has already made, and what is not built.

## 1. What this is

Sentinel is a wholesale billing web app for one distributor shop, with barcode and QR codes. The original requirements are in `docs/Project Sentinel PRD.md`. Section 6 and `docs/Counter workflow.md` record later decisions that supersede them.

This folder holds a **clickable prototype** of that PRD. It runs entirely in the browser:

- There is no backend, no database and no real sign-in. All business rules run in the page.
- The data is sample data made by `seed()` in `js/core.js`. Changes are kept in the browser's `localStorage` under the key `sentinel-demo-v1`.
- "Offline", "sync", the phone camera scanner and the import from the Sudarshan ERP are simulated.

It is not production code. Its job is to let the shop owner click through every flow and correct the requirements.

## 2. How to run it

There is no build step and nothing to install.

```bash
python3 -m http.server 8765 --directory .
```

Then open `http://localhost:8765`. Opening `index.html` straight from disk also works in most browsers. An internet connection is needed for the fonts and the three libraries, which load from CDNs.

To check syntax after an edit:

```bash
for f in js/*.js; do node --check "$f"; done
```

Run the automated business-rule tests from this directory with `node --test`. They use only built-in Node modules and run in isolated memory. The app itself still needs no build tools.

Existing saves load automatically. The upgrade removes the retired HSN field from products, lines and unpaid edit snapshots. Unlisted lines lose their old placeholder zero rate. Explicit product rates, including 0%, are retained. No reset is required.

To start again with fresh sample data, use **Settings › Reset demo data**, or clear the `sentinel-demo-v1` key in `localStorage`.

Sign-in lists one owner and three active staff. A removed staff member remains in Staff and historical records. Their sample sign-in values are in the `users` array inside `seed()`.

## 3. Files

| File | Lines | What is in it |
| --- | --- | --- |
| `index.html` | 26 | Entry page. Loads fonts, three CDN libraries, then the seven scripts in order. |
| `styles.css` | 258 | All styles. Design tokens are in one `:root` block at the top. |
| `js/core.js` | 835 | State, business rules, persistence, rendering helpers and `seed()`. |
| `js/ui.js` | 177 | Shared components: `Pill`, `Field`, `Group`, `NumInput`, `Modal`, `ConfirmHost`, `Toasts`, `Barcode`, `QR`, `LabelCard`, `UnitPicker`, `ContainerPicker`, `Invoice`, `BarChart`, `ShareBars`, export and print helpers. |
| `js/billing.js` | 266 | Billing screen, and the modals for a typed line, an unlisted item, the simulated camera, and payment. |
| `js/products.js` | 204 | Product list, product detail, labels, stock alerts, new product, edit product. |
| `js/admin.js` | 236 | Bills and returns, bill detail, return and credit note, staff, settings, audit log. |
| `js/dashboard.js` | 253 | Owner dashboard, approval queue, analytics (9 tabs). |
| `js/app.js` | 97 | Routes, modal registry, sign-in, the shell (side menu, top bar), startup. |
| `tests/core.test.js` | | Node business-rule regression tests, separate from the seven browser scripts. |
| `docs/Counter workflow.md` | | Current requirements and a two-tab client demo. |
| `docs/Payment options.md` | | Payment models and client discussion guide. |
| `docs/Project Sentinel PRD.md` | | The original requirements. |

The JavaScript is written densely: many statements share one long line. Search by function name instead of reading top to bottom.

## 4. How the code works

- **Libraries (CDN, with SRI hashes in `index.html`):** Preact with htm (`htm@3.1.1/preact/standalone.umd.js`, global `htmPreact`), JsBarcode 3.11.6 (Code 128), qrcode-generator 1.4.4.
- **Scripts are classic scripts, not modules.** All seven share one global scope. Load order matters: `core, ui, billing, products, admin, dashboard, app`.
- **State:** `S` is the saved data (everything the shop owns). `U` is screen state (route, open modal, confirm dialog, toasts).
- **Changing data:** wrap every change in `act(fn)`. It runs `fn`, shows a toast if `fn` throws, saves, and re-renders. Business functions refuse an action by throwing `Error` with a message written for the user.
- **Rendering:** `rerender()` renders `<App/>` into `#app`. Views are plain functions that read `S` and `U`.
- **Routes:** hash routes, plain `#name`: `dashboard, billing, products, new-product, bills, warehouse, staff, analytics, audit, shop-settings`. Routes marked `owner: true` are hidden from staff. `go(route)` navigates.
- **Modals:** `openModal(type, props)` and `closeModal()`. The registry is `MODALS` in `js/app.js`.
- **Confirmation:** `ask({title, body, reason, ok, cancel, danger, onOk})`. The code never calls `alert`, `confirm` or `prompt`.
- **Money:** whole paise (integers). Prices include tax. `rs(paise)` formats, `toPaise(text)` parses.
- **Export and print:** `saveFile`, `exportRows`, `printNode` in `js/ui.js`. When the page runs on its own, they use a normal download link and `window.print()`. The `window.claude` branch only applies inside a Claude artifact frame and is harmless elsewhere; it can be deleted.
- **`<meta name="claude:search">` in `index.html`** is only used by Claude's artifact host. It can be deleted.

### Data shapes (all inside `S`)

- `shop`, `units`, `containers`, `categories`, `gstRates`, `paymentModes`, `devices`, `sessions`, `users`
- `products[]`: `{id, serial, code, oldCodes, name, catId, gst, unitId, contId, per, prices: {loose: {orig, mid, base}, case: {orig, mid, base}}, stock, low, manualOOS, deleted}`. `stock` is counted in loose units. `per` is the number of loose units in one container. `low` is the stock alert level.
- `bills[]`: `{id, no, device, status, by, assignee, customer, lines[], packing, labour, transport, payments[], offline, synced, flags, stockOut, editing, checkout, preparedBy, readyAt, paidBy, paidAt, ownerOff}`
  - `status`: `open | hold | ready | unpaid | completed | cancelled`. `invoiced(b)` is true for `unpaid` and `completed`.
  - line: `{id, pid, serial, name, gst, unit, cont, per, decimals, mode, qty, price, orig, mid, base, approval, method, custom, warehouse, fulfilment, ownerOff, dispatchedAt, dispatchedBy, postedAt, postedBy}`. `mode` is `loose` or `case`. `approval` is `null | needed | pending | approved | rejected | owner`.
- `requests[]`: owner approvals, `type` is `price | warehouse | return | cancel`.
- `returns[]`: return requests and credit notes.
- `stockEntries[]`: every stock movement with a `kind`.
- `alerts[]`: stock alerts, `{id, pid, at, k}` where `k` is `low` or `oos`.
- `audit[]`: the audit log. Write to it with `log(action, detail)`.
- `counters`: bill number and serial counters.

### Main business functions (`js/core.js`)

- Bills: `newBill`, `startNewBill`, `addLine`, `addCustomLine`, `setLineQty`, `setLineMode`, `setLinePrice`, `billTotals`, `billProblems`, `holdBill`, `discardBill`
- Approval: `allocateStock`, `decideWarehouse`, `sendForApproval`, `decidePrice`, `withdrawRequest`, `decide`
- Invoicing: `finishBilling`, `reopenBilling`, `beginCheckout`, `finalDiscount`, `readyToInvoice`, `invoice`, `takeStock`, `completeBill`, `saveUnpaid`, `editUnpaid`, `revertEdit`, `nextNo`
- Returns and cancellation: `raiseReturn`, `decideReturn`, `recordRefund`, `requestCancel`, `decideCancel`
- Products and stock: `validateProduct`, `createProduct`, `addStock`, `correctStock`, `regenCode`, `stockMove`, `pStatus`, `reserved`, `freeFor`
- Lists: `createUnit`, `createContainer`
- Staff and connection: `removeStaff`, `setOnline`

## 5. Rules the prototype implements

**Billing**

- Four ways to add a line: scan a code, search, type a line, or add an item that is not in the product list. A phone camera scan is simulated.
- A new line starts in the lowest (loose) unit. The Unit menu switches it to the container.
- Bill line columns: `# | Item (N unit per container) | Quantity | Rate | Discount for one | Amount`.
- Shop quantity cannot exceed available stock after reservations. Warehouse units are approved separately. All active drafts, held and ready bills reserve their shop share.
- Bill numbers run per device series and financial year, for example `A/26-27/0001`. Credit notes use `CN/26-27/…`.

**Discounts and owner approval**

- Each product has three prices per unit type: original, mid, base. A discount is an amount off one unit: none, to mid, to base, or another amount. The base price is the floor.
- Staff discounts need the owner's approval. Owners can set a discount directly. Each price request is independent. Staff continue while waiting. The owner approves, revises within the floor and original, or rejects to restore the original price. Legacy waiting bills reopen from hold.
- Without a connection, discounts cannot be requested; the bill sells at the original price or goes on hold.
- An item not in the product list needs only name, unit, quantity and rate. It has no HSN, no GST rate, no stock record and needs no owner approval.

**Payment and unpaid invoices**

- Payment can be split across modes. The amounts must equal the total.
- "Save as an unpaid invoice" gives the bill its number, takes the stock, and sets `status: 'unpaid'`. There is no part payment.
- Only the owner edits unpaid invoices. Billing retains the number and logs the change in total. "Discard changes" restores the saved version. It can be paid later.
- A paid bill cannot be edited in place. It is cancelled with owner approval and a replacement bill is put on hold.

**Stock**

- Each product has a stock alert level. A product at or below it is "low".
- The owner and every staff member see a "Stock alerts" button in the top bar. A toast appears when a sale takes a product to its alert level or out of stock.
- Stock can be added, corrected with a reason, or marked out of stock by hand.
- Regenerating a product's code stops the old labels.

**Returns**

- Staff with the right raise a return against a bill. The owner approves. Approval creates a credit note; items in good condition go back into stock. A refund is then recorded.

**Staff and rights**

- One owner. Staff have optional rights: create products, add stock, mark out of stock, raise returns.
- Removing a staff member ends their sessions and passes their held bills to the owner.
- Staff can create a new unit or container type from the pickers. Such entries are tagged "Staff" so the owner can switch them off in Settings.

**Owner screens**

- Dashboard: approval queue, key figures, alerts (unpaid invoices, low stock, unsynced devices), 14-day sales chart.
- Analytics: 9 tabs with export. Audit log. Settings (shop details, lists, simulated Sudarshan import, reset demo data). Registered devices appear under Staff.

## 6. Decisions already made by the project owner

Keep these unless the owner asks to change them.

1. **Light mode only. No purple, violet or indigo anywhere.** The palette is neutral ink on grey: `--accent: #14171c`, `--bg: #f4f5f6`, chart colour `--data: #1f6f8b`, plus green, amber and red for status. Fonts: Archivo (headings), IBM Plex Sans (body), IBM Plex Mono (codes).
2. **A bill line defaults to pieces** (the lowest unit), with the container as the other option.
3. **The bill screen and the printed bill show no HSN, no taxable value, no tax, no CGST or SGST.** Columns are Item, Quantity, Rate, Discount, Amount.
4. **An item not in the product list needs no owner approval** and no HSN or GST rate.
5. **The owner alone saves and edits unpaid invoices.**
6. **The owner and every staff member see stock alerts.** No separate permission is needed.
7. **Staff and owners may create new units and container types immediately in the pickers.** Staff entries are tagged Staff. The owner can switch them off.
8. **Product GST is optional.** Leave the rate blank by default. Store a blank as `null` and keep an explicit 0% as numeric zero. Snapshot the rate on each bill line. Include unrated items and unlisted items in sales and refunds while excluding them from the GST rate table and CSV. The GST tab shows the value excluded. The shop and business customer GSTIN fields remain separate from the product rate.
9. **Desktop and mobile are equally important.** Refine and review the prototype with the client before building production services. The agreed workflows and tests will inform production requirements.

10. **Staff prepare bills and the owner controls payment and invoice printing.** Complete billing hands off the order. An edit before checkout revokes readiness. Checkout locks the bill. The owner may still create bills.
11. **No price below base.** Staff quantity changes require renewed approval. The owner can discount the final bill by amount, percentage or target total, within the remaining margin.
12. **Independent stock and sticker counts.** Review before confirming. Print up to 500 labels per job. The screen preview shows the first 12.
13. **Warehouse release requires approval and full payment.** Split or allocate the whole line to the warehouse. Daily dispatch history and manual updates are separate from shop stock. See `docs/Counter workflow.md`.

## 7. Open points and known gaps

- **Payments.** Full settlement and unpaid invoices remain the current model. See `docs/Payment options.md` before deciding on instalments or a customer ledger. Both require a scope decision.
- **Prototype boundaries.** Same-origin browser tabs share local saves and keep separate demo identities. This does not coordinate physical devices or guarantee concurrent transactions. The warehouse register relies on manual confirmation. Staff with creation rights can enter initial product prices.
- **Simulations.** There is no server, multi-device sync, real authentication, camera, printer integration or real Sudarshan import. Some demo messages describe planned capabilities. Use fictional data only.
- **Testing.** Automated tests cover selected core rules. Chromium checks cover the product and billing workflow at phone and desktop widths. A physical phone, scanner and printers still need testing.

## 8. Change history

1. First build from the PRD: all five modules, approval flow, returns, cancellation, offline simulation, invoice, analytics, audit log.
2. Removed the indigo accent and the dark theme. Light mode only.
3. New bill lines default to the loose unit.
4. Added "Item not in the list" as a fourth way to add a line.
5. Simplified bill columns (no HSN or tax), per-unit discount, unpaid invoices with free editing, stock alerts for owner and staff, on-the-spot unit and container creation, unlisted items without owner approval.
6. Removed HSN, made product GST optional, preserved existing saves, separated blank rates from 0% in reporting, improved narrow-screen price entry, confirmed staff access and added Node tests.
7. Added live billing, per-line review, owner checkout, protected invoice editing, final discounts, independent sticker quantities, warehouse allocation, paid dispatch and reconciliation.
