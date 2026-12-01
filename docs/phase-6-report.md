# Phase 6 report: orders and invoicing on Next.js

Phase 6 makes the Next.js storefront serve **the order history** (list, details, Estafeta tracking, invoice downloads, reorder), **the fiscal data** (list in the address book, new and edit form), **the signed-in invoice pages** (request, processing, ready) and **the guest invoicing page `/facturacion`**. It reuses the phase 4 session and the phase 5 account layout. Quotes, saved cards, the checkout, `/kueski/*` and `/social-accounts` stay on PWA Studio. The work is on branch `feat/phase-6-orders-invoicing`; go-live is the edge change in [`docs/routing/phase-6.md`](routing/phase-6.md) plus the pending items below.

## At a glance

| Area                                                                               | Status                                       |
| ---------------------------------------------------------------------------------- | -------------------------------------------- |
| Order history: list, row badges and actions, details, Estafeta, billing block, zip | Done (T1, T2)                                |
| Reorder ("Volver a comprar") through CHAPI, `processSku` and the cart              | Done (T3)                                    |
| Fiscal data: catalogs, validation, CRUD, address book section, form pages          | Done (T4)                                    |
| Signed-in request, processing and ready pages                                      | Done (T5)                                    |
| Guest `/facturacion`                                                               | Done (T6)                                    |
| Edge routing doc, report, e2e (local flow and remote smoke), mock Magento          | Done (T7)                                    |
| Every custom Magento operation against the real backend                            | **Not run yet** (O1, pending before go-live) |
| Quotes, saved cards, checkout, Kueski, social accounts                             | **Not in this phase** (PWA)                  |

## What was built

| Task | Commits                         | What it does                                                                                                                                                                                               |
| ---- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | `98f5d9f`, `dc04761`            | Dependency-free stored zip writer and base64 helpers (O2); `src/modules/order`: S3/S4 rules, `GetCustomerOrders`, `CustomerInvoices`, `estafetaTrackingHistory`, fiscal data presence, Server Actions.     |
| T2   | `7450b5d`                       | `/my-account/order-history`: "MIS ÓRDENES", infinite scroll, empty state, rows with invoice badge, status label and action, details with tracking, billing block and PDF/XML/zip downloads.                |
| T3   | `d3f2f95`                       | Reorder: the server re-reads the order, confirms prices on CHAPI, triggers `processSku`, adds per product to the cart and reports `user_errors`.                                                           |
| T4   | `2161a43`, `3d6f570`            | `src/modules/billing`: `regimenesFiscales`, `getCfdis`, `validateRfc`, `validarDatosFiscales`, create/update/delete; "DIRECCIONES DE FACTURACIÓN" in the address book; `/my-account/billing-address[/id]`. |
| T5   | `50f896a`, `b347867`            | `src/modules/invoice` (signed in): details, issuer, SAT search and update, stamping; `/my-account/request-invoice/[id]`, `/invoice-processing/[id]`, `/invoice-ready/[id]`.                                |
| T6   | `48b0b39`, `7b04544`, `6911816` | Guest invoicing service (lookup, fiscal check, SAT codes, request) and `/facturacion`; a regression test for the guest access, validation and logging rules.                                               |
| T7   | this change                     | [Phase 6 routing](routing/phase-6.md), this report, `e2e/local/orders-invoicing.spec.ts`, `e2e/phase-6-smoke.spec.ts`, mock Magento for every phase 6 operation, `E2E_PHASE6_SMOKE`.                       |

## Verification

| Check                                                 | Result                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (Vitest)                                   | 212 files, 1969 tests (2026-12-01)                                                                                                                                                                                                                                                                                                       |
| Integration (real server, mock Magento and CHAPI)     | 103, unchanged by the phase 6 mock extensions                                                                                                                                                                                                                                                                                            |
| `typecheck`, `lint`, `build`                          | Green (one existing lint warning in `product-page-service.test.ts`)                                                                                                                                                                                                                                                                      |
| `pnpm test:e2e --project local`                       | 40 passed (2026-12-01), 10 of them new: guest redirect, order list (badges, status, actions), zip download, details with Estafeta and billing block, reorder to `/cart`, fiscal data add/edit/delete, wrong RFC, signed-in request to the ready page, guest bad lookup and full guest flow                                               |
| `e2e/phase-6-smoke.spec.ts` (against the local stack) | 10 passed (2026-12-01), run with `E2E_BASE_URL` pointed at the local stack; not yet run against staging or an edge                                                                                                                                                                                                                       |
| Independent verification of T6                        | No blockers (`229e9de..7b04544`): access only with order number + email, the order token never reaches the browser, malformed input rejected, no personal data in logs or metrics, signed-in invoices unchanged (differential probe). Its probes are regression tests (`6911816`). Advisories under Known limitations                    |
| Native review (RDD)                                   | The whole branch and the T6 + e2e/docs slice (6017 lines) exceeded the reviewer context budget. The guest invoicing service (`48b0b39`, 2374 lines, lenses risk and reliability) was reviewed: **approved** and acknowledged, three non-blocking warnings (below). `main..229e9de` was assessed medium (`under_budget`) and not reviewed |

The mock Magento answers follow the Next gateways, which follow the legacy `.gql.js` files. They prove the pages and flows, **not** the real Magento shapes.

## Pending before go-live

