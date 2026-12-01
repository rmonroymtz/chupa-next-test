# Phase 6 routing: orders and invoicing move to Next

Phase 6 sends **the order history**, **the fiscal data form**, **the signed-in invoice pages** and **the guest invoicing page (`/facturacion`)** to the Next.js storefront. With the [phase 5 rules](phase-5.md) live, that is **seven exact rules above the PWA default rule**. Quotes, saved cards, the checkout, `/kueski/*` and `/social-accounts` keep going to the PWA. Rolling back means deleting the new rules.

This document is for whoever operates the edge (CloudFront or nginx). The configs are **examples to adapt**, not drop-in files.

## Before go-live

- **Phase 5 rules.** The order history and the invoice pages live under the same account layout (browser guard, `noindex`, `no-store`) and link to `/my-account/address-book` for the fiscal data list. Route phase 5 first, or together.
- **Magento custom operations.** Every order, fiscal data and invoice operation is a custom resolver that is **not in the cached schema** (open point O1): `billing_data`, `customerInvoices`, `estafetaTrackingHistory`, `customerBillingData`, `regimenesFiscales`, `getCfdis`, `validateRfc`, `validarDatosFiscales`, `create/update/deleteBillingData`, `getOrderInvoiceDetails`, `getInvoiceIssuerData`, `searchSatCodes`, `updateOrderItemSatCode`, `stampInvoice`, `guestOrder`, `guestInvoiceAccess`, `validateGuestFiscalData`, `updateGuestOrderItemSatCode`, `requestGuestInvoice`. The shapes come from the legacy `.gql.js` files and Next parses them defensively, but none ran against a real Magento yet. Check them on staging first (see the [phase 6 report](../phase-6-report.md#pending-before-go-live)).
- **CHAPI from the Next server (reorder).** "Volver a comprar" asks CHAPI for the current price **from the Next server**, with the same `CHAPI_BASE_URL` (and `CHAPI_TIMEOUT_MS`) the product page has used since phase 1, and the same engine settings (`storeConfig.engine_settings`). No new variable and no new origin: the browser never calls CHAPI. Then it triggers Magento's `processSku` (as the product page) and adds to the cart through Magento.
- **SAT / PAC stamping.** `stampInvoice` and `requestGuestInvoice` stamp a real CFDI. Test them on staging against the PAC sandbox only.

## Quick path

1. Add the rules of the [table below](#rules-in-order) above the default (everything else → PWA) rule.
2. Exclude the private urls from the prerender service (see [Prerender](#prerender-service)).
3. Run the [checklist](#checklist) and the phase 6 smoke, then watch `InvoiceRequest`, `ReorderConfirm`, `ReorderAdd` and 5xx rates on Next for a day.

## What changes

| Request                                                                       | Phase 5 | Phase 6 | Why                                                                                        |
| ----------------------------------------------------------------------------- | ------- | ------- | ------------------------------------------------------------------------------------------ |
| `/my-account/order-history`                                                   | PWA     | Next    | Orders, details, Estafeta tracking, invoice downloads, reorder.                            |
| `/my-account/billing-address`, `/my-account/billing-address/{id}`             | PWA     | Next    | Fiscal data form (new and edit). The list is already on the Next address book.             |
| `/my-account/request-invoice/{order}`                                         | PWA     | Next    | Signed-in invoice request: issuer, receiver, SAT codes, stamping.                          |
| `/my-account/invoice-processing/{order}`, `/my-account/invoice-ready/{order}` | PWA     | Next    | Result pages (en camino, lista with PDF/XML/zip).                                          |
| `/facturacion`                                                                | PWA     | Next    | Public guest invoicing: lookup, fiscal data, SAT codes, request.                           |
| `/order-history` (alias)                                                      | Next    | Next    | Unchanged 307, but the hop now lands on a Next page (see [The alias hop](#the-alias-hop)). |
| `/my-account/quotes`, `/my-account/saved-payments`                            | PWA     | PWA     | Not migrated.                                                                              |
| `/checkout`, `/kueski/*`, `/social-accounts`, `/contact-us`, `/wishlist`      | PWA     | PWA     | Unchanged.                                                                                 |
| Everything from phases 1-5                                                    | Next    | Next    | Unchanged.                                                                                 |

### What Next answers

| Url                                          | Answer                                                                                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any `/my-account/...` page above, as a guest | 200, `noindex, nofollow`, `Vary: rsc`, `Cache-Control: no-store`. The browser then goes to `/sign-in?from=<the page>`.                                                      |
| Any of them, signed in                       | The page; every Magento call goes through Server Actions with the shopper's token. A rejected token is dropped and the shopper goes to sign in.                             |
| `/my-account/billing-address/abc`            | 200 with "No encontramos estos datos de facturación." (a non-numeric id is read as 0, which no record has; no real 404 under the account layout).                           |
| `/my-account/request-invoice/{order}`        | Redirects in the browser to `invoice-ready` when the order is already stamped, or to `invoice-processing` when Magento says it cannot be requested.                         |
| `/facturacion`                               | 200, public, `Vary: rsc`, `Cache-Control: no-store`, **no robots tag** (as the legacy, which set only the title). The order number and email travel only in Server Actions. |

## Rules in order

First match wins. This is the [phase 5 table](phase-5.md#rules-in-order) with the rows below added above the default rule (12), after the phase 5 rows.

| #   | Request                                          | Origin | Methods  | Note                                                                    |
| --- | ------------------------------------------------ | ------ | -------- | ----------------------------------------------------------------------- |
| 12n | `/my-account/order-history` (exact) **new**      | Next   | all      | Server Actions `POST` to the page url.                                  |
| 12o | `/my-account/billing-address` (exact) **new**    | Next   | all      | `?callbackUrl=` must reach Next untouched.                              |
| 12p | `/my-account/billing-address/{digits}` **new**   | Next   | all      | One segment of digits (the `entity_id`).                                |
| 12q | `/my-account/request-invoice/{order}` **new**    | Next   | all      | One segment `[A-Za-z0-9-]{1,32}`; `?entity_id=` must reach Next.        |
| 12r | `/my-account/invoice-processing/{order}` **new** | Next   | all      | Same segment as 12q.                                                    |
| 12s | `/my-account/invoice-ready/{order}` **new**      | Next   | all      | Same segment as 12q.                                                    |
| 12t | `/facturacion` (exact) **new**                   | Next   | all      | Public.                                                                 |
| 12  | everything else                                  | PWA    | as today | Quotes, saved cards, checkout, `/kueski/*`, `/social-accounts`, assets. |

**The order segment.** Order numbers are Magento increment ids: digits with leading zeros today (`000012345`), but a store prefix or letters are possible, and the Server Actions accept `[A-Za-z0-9-]{1,32}`. Do not match `\d+` there, or an order with a prefix falls through to the PWA. The fiscal data id is a plain integer (`entity_id`), so `\d+` is right for 12p.

Forward every query string untouched and the headers of [phase 1](phase-1.md#headers-next-needs); **`X-Forwarded-Host` matters**: every form submit, download and reorder is a Server Action `POST` to the page url, and Next rejects it when the `Origin` host differs from the forwarded host.

### The alias hop

Phase 5 already answers `/order-history` with a 307 to `/my-account/order-history`. Until now the browser then went back to the PWA for that page; with rule 12n the hop lands on Next. If phase 5 kept `/order-history` on the PWA (the option in [phase 5](phase-5.md#the-alias-hop)), route it to Next now: both apps redirect it, but Next keeps the query. `/saved-payments` and `/quotes` still lead to PWA pages.

## CloudFront example

Add these behaviors to the Next origin, **above the default behavior** (PWA) and after the phase 5 behaviors, all with `CachingDisabled`, `AllViewer` and all methods:

| Path pattern                       |
| ---------------------------------- |
| `/my-account/order-history`        |
| `/my-account/billing-address`      |
| `/my-account/billing-address/*`    |
| `/my-account/request-invoice/*`    |
| `/my-account/invoice-processing/*` |
| `/my-account/invoice-ready/*`      |
| `/facturacion`                     |

That is 7 behaviors: check the quota (phases 1-5 already use many). CloudFront patterns cannot restrict a segment to digits: `/*` also matches deeper paths (`/billing-address/1/x`), which get Next's 404 page.

## nginx example

```nginx
    # Phase 6: exact locations, above the final `location /` (PWA).
    location = /my-account/order-history                                { proxy_buffering off; proxy_pass http://storefront_next; }
    location = /my-account/billing-address                              { proxy_buffering off; proxy_pass http://storefront_next; }
    location ~ ^/my-account/billing-address/\d+$                         { proxy_buffering off; proxy_pass http://storefront_next; }
    location ~ ^/my-account/(request-invoice|invoice-processing|invoice-ready)/[A-Za-z0-9-]{1,32}$ {
        proxy_buffering off; proxy_pass http://storefront_next;
    }
    location = /facturacion                                             { proxy_buffering off; proxy_pass http://storefront_next; }
```

`location =` and the anchored regexes win over the `\.html$` regex and the `/` prefix, so their position in the file does not matter. Neither form looks at the query string, so `callbackUrl` and `entity_id` reach Next.

## Prerender service

The `/my-account/...` urls are `noindex, nofollow` and need the shopper's browser storage: exclude them from the prerender service (and from any bot-only rule that sends crawlers to it). `/facturacion` is a client form with nothing to index; excluding it too is fine. `robots.txt` stays as it is: a disallowed url cannot show its `noindex`.

## Caching

No caching. Every page answers `Cache-Control: no-store`; keep `CachingDisabled` (or nginx without `proxy_cache`). Never cache `POST` (Server Actions): the answers carry orders, RFCs and base64 invoices.

## Rollback

PWA Studio still serves every one of these urls, so rollback is a routing change only: delete the new rules. Nothing is stored in Next: orders, fiscal data and invoices are Magento's, and the session is in the PWA format. An invoice stamped from Next is the same Magento record the PWA reads.

## Not handled by the edge

| Item                | Notes                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------- |
| Quotes, saved cards | Still PWA pages (`/my-account/quotes`, `/my-account/saved-payments`), full page loads. |
| Checkout, Kueski    | `/checkout` and `/kueski/*` stay on the PWA.                                           |
| Social accounts     | `/social-accounts` stays on the PWA.                                                   |
| Cart after reorder  | Reorder ends with a full page load of `/cart` (Next since phase 4).                    |

## Checklist

Run against the edge after the change. `B` is the public origin.

```sh
B=https://<public-domain>
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
code() { curl -s -o /dev/null -A "$UA" -w '%{http_code} %{redirect_url}\n' "$B$1"; }
vary() { curl -sI -A "$UA" "$B$1" | grep -i '^vary'; }

for p in /my-account/order-history /my-account/billing-address /my-account/billing-address/1 \
         /my-account/request-invoice/000000001 /my-account/invoice-processing/000000001 \
         /my-account/invoice-ready/000000001 /facturacion; do code "$p"; vary "$p"; done  # 200, vary has rsc
code /order-history?x=1          # 307 $B/my-account/order-history?x=1, then Next
code /my-account/quotes          # PWA (no rsc in vary)
```

- [ ] Each migrated url answers 200 from Next (`Vary` contains `rsc`); the `/my-account/...` ones are `noindex, nofollow`.
- [ ] A guest on `/my-account/order-history` ends on `/sign-in?from=%2Fmy-account%2Forder-history`.
- [ ] Signed in: the order list, the invoice badge and action per order, expand with items, Estafeta tracking and the billing block.
- [ ] "Descargar PDF y XML" downloads `factura_{order}.zip` with the PDF and the XML.
- [ ] "Volver a comprar" confirms prices (CHAPI from the server) and lands on `/cart` with the products.
- [ ] Fiscal data: add, edit and delete an RFC from the address book; a request-invoice "Agregar RFC" returns to the request with "Guardar y terminar factura".
- [ ] Request an invoice (staging, PAC sandbox): SAT codes, "Generar factura", then the ready page with PDF, XML and zip; or the processing page.
- [ ] `/facturacion`: a wrong order/email pair shows "No encontramos la orden X. Verifica el número de orden y el correo."; a right pair opens the fiscal form, the detail and the result.
- [ ] A form submit and a download succeed through the edge (Server Action `POST` with the right `X-Forwarded-Host`).
- [ ] Prerender no longer receives the private urls.

The guest checks run as a read-only Playwright smoke, and the whole flow runs on the local stack:

```sh
E2E_BASE_URL=$B E2E_PHASE6_SMOKE=1 pnpm test:e2e --project phase-6-smoke
pnpm test:e2e --project local        # orders and invoicing against mock Magento
```

## Next step

See the [phase 6 report](../phase-6-report.md) for what was verified and what is pending before go-live.
