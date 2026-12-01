// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProfileProvider } from '@/modules/account/ui/account-profile';
import { encodePersisted } from '@/modules/cart/domain/browser-persistence';
import type { BillingRecord, CustomerOrder } from '@/modules/order/domain/order';
import { OrderHistory } from '@/modules/order/ui/order-history.client';

const actions = vi.hoisted(() => ({
  listOrdersAction: vi.fn(),
  customerInvoicesAction: vi.fn(),
  estafetaTrackingAction: vi.fn(),
  fiscalDataAction: vi.fn(),
  confirmReorderAction: vi.fn(),
  addReorderItemsAction: vi.fn(),
}));
vi.mock('@/modules/order/ui/order-actions', () => actions);

const redirect = vi.hoisted(() => vi.fn());
vi.mock('@/modules/account/ui/browser-redirect', () => ({ redirectBrowser: redirect }));

const download = vi.hoisted(() => vi.fn());
vi.mock('@/shared/zip/download', () => ({ downloadBlob: download }));

const TOKEN_KEY = 'M2_VENIA_BROWSER_PERSISTENCE__signin_token';
const PROFILE = {
  firstName: 'Ana',
  middleName: '',
  lastName: 'Pérez',
  email: 'ana@example.mx',
  phone: null,
  photoUrl: null,
};

