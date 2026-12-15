# Sentinel billing prototype

A clickable prototype of a wholesale billing web app for one distributor shop, with barcode and QR codes. Staff prepare bills by scan, search or typing. The owner approves discounts, takes payment, and manages products, stock, staff, returns and warehouse dispatch.

It runs entirely in the browser. There is no backend, no database and no real sign-in. All names, phone numbers, tax numbers, products and bills are invented sample data, kept in the browser's `localStorage`.

## Run it

Nothing to install and no build step.

```bash
python3 -m http.server 8765
```

Open `http://localhost:8765`. An internet connection is needed for the fonts and three libraries (Preact with htm, JsBarcode, qrcode-generator), which load from CDNs.

The sign-in screen lists one sample owner and three sample staff, and shows the sample sign-in values for each.

## Test it

```bash
node --test
```

The tests cover the business rules in `js/core.js` and use only built-in Node modules.

## Layout

| Path | What is in it |
| --- | --- |
| `index.html` | Entry page. Loads the libraries, then the seven scripts in order. |
| `styles.css` | All styles. Light theme only. |
| `js/core.js` | State, business rules, persistence and sample data. |
| `js/ui.js` | Shared components, invoice, export and print helpers. |
| `js/billing.js`, `js/products.js`, `js/admin.js`, `js/dashboard.js` | The screens. |
| `js/app.js` | Routes, sign-in and the page shell. |
| `tests/core.test.js` | Business-rule tests. |
| `HANDOFF.md` | How the code works, the rules it implements, decisions made so far and known gaps. |

`HANDOFF.md` mentions files under `docs/`. Those requirement documents are not part of this repository.

## Limits

This is a prototype for reviewing workflows, not production code. Offline mode, device sync, the camera scanner, printing integration and the ERP import are simulated.
