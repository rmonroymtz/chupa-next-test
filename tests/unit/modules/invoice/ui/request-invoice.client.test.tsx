// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingRecord } from '@/modules/billing/application/ports';
import { AccountProfileProvider } from '@/modules/account/ui/account-profile';
import type { InvoiceItem } from '@/modules/invoice/domain/invoice';
import { RequestInvoice } from '@/modules/invoice/ui/request-invoice.client';

const actions = vi.hoisted(() => ({
  loadInvoiceRequestAction: vi.fn(),
  invoiceFilesAction: vi.fn(),
  searchSatCodesAction: vi.fn(),
  updateSatCodeAction: vi.fn(),
  requestInvoiceAction: vi.fn(),
}));
vi.mock('@/modules/invoice/ui/invoice-actions', () => actions);

const redirect = vi.hoisted(() => vi.fn());
vi.mock('@/modules/account/ui/browser-redirect', () => ({ redirectBrowser: redirect }));

const PROFILE = {
  firstName: 'Ana',
  middleName: '',
  lastName: 'Pérez',
  email: 'ana@example.mx',
  phone: null,
  photoUrl: null,
};
const record = (
  id: number,
  rfc: string,
  overrides: Partial<BillingRecord> = {},
): BillingRecord => ({
  id,
  rfc,
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: `2201${id}`,
  usoCfdi: 'G03',
  email: '',
  isDefault: false,
  createdAt: '',
  updatedAt: '',
  ...overrides,
});
const item = (overrides: Partial<InvoiceItem> = {}): InvoiceItem => ({
  id: '1',
  sku: 'SKU-1',
  name: 'Laptop',
  quantity: 1,
  rowTotal: 100,
  satSuggestions: [{ code: '43211500', description: 'Computadoras', confidence: 1, rank: 1 }],
  selectedSatCode: '43211500',
  selectedSatDescription: 'Computadoras',
  ...overrides,
});
const LOADED = {
  status: 'ok',
  order: {
    incrementId: '000012',
    orderDate: '2026-11-01 10:00:00',
    canRequestInvoice: true,
    items: [item()],
  },
  issuer: {
    name: 'Chupaprecios SA',
    rfc: 'CHU010101AA1',
    address: 'Av. Uno 10',
    city: 'Tijuana, BC',
    lugarExpedicion: '22000 Tijuana',
    regimenFiscal: '601',
    logoBase64: '',
  },
  records: [record(4, 'AAA010101AA1'), record(9, 'BBB010101BB1')],
  regimenes: [
    { code: '601', label: 'General de Ley', fisica: false, moral: true, usos: ['G03', 'S01'] },
  ],
  usosCfdi: [
    { code: 'G03', label: 'Gastos en general', fisica: true, moral: true },
    { code: 'S01', label: 'Sin efectos fiscales', fisica: true, moral: true },
  ],
};

function renderPage(entityId: string | null = null) {
  return render(
    <AccountProfileProvider profile={PROFILE} token="a.b.c">
      <RequestInvoice incrementId="000012" entityId={entityId} />
    </AccountProfileProvider>,
  );
}

