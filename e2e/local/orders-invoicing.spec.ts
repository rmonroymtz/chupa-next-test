import { expect, test, type Page } from '@playwright/test';
import {
  MOCK_CUSTOMER_TOKEN,
  MOCK_FISCAL_RFC,
  MOCK_GUEST_ORDER,
  MOCK_ORDERS,
} from '../../tests/integration/support/mock-backends';

/**
 * Phase 6 pages on the local stack (standalone server + mock Magento/CHAPI):
 * the order history, the fiscal data in the address book, the signed-in
 * invoice request, reorder and the guest `/facturacion`. The mock state is
 * shared by the whole run, so the tests run in file order and each one leaves
 * the data the next one expects (the fiscal data test deletes what it adds;
 * the invoice request stamps order {@link MOCK_ORDERS.toInvoice}).
 */
const baseUrl = () => {
  const url = process.env.E2E_LOCAL_BASE_URL;
  if (!url) throw new Error('E2E_LOCAL_BASE_URL is not set: the local stack did not start');
  return url;
};

const TOKEN_KEY = 'M2_VENIA_BROWSER_PERSISTENCE__signin_token';

/** The PWA envelope (`{value, timeStored, ttl}`, ttl 3600 s) PWA Studio writes for the token. */
async function signIn(page: Page): Promise<void> {
  await page.goto(`${baseUrl()}/sign-in`);
  await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), {
    key: TOKEN_KEY,
    value: JSON.stringify({
      value: JSON.stringify(MOCK_CUSTOMER_TOKEN),
      timeStored: Date.now(),
      ttl: 3600,
    }),
  });
}

const orderRow = (page: Page, number: string) =>
  page.getByRole('article', { name: `Pedido ${number}` });

test.describe.configure({ mode: 'serial' });