- [ ] **Real Magento, every custom operation (O1).** None is in the cached schema. On staging, check each read and its shape: `billing_data` on `customer.orders`, `customerInvoices`, `estafetaTrackingHistory`, `customerBillingData`, `regimenesFiscales`, `getCfdis`, `validateRfc`, `validarDatosFiscales` (list or object `rfc`, `usosCFDIPermitidos` string or list), `getOrderInvoiceDetails`, `getInvoiceIssuerData`, `searchSatCodes`, `guestOrder`, `guestInvoiceAccess`; and the order-by-number filter (`customer.orders(filter:{number:{eq}})`) reorder and the request page use.
- [ ] **Mutations on staging:** `createBillingData`, `updateBillingData`, `deleteBillingData`, `updateOrderItemSatCode`, `validateGuestFiscalData`, `updateGuestOrderItemSatCode`, with their error texts.
- [ ] **Estafeta.** Tracking of a real shipment: statuses, `deliverydate` formats (`yyyy-mm-dd` or `dd/mm/yyyy`) and the "ENTREGADO" label.
- [ ] **SAT / PAC stamping on staging** (sandbox): `stampInvoice` (completed, processing and error answers) and `requestGuestInvoice` (raw and base64 XML), then the PDF, XML and zip downloads.
- [ ] **Reorder against real CHAPI and Magento:** price confirmation, `processSku`, `user_errors` (`PRODUCT_NOT_FOUND`, `NOT_SALABLE`).
- [ ] **Edge change** ([phase 6 routing](routing/phase-6.md)): add the seven rules (after phase 5), exclude the private urls from prerender, run its checklist.
- [ ] **Manual checks by a person:** the order list with real orders (Pending, Canceled, Complete in and out of the 60-day window), a fiscal data add/edit/delete, one signed-in invoice and one guest invoice end to end.
- [ ] Run `e2e/phase-6-smoke.spec.ts` against staging behind the edge (`E2E_PHASE6_SMOKE=1`).
- [ ] **Delivery:** the branch is not pushed. Plan the chained PRs by task range (the feature document records the commits) before opening them.

## Known limitations and follow-ups

Deviations from the legacy recorded in the feature document (`odd/tasks/phase-6-orders-invoicing.md`, Log L3-L7); each one is **to confirm** with the business.

| Item                     | Notes                                                                                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Invoice window           | 0-60 days **inclusive** (the legacy closed at < 60).                                                                                                                                                                                 |
| "Pending payment" block  | Only shown with saved fiscal data (legacy quirk kept).                                                                                                                                                                               |
| Invoices past the window | Not read: the details say the window expired while the row still offers the download (legacy).                                                                                                                                       |
| Estafeta dates           | Parsed as `yyyy-mm-dd` or `dd/mm/yyyy` local (the legacy showed "Invalid Date").                                                                                                                                                     |
| Item thumbnails          | Not loaded in the order details (placeholder icon; the legacy needed an extra products query).                                                                                                                                       |
| List payload             | The list carries the base64 `pdf` of every order (as the legacy query).                                                                                                                                                              |
| Fiscal data section      | Also shown when there are no shipping addresses; "Guardar y terminar factura" whenever `callbackUrl` is a request-invoice path (also on edit).                                                                                       |
| Fiscal data texts        | Blacklist error kept verbatim in English ("RFC {rfc} is in black list"); new texts for save/delete failures and "No encontramos estos datos de facturación.".                                                                        |
| Reorder flow             | One add per product (sequential) instead of one batch; `processSku` after the price check and again (bounded 5 s) when adding; price checks in one batch (10 s); going to `/cart` is a full page load.                               |
| Reorder states           | The legacy "price updated", "other store" and "Agregar de nuevo" states are not ported (unreachable in the legacy); a store without engine shows "No disponible"; CHAPI's envelope `status` is not checked.                          |
| Engine settings          | No 5-minute engine settings cache in reorder.                                                                                                                                                                                        |
| Invoice request          | A stamp error shows its message or "Error al timbrar la factura" (the legacy swallowed it); missing SAT codes shown on the page, not in an `alert`; a failed issuer read hides the issuer block.                                     |
| Invoice texts            | New breadcrumb labels ("Solicitar factura", "Factura en proceso", "Factura lista"), new error texts for a failed request and a failed SAT update; an empty régimen/uso CFDI says "Este campo es obligatorio".                        |
| Server-side reads        | Reorder and stamping re-read the order and the fiscal record on the server: items, store, RFC and postal code never come from the browser.                                                                                           |
| `/facturacion` robots    | No robots tag (as the legacy). It is public and indexable; add `noindex` if the business prefers.                                                                                                                                    |
| `.env.example`           | Still lacks `E2E_PHASE6_SMOKE` (the agent cannot edit that file); it is documented in [`docs/environment.md`](environment.md).                                                                                                       |
| Guest brute force        | The public `/facturacion` actions have no rate limit, so order number and email pairs can be tried at will. The legacy (GraphQL from the browser) had the same exposure; an edge or WAF rate limit on `POST /facturacion` covers it. |
| Guest catalog calls      | `searchGuestSatCodesAction` and `guestInvoiceIssuerAction` run without an order key or a token. Whether the real Magento answers them for guests is part of the go-live checks.                                                      |
| Magento error texts      | The shared Magento client logs GraphQL error messages. If a custom guest resolver ever put an email or order number in its message, it would reach the logs.                                                                         |
| Guest order errors       | Native review R3: every `guestOrder` GraphQL error reads as "not found" (no metric or log), so a Magento failure looks like a wrong order or email. Narrow it to the no-match errors once the real error categories are known.       |
| Empty allowed usos CFDI  | Native review R3: a valid guest fiscal check without a parseable `usosCFDIPermitidos` blocks every uso de CFDI. Confirm the real answer shape on staging and add a test.                                                             |

## Next step

Apply the edge change in [phase 6 routing](routing/phase-6.md) on staging (after phase 5), run the go-live checks above, its checklist and the phase 6 smoke, then production. What the edge still sends to the PWA is quotes, saved cards, the checkout, `/kueski/*` and `/social-accounts`.
