// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GuestInvoiceAccess,
  GuestOrder,
  GuestOrderItem,
} from '@/modules/invoice/domain/guest-invoice';
import { GuestInvoicePage } from '@/modules/invoice/ui/guest/guest-invoice-page.client';

const actions = vi.hoisted(() => ({
  lookupGuestOrderAction: vi.fn(),
  validateGuestFiscalDataAction: vi.fn(),
  updateGuestSatCodeAction: vi.fn(),
  requestGuestInvoiceAction: vi.fn(),
  guestInvoiceIssuerAction: vi.fn(),
  searchGuestSatCodesAction: vi.fn(),
}));
vi.mock('@/modules/invoice/ui/guest/guest-invoice-actions', () => actions);

const billing = vi.hoisted(() => ({ getBillingCatalogsAction: vi.fn() }));
vi.mock('@/modules/billing/ui/billing-actions', () => billing);

const download = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('@/shared/zip/download', () => download);

const EMAIL = 'ana@example.mx';
const item = (overrides: Partial<GuestOrderItem> = {}): GuestOrderItem => ({
  id: 'SKU-1',
  sku: 'SKU-1',
  name: 'Laptop',
  quantity: 1,
  rowTotal: 1999.5,
  price: { value: 1999.5, currency: 'MXN' },
  imageUrl: null,
  satSuggestions: [{ code: '43211500', description: 'Computadoras', confidence: 1, rank: 1 }],
  selectedSatCode: '43211500',
  selectedSatDescription: 'Computadoras',
  ...overrides,
});
const order = (overrides: Partial<GuestOrder> = {}): GuestOrder => ({
  number: '000777',
  orderDate: '2026-11-01 10:00:00',
  status: 'Complete',
  hasAccessToken: true,
  items: [item()],
  totals: {
    subtotal: { value: 1999.5, currency: 'MXN' },
    shipping: null,
    grandTotal: { value: 1999.5, currency: 'MXN' },
    discounts: [],
  },
  ...overrides,
});
const access = (overrides: Partial<GuestInvoiceAccess> = {}): GuestInvoiceAccess => ({
  status: 'ELIGIBLE',
  invoiceMaxDays: 60,
  savedFiscalData: null,
  invoices: [],
  requestStatus: null,
  ...overrides,
});
const found = (accessOverrides: Partial<GuestInvoiceAccess> = {}, orderOverrides = {}) => ({
  status: 'found',
  order: order(orderOverrides),
  access: access(accessOverrides),
});

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  billing.getBillingCatalogsAction.mockReset().mockResolvedValue({
    status: 'ok',
    regimenes: [
      { code: '612', label: 'Personas Físicas', fisica: true, moral: false, usos: ['G03'] },
    ],
    usosCfdi: [{ code: 'G03', label: 'Gastos en general', fisica: true, moral: true }],
  });
  actions.guestInvoiceIssuerAction.mockResolvedValue({ status: 'ok', issuer: null });
  download.downloadBlob.mockReset();
});
afterEach(cleanup);

function field(name: RegExp): HTMLInputElement {
  return screen.getByLabelText(name);
}

