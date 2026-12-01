import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suites (`pnpm test:e2e`):
 * - `local`: the standalone server against mock Magento/CHAPI (started by
 *   `e2e/support/local-stack.ts`), checking the cart shared with PWA Studio.
 * - `pwa-checkout`: Next PDP → add to cart → PWA Studio `/checkout` on a real
 *   environment. Runs only when `E2E_BASE_URL` is set (it creates a real cart);
 *   the local stack is then not started.
 * - `phase-2-smoke`: read-only home/category checks (`e2e/phase-2-smoke.spec.ts`),
 *   only with `E2E_BASE_URL` and the opt-in `E2E_PHASE2_SMOKE=1` (staging or a dev
 *   server; production categories are empty today).
 * - `phase-3-smoke`: read-only search checks (`e2e/phase-3-smoke.spec.ts`), only
 *   with `E2E_BASE_URL` and the opt-in `E2E_PHASE3_SMOKE=1` (staging or a dev
 *   server; shopper searches call CHAPI).
 * - `phase-4-smoke`: read-only cart page and customer screen checks
 *   (`e2e/phase-4-smoke.spec.ts`), only with `E2E_BASE_URL` and the opt-in
 *   `E2E_PHASE4_SMOKE=1` (a fresh browser: no cart, no sign-in).
 * - `phase-5-smoke`: read-only account page checks (`e2e/phase-5-smoke.spec.ts`),
 *   only with `E2E_BASE_URL` and the opt-in `E2E_PHASE5_SMOKE=1` (a fresh
 *   browser: a guest, nothing is written).
 * - `phase-6-smoke`: read-only order history and invoicing checks
 *   (`e2e/phase-6-smoke.spec.ts`), only with `E2E_BASE_URL` and the opt-in
 *   `E2E_PHASE6_SMOKE=1` (a fresh browser: a guest, no order is searched).
 */
const remoteBaseUrl = process.env.E2E_BASE_URL?.trim() || undefined;
const phase2Smoke = process.env.E2E_PHASE2_SMOKE?.trim() === '1';
const phase3Smoke = process.env.E2E_PHASE3_SMOKE?.trim() === '1';
const phase4Smoke = process.env.E2E_PHASE4_SMOKE?.trim() === '1';
const phase5Smoke = process.env.E2E_PHASE5_SMOKE?.trim() === '1';
const phase6Smoke = process.env.E2E_PHASE6_SMOKE?.trim() === '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  outputDir: './test-results/e2e',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
  },
  ...(remoteBaseUrl ? {} : { globalSetup: './e2e/support/local-stack.ts' }),
  projects: remoteBaseUrl
    ? [
        {
          name: 'pwa-checkout',
          testMatch: 'pwa-checkout.spec.ts',
          use: { baseURL: remoteBaseUrl },
        },
        ...(phase2Smoke
          ? [
              {
                name: 'phase-2-smoke',
                testMatch: 'phase-2-smoke.spec.ts',
                use: { baseURL: remoteBaseUrl },
              },
            ]
          : []),
        ...(phase3Smoke
          ? [
              {
                name: 'phase-3-smoke',
                testMatch: 'phase-3-smoke.spec.ts',
                use: { baseURL: remoteBaseUrl },
              },
            ]
          : []),
        ...(phase4Smoke
          ? [
              {
                name: 'phase-4-smoke',
                testMatch: 'phase-4-smoke.spec.ts',
                use: { baseURL: remoteBaseUrl },
              },
            ]
          : []),
        ...(phase5Smoke
          ? [
              {
                name: 'phase-5-smoke',
                testMatch: 'phase-5-smoke.spec.ts',
                use: { baseURL: remoteBaseUrl },
              },
            ]
          : []),
        ...(phase6Smoke
          ? [
              {
                name: 'phase-6-smoke',
                testMatch: 'phase-6-smoke.spec.ts',
                use: { baseURL: remoteBaseUrl },
              },
            ]
          : []),
      ]
    : [
        { name: 'local', testMatch: 'local/**/*.spec.ts' },
        { name: 'pwa-checkout', testMatch: 'pwa-checkout.spec.ts' },
      ],
});