const pad = (value: number) => String(value).padStart(2, '0');
function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} 10:30:00`;
}

const money = (value: number) => ({ value, currency: 'MXN' });
const ADDRESS = {
  firstName: 'Ana',
  lastName: 'Pérez',
  street: ['Av. Revolución 1'],
  city: 'Tijuana',
  region: 'Baja California',
  postcode: '22010',
  countryCode: 'MX',
  telephone: '6643119682',
};

const order = (overrides: Partial<CustomerOrder> = {}): CustomerOrder => ({
  id: 'MTIz',
  number: '000000123',
  orderDate: daysAgo(10),
  status: 'Complete',
  items: [
    {
      id: 'i1',
      name: 'Camisa',
      sku: 'B0ABC',
      urlKey: 'ebay-b0abc-camisa',
      salePrice: money(199.5),
      options: [{ label: 'Talla', value: 'M' }],
      quantity: 2,
    },
  ],
  billingAddress: ADDRESS,
  shippingAddress: ADDRESS,
  billingData: [],
  invoiceIds: ['1'],
  paymentMethods: ['OXXO'],
  trackingNumber: null,
  shippingMethod: 'Estafeta',
  purchaseOrder: 'PO-7',
  totals: {
    subtotal: money(399),
    discounts: [],
    tax: money(55.03),
    shipping: money(0),
    grandTotal: money(389),
  },
  ...overrides,
});

const record = (overrides: Partial<BillingRecord> = {}): BillingRecord => ({
  status: 'pending',
  uuid: null,
  rfc: null,
  pdf: null,
  cfdiXml: null,
  orderIncrementId: '000000123',
  errorMessage: null,
  ...overrides,
});

const page = (orders: CustomerOrder[], totalPages = 1, currentPage = 1) => ({
  status: 'ok',
  page: { orders, currentPage, totalPages, totalCount: orders.length },
});

function renderHistory() {
  window.localStorage.setItem(TOKEN_KEY, encodePersisted('a.b.c', Date.now()));
  return render(
    <AccountProfileProvider profile={PROFILE} token="a.b.c">
      <OrderHistory />
    </AccountProfileProvider>,
  );
}

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  actions.fiscalDataAction.mockResolvedValue({ status: 'ok', hasFiscalData: false });
  actions.estafetaTrackingAction.mockResolvedValue({ status: 'ok', tracking: null });
  actions.customerInvoicesAction.mockResolvedValue({ status: 'ok', invoices: [record()] });
  redirect.mockReset();
  download.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OrderHistory', () => {
  it('shows the legacy empty state', async () => {
    actions.listOrdersAction.mockResolvedValue(page([]));
    renderHistory();

    expect(
      await screen.findByRole('heading', { name: '¡Tu historial de ordenes está esperando!' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'MIS ÓRDENES' })).toBeTruthy();
    expect(
      screen.getByText(
        'Parece que aún no has realizado ninguna compra con nosotros. Una vez que hagas tu primer pedido, podrás hacer seguimiento de su estado y revisarlo aquí.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir al inicio' }).getAttribute('href')).toBe('/');
    expect(actions.listOrdersAction).toHaveBeenCalledWith({ token: 'a.b.c', currentPage: 1 });
  });

  it('shows the account load error when the orders cannot be read', async () => {
    actions.listOrdersAction.mockResolvedValue({ status: 'failed' });
    renderHistory();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.',
    );
  });

  it('shows a row with its number, date, badges, status and invoice action', async () => {
    actions.listOrdersAction.mockResolvedValue(page([order()]));
    renderHistory();

    const row = within(await screen.findByRole('article', { name: 'Pedido 000000123' }));
    expect(row.getByText(/^Pedido realizado: \d{1,2} DE [A-Z]+ DE \d{4}$/)).toBeTruthy();
    expect(row.getByText('SIN FACTURAR')).toBeTruthy();
    expect(row.getByText(/^ENTREGA ESTIMADA: \d{1,2} DE [A-Z]+$/)).toBeTruthy();
    expect(row.getByRole('link', { name: 'Generar factura' }).getAttribute('href')).toBe(
      '/my-account/request-invoice/000000123',
    );
    // Details are only read on expand.
    expect(actions.customerInvoicesAction).not.toHaveBeenCalled();
    expect(actions.estafetaTrackingAction).not.toHaveBeenCalled();
  });

  it('reads Estafeta for a complete order with tracking and shows the delivered date', async () => {
    actions.listOrdersAction.mockResolvedValue(page([order({ trackingNumber: 'EST123' })]));
    actions.estafetaTrackingAction.mockResolvedValue({
      status: 'ok',
      tracking: {
        trackingNumber: 'EST123',
        status: 'ENTREGADO',
        signedBy: null,
        deliveryDate: '2026-08-12',
        deliveryTime: null,
        deliveryLocation: null,
        progress: [],
      },
    });
    renderHistory();
    expect(await screen.findByText('ENTREGADO: 12 DE AGOSTO')).toBeTruthy();
    expect(actions.estafetaTrackingAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      incrementId: '000000123',
    });
  });

  it('expands a row into its details and the billing block asking for fiscal data', async () => {
    actions.listOrdersAction.mockResolvedValue(page([order()]));
    actions.estafetaTrackingAction.mockResolvedValue({
      status: 'ok',
      tracking: {
        trackingNumber: 'EST123',
        status: 'EN_TRANSITO',
        signedBy: 'SOE: JUAN',
        deliveryDate: '2026-08-12',
        deliveryTime: '13:45:00',
        deliveryLocation: 'TIJUANA',
        progress: [],
      },
    });
    renderHistory();

    const toggle = await screen.findByRole('button', { name: 'Detalles del pedido 000000123' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    expect(await screen.findByText('¿Qué necesito para facturar?')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Agregar datos de facturación' }).getAttribute('href'),
    ).toBe('/my-account/billing-address?callbackUrl=/my-account/order-history');
    for (const text of [
      'Detalle de la orden',
      'Camisa',
      'Talla: M',
      'Cantidad : 2',
      'Seguimiento de la orden',
      'Método de envío',
      'Número de seguimiento:',
      'EST123',
      'Estado:',
      'EN_TRANSITO',
      'Fecha y lugar:',
      '12/08/2026 a las 13:45 en TIJUANA',
      'Firmado por:',
      'JUAN',
      'Dirección de envío',
      'Tijuana, Baja California 22010 MX',
      'Método de Pago',
      'OXXO',
      'Total del pedido',
      'Orden de compra / PO',
      'PO-7',
      'Facturación',
      'RFC (Registro Federal de Contribuyentes)',
    ]) {
      expect(screen.getAllByText(text).length, text).toBeGreaterThan(0);
    }
    expect(actions.customerInvoicesAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      incrementId: '000000123',
    });
  });

  it('offers Generar factura in the details when fiscal data is saved', async () => {
    actions.listOrdersAction.mockResolvedValue(page([order()]));
    actions.fiscalDataAction.mockResolvedValue({ status: 'ok', hasFiscalData: true });
    renderHistory();
    fireEvent.click(await screen.findByRole('button', { name: 'Detalles del pedido 000000123' }));
    expect(await screen.findByText('Todo está en orden')).toBeTruthy();
  });

  it('offers Volver a comprar in the details of Complete and Processing orders only', async () => {
    actions.listOrdersAction.mockResolvedValue(
      page([
        order(),
        order({ id: 'MTI0', number: '000000124', status: 'Processing' }),
        order({ id: 'MTI1', number: '000000125', status: 'Pending' }),
      ]),
    );
    renderHistory();
    for (const number of ['000000123', '000000124', '000000125']) {
      fireEvent.click(await screen.findByRole('button', { name: `Detalles del pedido ${number}` }));
    }
    const offered = (number: string) =>
      within(screen.getByRole('article', { name: `Pedido ${number}` })).queryByRole('button', {
        name: 'Volver a comprar',
      });
    expect(offered('000000123')).toBeTruthy();
    expect(offered('000000124')).toBeTruthy();
    expect(offered('000000125')).toBeNull();
  });

  it('downloads the invoice zip from the row', async () => {
    const invoiced = record({
      status: 'completed',
      uuid: 'U-1',
      rfc: 'XAXX010101000',
      pdf: 'JVBERg==',
      cfdiXml: '<cfdi/>',
    });
    actions.listOrdersAction.mockResolvedValue(page([order({ billingData: [invoiced] })]));
    renderHistory();

    const row = within(await screen.findByRole('article', { name: 'Pedido 000000123' }));
    expect(row.getByText('FACTURADO')).toBeTruthy();
    expect(row.getByText('XAXX010101000')).toBeTruthy();
    fireEvent.click(row.getByRole('button', { name: 'Descargar PDF y XML' }));
    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = download.mock.calls[0] as [Blob, string];
    expect(name).toBe('factura_000000123.zip');
    expect(blob.type).toBe('application/zip');
  });

  it('loads the next page when the sentinel becomes visible', async () => {
    let notify: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof notify) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    actions.listOrdersAction
      .mockResolvedValueOnce(page([order()], 2, 1))
      .mockResolvedValueOnce(page([order({ id: 'MTI0', number: '000000124' })], 2, 2));
    renderHistory();

    await screen.findByRole('article', { name: 'Pedido 000000123' });
    await act(async () => notify?.([{ isIntersecting: true }]));
    expect(await screen.findByRole('article', { name: 'Pedido 000000124' })).toBeTruthy();
    expect(actions.listOrdersAction).toHaveBeenLastCalledWith({ token: 'a.b.c', currentPage: 2 });
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('clears the token and sends a rejected session to sign-in', async () => {
    actions.listOrdersAction.mockResolvedValue({ status: 'not_authorized' });
    renderHistory();
    await vi.waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/sign-in?from=%2Fmy-account%2Forder-history'),
    );
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
