import { expect, test } from '@playwright/test';

/**
 * Phase 6 smoke (orders and invoicing served by Next). Read-only: a fresh
 * browser has no session, so it only checks what a guest sees (the private
 * pages answer 200 from Next and send the shopper to sign in; `/facturacion`
 * shows its lookup form) and never signs in, searches an order or writes
 * anything. Runs only with `E2E_BASE_URL` and the opt-in `E2E_PHASE6_SMOKE=1`
 * (see `playwright.config.ts`), against a Next server or an edge with the
 * phase 6 routing in place.
 *
 *   E2E_BASE_URL=http://localhost:3000 E2E_PHASE6_SMOKE=1 \
 *     pnpm test:e2e --project phase-6-smoke
 *
 * Against an edge that still routes these urls to PWA Studio it fails on
 * `Vary: rsc`, which only Next sends.
 */
const baseUrl = process.env.E2E_BASE_URL?.trim();

test.skip(!baseUrl, 'Set E2E_BASE_URL to run the phase 6 smoke against a real server');

/** Private pages: the ids are placeholders, nothing is read without a session. */
const PRIVATE_PAGES = [
  '/my-account/order-history',
  '/my-account/billing-address',
  '/my-account/billing-address/1',
  '/my-account/request-invoice/000000001',
  '/my-account/invoice-processing/000000001',
  '/my-account/invoice-ready/000000001',
] as const;

/** The robots meta tag of a raw html document (request API, no browser). */
const robotsOf = (html: string) => /<meta name="robots" content="([^"]*)"/.exec(html)?.[1] ?? null;

test.describe('phase 6 smoke', () => {
  for (const path of PRIVATE_PAGES) {
    test(`${path}: 200 from Next, noindex, not cacheable`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      // `Vary: rsc` only comes from Next (the PWA pages do not send it).
      expect(response.headers()['vary'] ?? '').toContain('rsc');
      expect(response.headers()['cache-control'] ?? '').toContain('no-store');
      expect(robotsOf(await response.text())).toBe('noindex, nofollow');
    });
  }

  test('a guest on the order history is sent to sign in and the url is kept', async ({ page }) => {
    await page.goto('/my-account/order-history');
    await expect(page).toHaveURL(/\/sign-in\?from=%2Fmy-account%2Forder-history$/);
  });

  test('a guest on an invoice request is sent to sign in', async ({ page }) => {
    await page.goto('/my-account/request-invoice/000000001');
    await expect(page).toHaveURL(/\/sign-in\?from=/);
  });

  test('the legacy /order-history alias now lands on a Next page', async ({ request }) => {
    const response = await request.get('/order-history', { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    const location = new URL(response.headers()['location'] ?? '', baseUrl);
    expect(location.pathname).toBe('/my-account/order-history');
    const target = await request.get(location.pathname, { maxRedirects: 0 });
    expect(target.headers()['vary'] ?? '').toContain('rsc');
  });

  test('/facturacion is public and renders the lookup form (nothing is sent)', async ({ page }) => {
    const response = await page.goto('/facturacion');
    expect(response?.status()).toBe(200);
    expect(response?.headers()['vary'] ?? '').toContain('rsc');
    await expect(page).toHaveURL(/\/facturacion$/);
    const lookup = page.getByRole('region', { name: 'Orden' });
    await expect(lookup.getByLabel(/^Orden de compra/)).toBeVisible();
    await expect(lookup.getByLabel(/^Email/)).toBeVisible();
    await expect(lookup.getByRole('button', { name: 'Buscar Ticket' })).toBeVisible();
  });
});