const select = (label: RegExp) => screen.getByLabelText(label) as HTMLSelectElement;
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  actions.loadInvoiceRequestAction.mockResolvedValue(LOADED);
  redirect.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('RequestInvoice', () => {
  it('shows the issuer, the receiver and the products', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'GENERAR FACTURA' })).toBeTruthy();
    expect(screen.getByText('EMISOR')).toBeTruthy();
    expect(screen.getByText('Lugar de Expedición: 22000 Tijuana')).toBeTruthy();
    expect(screen.getByText('Régimen Fiscal: 601')).toBeTruthy();
    for (const header of ['Cant.', 'Clave SAT', 'Descripción SAT', 'Descripción', 'Total']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    }
    expect(actions.loadInvoiceRequestAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      incrementId: '000012',
    });
  });

  it('preselects the entity_id record, else the first, with forma de pago 99', async () => {
    renderPage('9');
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    expect(select(/^RFC/).value).toBe('9');
    expect((screen.getByLabelText(/Código postal/) as HTMLInputElement).value).toBe('22019');
    expect((screen.getByLabelText(/Código postal/) as HTMLInputElement).readOnly).toBe(true);
    expect(select(/Forma de pago/).value).toBe('99');
    expect(select(/Régimen fiscal/).value).toBe('601');
    expect(select(/Uso de CFDI/).value).toBe('G03');
    cleanup();
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    expect(select(/^RFC/).value).toBe('4');
  });

  it('links Agregar RFC and Editar RFC to the fiscal data form coming back here', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    const callback = encodeURIComponent('/my-account/request-invoice/000012');
    expect(screen.getByRole('link', { name: 'Agregar RFC' }).getAttribute('href')).toBe(
      `/my-account/billing-address?callbackUrl=${callback}`,
    );
    expect(screen.getByRole('link', { name: 'Editar RFC' }).getAttribute('href')).toBe(
      `/my-account/billing-address/4?callbackUrl=${callback}`,
    );
  });

  it('asks for an RFC when there is no fiscal data', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({ ...LOADED, records: [] });
    renderPage();
    expect(await screen.findByText(/Derivado disposiciones fiscales/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Agregar RFC' })).toBeTruthy();
  });

  it('shows the empty products text', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({
      ...LOADED,
      order: { ...LOADED.order, items: [] },
    });
    renderPage();
    expect(await screen.findByText('No hay productos disponibles')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Generar factura' })).toBeNull();
  });

  it('stops with the missing SAT codes message', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({
      ...LOADED,
      order: {
        ...LOADED.order,
        items: [
          item({ selectedSatCode: '', sku: 'A' }),
          item({ selectedSatCode: '', sku: 'B' }),
          item({ sku: 'C' }),
        ],
      },
    });
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    submit();
    expect(await screen.findByText('Faltan códigos SAT en 2 producto(s)')).toBeTruthy();
    expect(actions.requestInvoiceAction).not.toHaveBeenCalled();
  });

  it('sends the selection and goes to ready on a completed stamp', async () => {
    actions.requestInvoiceAction.mockResolvedValue({ status: 'ready' });
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    fireEvent.change(select(/Forma de pago/), { target: { value: '04' } });
    submit();
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/my-account/invoice-ready/000012'));
    expect(actions.requestInvoiceAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      incrementId: '000012',
      billingDataId: 4,
      regimenFiscal: '601',
      usoCfdi: 'G03',
      formaPago: '04',
    });
  });

  it('goes to processing on another non-error status', async () => {
    actions.requestInvoiceAction.mockResolvedValue({ status: 'processing' });
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    submit();
    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/my-account/invoice-processing/000012'),
    );
  });

  it('shows the fiscal data, CFDI and stamp errors', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });

    actions.requestInvoiceAction.mockResolvedValueOnce({
      status: 'invalid_fiscal_data',
      message: 'RFC cancelado',
    });
    submit();
    expect(await screen.findByText('RFC cancelado')).toBeTruthy();

    actions.requestInvoiceAction.mockResolvedValueOnce({ status: 'cfdi_not_allowed' });
    submit();
    expect(await screen.findByText(/El uso CFDI ingresado es incorrecto/)).toBeTruthy();

    actions.requestInvoiceAction.mockResolvedValueOnce({
      status: 'stamp_failed',
      message: 'El PAC rechazó el comprobante',
    });
    submit();
    expect(await screen.findByText('El PAC rechazó el comprobante')).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('redirects on load when the order is stamped or cannot be invoiced', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({ status: 'redirect', to: 'ready' });
    renderPage();
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/my-account/invoice-ready/000012'));
    cleanup();
    redirect.mockReset();
    actions.loadInvoiceRequestAction.mockResolvedValue({ status: 'redirect', to: 'processing' });
    renderPage();
    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/my-account/invoice-processing/000012'),
    );
  });

  it('drops the session on not_authorized', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({ status: 'not_authorized' });
    renderPage();
    await waitFor(() => expect(redirect).toHaveBeenCalledTimes(1));
    expect(redirect.mock.calls[0]?.[0]).toContain('/sign-in');
    expect(decodeURIComponent(String(redirect.mock.calls[0]?.[0]))).toContain(
      '/my-account/request-invoice/000012',
    );
  });

  it('shows the load error', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({ status: 'failed' });
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('updates a SAT code from the suggestions', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({
      ...LOADED,
      order: {
        ...LOADED.order,
        items: [
          item({
            satSuggestions: [
              { code: '43211500', description: 'Computadoras', confidence: 1, rank: 1 },
              { code: '43211501', description: 'Servidores', confidence: 0.5, rank: 2 },
            ],
          }),
        ],
      },
    });
    actions.updateSatCodeAction.mockResolvedValue({
      status: 'ok',
      items: [item({ selectedSatCode: '43211501', selectedSatDescription: 'Servidores' })],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'GENERAR FACTURA' });
    fireEvent.change(screen.getByLabelText('Clave SAT de Laptop'), {
      target: { value: '43211501' },
    });
    await waitFor(() =>
      expect(actions.updateSatCodeAction).toHaveBeenCalledWith({
        token: 'a.b.c',
        incrementId: '000012',
        sku: 'SKU-1',
        code: '43211501',
      }),
    );
  });

  it('searches SAT codes after a pause, only from 2 characters', async () => {
    actions.loadInvoiceRequestAction.mockResolvedValue({
      ...LOADED,
      order: {
        ...LOADED.order,
        items: [item({ satSuggestions: [], selectedSatCode: '', selectedSatDescription: '' })],
      },
    });
    actions.searchSatCodesAction.mockResolvedValue({
      status: 'ok',
      codes: [{ code: '43211500', description: '43211500 - Computadoras', campo1: '' }],
    });
    renderPage();
    const input = await screen.findByPlaceholderText('Buscar clave SAT...');
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: 'c' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(actions.searchSatCodesAction).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'co' } });
    fireEvent.change(input, { target: { value: 'com' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(actions.searchSatCodesAction).toHaveBeenCalledTimes(1);
    expect(actions.searchSatCodesAction).toHaveBeenCalledWith({ token: 'a.b.c', query: 'com' });
    vi.useRealTimers();
    expect(await screen.findByText('Computadoras')).toBeTruthy();
  });
});