test.describe('order history (local stack)', () => {
  test('a guest is sent to sign in and the url to come back to is kept', async ({ page }) => {
    await page.goto(`${baseUrl()}/my-account/order-history`);
    await expect(page).toHaveURL(/\/sign-in\?from=%2Fmy-account%2Forder-history$/);
  });

  test('lists the orders newest first with their invoice badge, status and action', async ({
    page,
  }) => {
    await signIn(page);
    const response = await page.goto(`${baseUrl()}/my-account/order-history`);
    expect(response?.headers()['cache-control'] ?? '').toContain('no-store');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );
    await expect(page.getByRole('heading', { level: 1, name: 'MIS ÓRDENES' })).toBeVisible();

    const rows = page.getByRole('article', { name: /^Pedido / });
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveAccessibleName(`Pedido ${MOCK_ORDERS.toInvoice}`);

    const toInvoice = orderRow(page, MOCK_ORDERS.toInvoice);
    await expect(toInvoice.getByText('SIN FACTURAR')).toBeVisible();
    await expect(toInvoice.getByText(/^ENTREGA ESTIMADA: /)).toBeVisible();
    await expect(toInvoice.getByRole('link', { name: 'Generar factura' })).toHaveAttribute(
      'href',
      `/my-account/request-invoice/${MOCK_ORDERS.toInvoice}`,
    );

    const invoiced = orderRow(page, MOCK_ORDERS.invoiced);
    await expect(invoiced.getByText('FACTURADO')).toBeVisible();
    await expect(invoiced.getByText(MOCK_FISCAL_RFC)).toBeVisible();

    const canceled = orderRow(page, MOCK_ORDERS.canceled);
    await expect(canceled.getByText('ORDEN CANCELADA')).toBeVisible();
    await expect(canceled.getByText('Pago no recibido')).toBeVisible();
  });

  test('the PDF and XML of an invoiced order download as one zip', async ({ page }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/order-history`);
    const download = page.waitForEvent('download');
    await orderRow(page, MOCK_ORDERS.invoiced)
      .getByRole('button', { name: 'Descargar PDF y XML' })
      .click();
    expect((await download).suggestedFilename()).toBe(`factura_${MOCK_ORDERS.invoiced}.zip`);
  });

  test('expanding an order shows its items, Estafeta tracking and billing block', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/order-history`);
    const row = orderRow(page, MOCK_ORDERS.toInvoice);
    await row.getByRole('button', { name: `Detalles del pedido ${MOCK_ORDERS.toInvoice}` }).click();

    await expect(row.getByText('Gildan Heavy Cotton T-Shirt')).toBeVisible();
    await expect(row.getByText('Número de seguimiento:')).toBeVisible();
    await expect(row.getByText(`EST${MOCK_ORDERS.toInvoice}`).first()).toBeVisible();
    // The customer has saved fiscal data and the order is pending invoice.
    await expect(row.getByText('Todo está en orden')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Volver a comprar' })).toBeVisible();
  });

  test('reorder confirms the price on CHAPI and adds the product to the cart', async ({ page }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/order-history`);
    const row = orderRow(page, MOCK_ORDERS.toInvoice);
    await row.getByRole('button', { name: `Detalles del pedido ${MOCK_ORDERS.toInvoice}` }).click();
    await row.getByRole('button', { name: 'Volver a comprar' }).click();

    const dialog = page.getByRole('dialog', { name: 'Vuelve a elegir lo que compraste' });
    const add = dialog.getByRole('button', { name: 'Agregar (1)' });
    await expect(add).toBeEnabled();
    await add.click();

    await expect(page).toHaveURL(/\/cart$/);
    await expect(
      page.getByRole('listitem', { name: 'Producto 126981644035|428130345038' }),
    ).toBeVisible();
  });
});

test.describe('fiscal data (local stack)', () => {
  test('adds, edits and deletes an RFC from the address book', async ({ page }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/address-book`);
    const section = page.getByRole('region', { name: 'DIRECCIONES DE FACTURACIÓN' });
    await expect(section.getByRole('listitem', { name: MOCK_FISCAL_RFC })).toBeVisible();

    await section.getByRole('link', { name: 'Agregar RFC' }).click();
    await expect(page).toHaveURL(/\/my-account\/billing-address$/);
    await page.getByLabel(/^Tipo de persona/).selectOption('moral');
    await page.getByLabel(/^RFC/).fill('chu180101ab2');
    await expect(page.getByLabel(/^RFC/)).toHaveValue('CHU180101AB2');
    await page.getByLabel(/^Código postal/).fill('22020');
    await page.getByLabel(/^Razón social/).fill('Chupaprecios SA de CV');
    await page.getByLabel(/^Régimen fiscal/).selectOption('601');
    await page.getByLabel(/^Uso de CFDI/).selectOption('G03');
    await page.getByRole('button', { name: 'Guardar' }).click();

    await expect(page).toHaveURL(/\/my-account\/address-book$/);
    const card = page.getByRole('listitem', { name: 'CHU180101AB2' });
    await expect(card.getByText('Chupaprecios SA de CV')).toBeVisible();

    await card.getByRole('link', { name: 'Editar RFC CHU180101AB2' }).click();
    await expect(page).toHaveURL(/\/my-account\/billing-address\/\d+\?callbackUrl=/);
    await expect(page.getByLabel(/^Código postal/)).toHaveValue('22020');
    await page.getByLabel(/^Código postal/).fill('22030');
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await expect(page).toHaveURL(/\/my-account\/address-book$/);
    await expect(
      page.getByRole('listitem', { name: 'CHU180101AB2' }).getByText('22030'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Eliminar RFC CHU180101AB2' }).click();
    await page
      .getByRole('listitem', { name: 'CHU180101AB2' })
      .getByRole('button', { name: 'Eliminar', exact: true })
      .click();
    await expect(page.getByRole('listitem', { name: 'CHU180101AB2' })).toHaveCount(0);
    await expect(page.getByRole('listitem', { name: MOCK_FISCAL_RFC })).toBeVisible();
  });

  test('a wrong RFC is refused in the form', async ({ page }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/billing-address`);
    await page.getByLabel(/^Tipo de persona/).selectOption('fisica');
    await page.getByLabel(/^RFC/).fill('ABC');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('El RFC ingresado es incorrecto.')).toBeVisible();
  });
});

test.describe('signed-in invoice request (local stack)', () => {
  test('picks a SAT code, stamps the invoice and lands on the ready page', async ({ page }) => {
    await signIn(page);
    await page.goto(`${baseUrl()}/my-account/request-invoice/${MOCK_ORDERS.toInvoice}`);
    await expect(page.getByRole('heading', { level: 1, name: 'GENERAR FACTURA' })).toBeVisible();
    await expect(page.getByLabel(/^RFC/)).toHaveValue('1');
    await expect(page.getByLabel(/^Código postal/)).toHaveValue('22010');

    // No SAT code yet: the line starts in search mode (`searchSatCodes`).
    await page
      .getByRole('combobox', { name: 'Clave SAT de Gildan Heavy Cotton T-Shirt' })
      .fill('ropa');
    await page.getByRole('button', { name: /^53102500/ }).click();
    await expect(page.getByText('Ropa y accesorios')).toBeVisible();

    await page.getByLabel(/^Régimen fiscal/).selectOption('612');
    await page.getByLabel(/^Uso de CFDI/).selectOption('G03');
    await page.getByRole('button', { name: 'Generar factura' }).click();

    await expect(page).toHaveURL(new RegExp(`/my-account/invoice-ready/${MOCK_ORDERS.toInvoice}$`));
    await expect(page.getByText('¡Tu factura está lista!')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'XML', exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/\.xml$/);

    // The order history now shows the stamped invoice.
    await page.goto(`${baseUrl()}/my-account/order-history`);
    await expect(orderRow(page, MOCK_ORDERS.toInvoice).getByText('FACTURADO')).toBeVisible();
  });
});

test.describe('guest /facturacion (local stack)', () => {
  const lookup = (page: Page) => page.getByRole('region', { name: 'Orden' });

  test('a pair with no order shows the not found text', async ({ page }) => {
    await page.goto(`${baseUrl()}/facturacion`);
    await lookup(page)
      .getByLabel(/^Orden de compra/)
      .fill(MOCK_GUEST_ORDER.number);
    await lookup(page)
      .getByLabel(/^Email/)
      .fill('otra@example.mx');
    await lookup(page).getByRole('button', { name: 'Buscar Ticket' }).click();
    await expect(
      page.getByText(
        `No encontramos la orden ${MOCK_GUEST_ORDER.number}. Verifica el número de orden y el correo.`,
      ),
    ).toBeVisible();
  });

  test('lookup, fiscal data, SAT code and request end on the ready invoice', async ({ page }) => {
    await page.goto(`${baseUrl()}/facturacion`);
    await lookup(page)
      .getByLabel(/^Orden de compra/)
      .fill(MOCK_GUEST_ORDER.number);
    await lookup(page)
      .getByLabel(/^Email/)
      .fill(MOCK_GUEST_ORDER.email);
    await lookup(page).getByRole('button', { name: 'Buscar Ticket' }).click();

    const fiscal = page.getByRole('region', { name: 'Datos de facturación' });
    await expect(fiscal.getByLabel(/^Email/)).toHaveValue(MOCK_GUEST_ORDER.email);
    await fiscal.getByLabel(/^RFC/).fill(MOCK_FISCAL_RFC);
    await fiscal.getByLabel(/^Código postal/).fill('22010');
    await fiscal.getByLabel(/^Persona/).selectOption('fisica');
    await fiscal.getByLabel(/^Nombre\(s\)/).fill('Invitado Pérez');
    await fiscal.getByLabel(/^Régimen fiscal/).selectOption('612');
    await fiscal.getByLabel(/^Uso de CFDI/).selectOption('G03');
    await fiscal.getByRole('button', { name: 'Continuar' }).click();

    await expect(page.getByText('DETALLE DE LA ORDEN')).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Clave SAT de Audífonos inalámbricos' })
      .fill('ilumin');
    await page.getByRole('button', { name: /^39111500/ }).click();
    await expect(page.getByText('Iluminación de interiores')).toBeVisible();
    await page.getByRole('button', { name: 'Generar factura' }).click();

    await expect(page.getByText('¡Tu factura está lista!')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Facturar otra orden' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continuar comprando' })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