async function lookup(result: unknown, number = '000777', email = EMAIL): Promise<void> {
  actions.lookupGuestOrderAction.mockResolvedValueOnce(result);
  fireEvent.change(field(/^Orden de compra/), { target: { value: number } });
  fireEvent.change(screen.getAllByLabelText(/^Email/)[0] as HTMLElement, {
    target: { value: email },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar Ticket' }));
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'Buscar Ticket' }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
}

async function fillFiscalForm(): Promise<void> {
  await waitFor(() => expect(billing.getBillingCatalogsAction).toHaveBeenCalled());
  fireEvent.change(field(/^RFC/), { target: { value: 'pepa800101ab1' } });
  fireEvent.change(field(/^Código postal/), { target: { value: '22010' } });
  fireEvent.change(field(/^Persona/), { target: { value: 'fisica' } });
  fireEvent.change(field(/^Nombre\(s\)/), { target: { value: 'Ana Pérez' } });
  await waitFor(() =>
    expect(screen.getByRole('option', { name: 'Personas Físicas' })).toBeTruthy(),
  );
  fireEvent.change(field(/^Régimen fiscal/), { target: { value: '612' } });
  fireEvent.change(field(/^Uso de CFDI/), { target: { value: 'G03' } });
}

async function reachDetail(): Promise<void> {
  render(<GuestInvoicePage />);
  await lookup(found());
  await fillFiscalForm();
  actions.validateGuestFiscalDataAction.mockResolvedValueOnce({ status: 'valid' });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByText('RECEPTOR');
}

describe('guest invoice page: tabs and lookup', () => {
  it('switches tabs: title follows, the consult tab shows the help panel instead of the form', async () => {
    render(<GuestInvoicePage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Generar factura');
    expect(
      screen.getByRole('button', { name: 'Generar Factura' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Consultar Factura' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Consultar factura');
    expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull();
    expect(screen.getByText('¿Cómo buscar tu # de orden?')).toBeTruthy();
  });

  it('a tab switch drops the order looked up on the other tab', async () => {
    render(<GuestInvoicePage />);
    await lookup(found());
    expect(screen.getByText('ORDEN ENCONTRADA')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Consultar Factura' }));
    expect(screen.queryByText('ORDEN ENCONTRADA')).toBeNull();
    expect(field(/^Orden de compra/).value).toBe('');
  });

  it('looks up with the trimmed pair and shows the order with the form enabled (ELIGIBLE)', async () => {
    render(<GuestInvoicePage />);
    await lookup(found(), ' 000777 ', ` ${EMAIL} `);
    expect(actions.lookupGuestOrderAction).toHaveBeenCalledWith({
      orderNumber: '000777',
      email: EMAIL,
    });
    expect(screen.getByText('ORDEN ENCONTRADA')).toBeTruthy();
    expect(screen.getByText('Cantidad: 1')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getAllByLabelText(/^Email/)[1] as HTMLInputElement).value).toBe(EMAIL);
  });

  it('announces DATA_MISMATCH / no order with the number and the not found help', async () => {
    render(<GuestInvoicePage />);
    await lookup({ status: 'not_found' }, 'A-99');
    expect(
      screen.getByText('No encontramos la orden A-99. Verifica el número de orden y el correo.'),
    ).toBeTruthy();
    expect(screen.getByText('¡No encontramos ninguna orden!')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('rejects a bad email or order number without calling Magento', async () => {
    render(<GuestInvoicePage />);
    fireEvent.change(field(/^Orden de compra/), { target: { value: '000777' } });
    fireEvent.change(screen.getAllByLabelText(/^Email/)[0] as HTMLElement, {
      target: { value: 'ana@example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar Ticket' }));
    expect(
      await screen.findByText(
        'Introduce una dirección de correo electrónico válida (ej., usuario@ejemplo.com).',
      ),
    ).toBeTruthy();
    fireEvent.change(field(/^Orden de compra/), { target: { value: '../7' } });
    fireEvent.change(screen.getAllByLabelText(/^Email/)[0] as HTMLElement, {
      target: { value: EMAIL },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar Ticket' }));
    expect(
      await screen.findByText(
        'No encontramos la orden ../7. Verifica el número de orden y el correo.',
      ),
    ).toBeTruthy();
    expect(actions.lookupGuestOrderAction).not.toHaveBeenCalled();
  });

  it('shows a retry message when the lookup fails', async () => {
    render(<GuestInvoicePage />);
    await lookup({ status: 'failed' });
    expect(screen.getByText('No pudimos buscar tu orden. Inténtalo de nuevo.')).toBeTruthy();
  });
});

describe('guest invoice page: access statuses', () => {
  it('PENDING_PAYMENT: lookup message, help copy instead of the summary, form locked', async () => {
    render(<GuestInvoicePage />);
    await lookup(found({ status: 'PENDING_PAYMENT' }));
    expect(
      screen.getByText(
        'Todavía no recibimos el pago de esta orden. Podrás facturarla en cuanto se confirme.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('¡Pago en proceso de validación!')).toBeTruthy();
    expect(screen.queryByText('ORDEN ENCONTRADA')).toBeNull();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('ORDER_CANCELLED: lookup message and the no longer billable help', async () => {
    render(<GuestInvoicePage />);
    await lookup(found({ status: 'ORDER_CANCELLED' }));
    expect(
      screen.getByText(
        'Esta orden se canceló porque no recibimos el pago, así que no puede facturarse.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('El tiempo para facturar online venció')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('WINDOW_EXPIRED: the expired window help and the form locked', async () => {
    render(<GuestInvoicePage />);
    await lookup(found({ status: 'WINDOW_EXPIRED' }));
    expect(screen.getByText('¡Tenemos una noticia para ti!')).toBeTruthy();
    expect(screen.getByText('El tiempo para facturar online venció')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('INVOICE_IN_PROGRESS: the invoice on its way help and the form locked', async () => {
    render(<GuestInvoicePage />);
    await lookup(found({ status: 'INVOICE_IN_PROGRESS' }));
    expect(screen.getByText('¡Tu Factura está en camino!')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('ALREADY_INVOICED: the access panel replaces the form on both tabs, with downloads', async () => {
    const invoices = [
      {
        status: 'completed',
        uuid: 'UUID-1',
        rfc: null,
        pdf: 'JVBERi0=',
        cfdiXml: null,
        timbreXml: '<t/>',
        zip: null,
        invoiceId: null,
      },
    ];
    render(<GuestInvoicePage />);
    await lookup(found({ status: 'ALREADY_INVOICED', invoices }));
    expect(screen.getByText('¡Descarga tu factura!')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Descargar XML' }));
    const [blob, name] = download.downloadBlob.mock.calls[0] as [Blob, string];
    expect(name).toBe('UUID-1.xml');
    expect(await blob.text()).toBe('<t/>');

    fireEvent.click(screen.getByRole('button', { name: 'Consultar Factura' }));
    await lookup(found({ status: 'ALREADY_INVOICED', invoices }));
    expect(screen.getByText('¡Descarga tu factura!')).toBeTruthy();
  });

  it('prefills the form with the saved fiscal data of the email', async () => {
    render(<GuestInvoicePage />);
    await waitFor(() =>
      expect(billing.getBillingCatalogsAction).toHaveBeenCalledWith({ token: null }),
    );
    await lookup(
      found({
        savedFiscalData: {
          rfc: 'PEPA800101AB1',
          razonSocial: 'Ana Pérez',
          personType: 'fisica',
          regimenFiscal: '612',
          postcode: '22010',
          usoCfdi: 'G03',
          formaPago: '04',
        },
      }),
    );
    expect(field(/^RFC/).value).toBe('PEPA800101AB1');
    expect(field(/^Forma de pago/).value).toBe('04');
  });
});

describe('guest invoice page: fiscal form', () => {
  it('validates the data with the order number and the lookup email, then opens the detail', async () => {
    await reachDetail();
    expect(actions.validateGuestFiscalDataAction).toHaveBeenCalledWith({
      orderNumber: '000777',
      email: EMAIL,
      rfc: 'PEPA800101AB1',
      name: 'Ana Pérez',
      postcode: '22010',
      regimenFiscal: '612',
      usoCfdi: 'G03',
    });
    expect(field(/^Forma de pago/).value).toBe('99 - Por definir');
  });

  it('shows the SAT message when the code is not "200", and the CFDI error', async () => {
    render(<GuestInvoicePage />);
    await lookup(found());
    await fillFiscalForm();
    actions.validateGuestFiscalDataAction.mockResolvedValueOnce({
      status: 'invalid',
      message: 'RFC no registrado en el SAT',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText('RFC no registrado en el SAT')).toBeTruthy();
    actions.validateGuestFiscalDataAction.mockResolvedValueOnce({ status: 'cfdi_not_allowed' });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(
      await screen.findByText(
        'El uso CFDI ingresado es incorrecto, no existe la clave o no corresponde al del contribuyente que tiene registrado en el SAT',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('RECEPTOR')).toBeNull();
  });

  it('requires every field and checks the RFC before calling Magento', async () => {
    render(<GuestInvoicePage />);
    await lookup(found());
    fireEvent.change(field(/^RFC/), { target: { value: 'ABC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText('El RFC ingresado es incorrecto.')).toBeTruthy();
    expect(screen.getAllByText('Este campo es obligatorio').length).toBeGreaterThan(0);
    expect(actions.validateGuestFiscalDataAction).not.toHaveBeenCalled();
  });

  it('links the terms and the privacy notice', async () => {
    render(<GuestInvoicePage />);
    expect(screen.getByRole('link', { name: 'Términos, condiciones' }).getAttribute('href')).toBe(
      '/terminos-y-condiciones',
    );
    expect(screen.getByRole('link', { name: 'Aviso de privacidad' }).getAttribute('href')).toBe(
      '/aviso-privacidad',
    );
  });
});

describe('guest invoice page: detail and result', () => {
  it('stops on missing SAT codes', async () => {
    render(<GuestInvoicePage />);
    await lookup(found({}, { items: [item({ selectedSatCode: '', satSuggestions: [] })] }));
    await fillFiscalForm();
    actions.validateGuestFiscalDataAction.mockResolvedValueOnce({ status: 'valid' });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByText('RECEPTOR');
    fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));
    expect(await screen.findByText('Faltan códigos SAT en 1 producto(s)')).toBeTruthy();
    expect(actions.requestGuestInvoiceAction).not.toHaveBeenCalled();
  });

  it('a completed request shows the ready result with raw or base64 XML downloads', async () => {
    await reachDetail();
    actions.requestGuestInvoiceAction.mockResolvedValueOnce({
      status: 'requested',
      invoice: { completed: true, invoiceId: 'INV-1', pdfBase64: 'JVBERi0=', xmlBase64: '<cfdi/>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));
    expect(await screen.findByText('¡Tu factura está lista!')).toBeTruthy();
    expect(actions.requestGuestInvoiceAction).toHaveBeenCalledWith({
      orderNumber: '000777',
      email: EMAIL,
      rfc: 'PEPA800101AB1',
      razonSocial: 'Ana Pérez',
      postcode: '22010',
      regimenFiscal: '612',
      usoCfdi: 'G03',
      formaPago: '99',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar XML' }));
    const [raw, rawName] = download.downloadBlob.mock.calls[0] as [Blob, string];
    expect(rawName).toBe('INV-1.xml');
    expect(await raw.text()).toBe('<cfdi/>');
  });

  it('decodes a base64 XML', async () => {
    await reachDetail();
    actions.requestGuestInvoiceAction.mockResolvedValueOnce({
      status: 'requested',
      invoice: {
        completed: true,
        invoiceId: '',
        pdfBase64: 'JVBERi0=',
        xmlBase64: btoa('<cfdi/>'),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));
    await screen.findByText('¡Tu factura está lista!');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar XML' }));
    const [blob, name] = download.downloadBlob.mock.calls[0] as [Blob, string];
    expect(name).toBe('000777.xml');
    expect(await blob.text()).toBe('<cfdi/>');
  });

  it('an accepted request without documents is on its way; "Facturar otra orden" resets', async () => {
    await reachDetail();
    actions.requestGuestInvoiceAction.mockResolvedValueOnce({
      status: 'requested',
      invoice: { completed: false, invoiceId: '', pdfBase64: null, xmlBase64: null },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));
    expect(await screen.findByText('¡Tu factura está en camino!')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull();
    expect(screen.getByRole('link', { name: /Continuar comprando/ }).getAttribute('href')).toBe(
      '/',
    );
    fireEvent.click(screen.getByRole('button', { name: /Facturar otra orden/ }));
    expect(field(/^Orden de compra/).value).toBe('');
    expect(screen.queryByText('ORDEN ENCONTRADA')).toBeNull();
    expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows a rejected request message and goes back to edit the fiscal data', async () => {
    await reachDetail();
    actions.requestGuestInvoiceAction.mockResolvedValueOnce({
      status: 'rejected',
      message: 'RFC bloqueado',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generar factura' }));
    expect(await screen.findByText('RFC bloqueado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar datos fiscales' }));
    expect(field(/^RFC/).value).toBe('PEPA800101AB1');
    expect(field(/^Orden de compra/).value).toBe('000777');
  });

  it('writes a confirmed SAT code onto the line', async () => {
    await reachDetail();
    actions.updateGuestSatCodeAction.mockResolvedValueOnce({
      status: 'ok',
      sku: 'SKU-1',
      code: '43211501',
      description: 'Laptops',
    });
    const table = screen.getByRole('table');
    fireEvent.click(within(table).getByLabelText('Otra clave SAT'));
    vi.useFakeTimers();
    try {
      actions.searchGuestSatCodesAction.mockResolvedValueOnce({
        status: 'ok',
        codes: [{ code: '43211501', description: '43211501 - Laptops', campo1: '' }],
      });
      fireEvent.change(within(table).getByRole('combobox', { name: 'Clave SAT de Laptop' }), {
        target: { value: 'lap' },
      });
      await vi.advanceTimersByTimeAsync(600);
    } finally {
      vi.useRealTimers();
    }
    expect(actions.searchGuestSatCodesAction).toHaveBeenCalledWith({ query: 'lap' });
    fireEvent.click(await within(table).findByRole('button', { name: /43211501/ }));
    await waitFor(() =>
      expect(actions.updateGuestSatCodeAction).toHaveBeenCalledWith({
        orderNumber: '000777',
        email: EMAIL,
        sku: 'SKU-1',
        code: '43211501',
      }),
    );
    expect(await within(table).findByText('Laptops')).toBeTruthy();
  });
});
