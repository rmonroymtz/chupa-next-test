import { describe, expect, it, vi } from 'vitest';
import {
  guestFiscalInputSchema,
  guestOrderKeySchema,
  guestRequestInputSchema,
  guestSatCodeInputSchema,
  guestSatSearchInputSchema,
} from '@/modules/invoice/application/invoice-input';
import { createGuestInvoiceService } from '@/modules/invoice/application/guest-invoice-service';
import { InvoiceGatewayError, type GuestInvoiceGateway } from '@/modules/invoice/application/ports';
import type { GuestInvoiceAccess, GuestOrder } from '@/modules/invoice/domain/guest-invoice';
import { createCapturingObservability } from '../../../../support/observability';

const EMAIL = 'ana.secret@example.mx';
const NUMBER = '000777';
const RFC = 'ABC010101AB1';
const KEY = { orderNumber: NUMBER, email: EMAIL };
const ORDER: GuestOrder = {
  number: NUMBER,
  orderDate: '2026-11-01 10:00:00',
  status: 'Complete',
  hasAccessToken: true,
  items: [],
  totals: { subtotal: null, shipping: null, grandTotal: null, discounts: [] },
};
const ACCESS: GuestInvoiceAccess = {
  status: 'ELIGIBLE',
  invoiceMaxDays: 60,
  savedFiscalData: null,
  invoices: [],
  requestStatus: null,
};

function gatewayWith(overrides: Partial<GuestInvoiceGateway> = {}): GuestInvoiceGateway {
  return {
    getGuestOrder: vi.fn().mockResolvedValue(ORDER),
    getGuestInvoiceAccess: vi.fn().mockResolvedValue(ACCESS),
    validateGuestFiscalData: vi
      .fn()
      .mockResolvedValue({ code: '200', message: 'OK', valid: true, allowedUsosCfdi: ['G03'] }),
    updateGuestSatCode: vi.fn().mockResolvedValue({
      success: true,
      message: '',
      sku: 'SKU-1',
      code: '43211500',
      description: 'Computadoras',
    }),
    requestGuestInvoice: vi.fn().mockResolvedValue({
      success: true,
      status: 'completed',
      requestId: 'R1',
      invoiceId: 'INV-1',
      message: '',
      pdfBase64: 'JVBE',
      xmlBase64: '<cfdi/>',
    }),
    getIssuer: vi.fn().mockResolvedValue(null),
    searchSatCodes: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function setup(overrides: Partial<GuestInvoiceGateway> = {}) {
  const observability = createCapturingObservability();
  const gateway = gatewayWith(overrides);
  const service = createGuestInvoiceService({
    gateway,
    logger: observability.logger,
    metrics: observability.metrics,
  });
  return { service, gateway, ...observability };
}

const FISCAL = {
  ...KEY,
  rfc: RFC,
  name: 'Ana Pérez',
  postcode: '22010',
  regimenFiscal: '612',
  usoCfdi: 'G03',
};
const REQUEST = {
  ...KEY,
  rfc: RFC,
  razonSocial: 'Ana Pérez',
  postcode: '22010',
  regimenFiscal: '612',
  usoCfdi: 'G03',
  formaPago: '99' as const,
};

describe('guest invoice service: lookup', () => {
  it('asks for the order and its invoice access in parallel', async () => {
    let releaseOrder: (order: GuestOrder) => void = () => undefined;
    const getGuestOrder = vi.fn(
      () => new Promise<GuestOrder>((resolve) => (releaseOrder = resolve)),
    );
    const getGuestInvoiceAccess = vi.fn().mockResolvedValue(ACCESS);
    const { service } = setup({ getGuestOrder, getGuestInvoiceAccess });

    const pending = service.lookup(KEY);
    await Promise.resolve();
    // The access query already left while the order one is still pending.
    expect(getGuestInvoiceAccess).toHaveBeenCalledWith(KEY);
    expect(getGuestOrder).toHaveBeenCalledWith(KEY);
    releaseOrder(ORDER);
    expect(await pending).toEqual({ status: 'found', order: ORDER, access: ACCESS });
  });

  it('reads DATA_MISMATCH as an order not found, even when the order came back', async () => {
    const { service } = setup({
      getGuestInvoiceAccess: vi.fn().mockResolvedValue({ ...ACCESS, status: 'DATA_MISMATCH' }),
    });
    expect(await service.lookup(KEY)).toEqual({ status: 'not_found' });
  });

  it('reads a missing order as not found', async () => {
    const { service } = setup({ getGuestOrder: vi.fn().mockResolvedValue(null) });
    expect(await service.lookup(KEY)).toEqual({ status: 'not_found' });
  });

  it('keeps the order when only the access query fails (legacy)', async () => {
    const { service } = setup({
      getGuestInvoiceAccess: vi.fn().mockRejectedValue(new InvoiceGatewayError('failure', 'x')),
    });
    expect(await service.lookup(KEY)).toEqual({ status: 'found', order: ORDER, access: null });
  });

  it('fails when the order query fails, logging no personal data', async () => {
    const { service, logLines } = setup({
      getGuestOrder: vi.fn().mockRejectedValue(new InvoiceGatewayError('failure', 'x')),
    });
    expect(await service.lookup(KEY)).toEqual({ status: 'failed' });
    const logs = JSON.stringify(logLines);
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(NUMBER);
  });
});

describe('guest invoice service: fiscal validation', () => {
  it('accepts code "200" with the uso de CFDI among the allowed ones', async () => {
    const { service, gateway } = setup();
    expect(await service.validateFiscalData(FISCAL)).toEqual({ status: 'valid' });
    expect(gateway.validateGuestFiscalData).toHaveBeenCalledWith(KEY, {
      rfc: RFC,
      name: 'Ana Pérez',
      postcode: '22010',
      regimenFiscal: '612',
    });
  });

  it('rejects any other code with Magento message or the legacy fallback', async () => {
    const { service } = setup({
      validateGuestFiscalData: vi
        .fn()
        .mockResolvedValueOnce({
          code: '999',
          message: 'RFC no registrado',
          valid: true,
          allowedUsosCfdi: [],
        })
        .mockResolvedValueOnce({ code: '999', message: ' ', valid: false, allowedUsosCfdi: [] }),
    });
    expect(await service.validateFiscalData(FISCAL)).toEqual({
      status: 'invalid',
      message: 'RFC no registrado',
    });
    expect(await service.validateFiscalData(FISCAL)).toEqual({
      status: 'invalid',
      message: 'No pudimos validar tus datos fiscales. Intenta de nuevo.',
    });
  });

  it('rejects a uso de CFDI the SAT does not allow', async () => {
    const { service } = setup({
      validateGuestFiscalData: vi
        .fn()
        .mockResolvedValue({ code: '200', message: '', valid: true, allowedUsosCfdi: ['S01'] }),
    });
    expect(await service.validateFiscalData(FISCAL)).toEqual({ status: 'cfdi_not_allowed' });
  });

  it('fails without logging the RFC or the email', async () => {
    const { service, logLines } = setup({
      validateGuestFiscalData: vi.fn().mockRejectedValue(new InvoiceGatewayError('failure', 'x')),
    });
    expect(await service.validateFiscalData(FISCAL)).toEqual({ status: 'failed' });
    const logs = JSON.stringify(logLines);
    expect(logs).not.toContain(RFC);
    expect(logs).not.toContain(EMAIL);
  });
});

describe('guest invoice service: SAT codes and request', () => {
  it('sends the SAT code with the order number as increment id', async () => {
    const { service, gateway } = setup();
    expect(await service.updateSatCode({ ...KEY, sku: 'SKU-1', code: '43211500' })).toEqual({
      status: 'ok',
      sku: 'SKU-1',
      code: '43211500',
      description: 'Computadoras',
    });
    expect(gateway.updateGuestSatCode).toHaveBeenCalledWith(KEY, {
      sku: 'SKU-1',
      code: '43211500',
    });
  });

  it('reports a rejected SAT code with its message or the legacy fallback', async () => {
    const { service } = setup({
      updateGuestSatCode: vi.fn().mockResolvedValue({
        success: false,
        message: '',
        sku: '',
        code: '',
        description: '',
      }),
    });
    expect(await service.updateSatCode({ ...KEY, sku: 'SKU-1', code: '1' })).toEqual({
      status: 'rejected',
      message: 'Error al guardar la clave SAT',
    });
  });

  it('answers a completed request as ready with its documents', async () => {
    const { service, gateway, metricsNamed } = setup();
    expect(await service.requestInvoice(REQUEST)).toEqual({
      status: 'requested',
      invoice: { completed: true, invoiceId: 'INV-1', pdfBase64: 'JVBE', xmlBase64: '<cfdi/>' },
    });
    expect(gateway.requestGuestInvoice).toHaveBeenCalledWith(KEY, {
      rfc: RFC,
      razonSocial: 'Ana Pérez',
      postcode: '22010',
      regimenFiscal: '612',
      usoCfdi: 'G03',
      formaPago: '99',
    });
    expect(metricsNamed('GuestInvoiceRequest')[0]?.dimensions).toEqual({ Outcome: 'ready' });
  });

  it('answers any other accepted request as in progress', async () => {
    const { service } = setup({
      requestGuestInvoice: vi.fn().mockResolvedValue({
        success: true,
        status: 'processing',
        requestId: 'R1',
        invoiceId: '',
        message: '',
        pdfBase64: null,
        xmlBase64: null,
      }),
    });
    expect(await service.requestInvoice(REQUEST)).toEqual({
      status: 'requested',
      invoice: { completed: false, invoiceId: '', pdfBase64: null, xmlBase64: null },
    });
  });

  it('reports success false with Magento message or the legacy fallback', async () => {
    const { service } = setup({
      requestGuestInvoice: vi.fn().mockResolvedValue({
        success: false,
        status: 'error',
        requestId: '',
        invoiceId: '',
        message: '',
        pdfBase64: null,
        xmlBase64: null,
      }),
    });
    expect(await service.requestInvoice(REQUEST)).toEqual({
      status: 'rejected',
      message: 'Error al solicitar la factura',
    });
  });

  it('reads the issuer and searches SAT codes as a guest', async () => {
    const { service, gateway } = setup({
      searchSatCodes: vi
        .fn()
        .mockResolvedValue([
          { code: '43211500', description: '43211500 - Computadoras', campo1: '' },
        ]),
    });
    expect(await service.issuer()).toEqual({ status: 'ok', issuer: null });
    expect(await service.searchSatCodes({ query: 'compu' })).toEqual({
      status: 'ok',
      codes: [{ code: '43211500', description: '43211500 - Computadoras', campo1: '' }],
    });
    expect(gateway.searchSatCodes).toHaveBeenCalledWith('compu');
  });
});

describe('guest invoice input', () => {
  it('validates the email format, the order number pattern and the lengths', () => {
    expect(guestOrderKeySchema.safeParse({ orderNumber: ' 000777 ', email: EMAIL }).data).toEqual(
      KEY,
    );
    expect(guestOrderKeySchema.safeParse({ orderNumber: NUMBER, email: 'nope' }).success).toBe(
      false,
    );
    expect(guestOrderKeySchema.safeParse({ orderNumber: '../1', email: EMAIL }).success).toBe(
      false,
    );
    expect(
      guestOrderKeySchema.safeParse({ orderNumber: NUMBER, email: `${'a'.repeat(250)}@x.mx` })
        .success,
    ).toBe(false);
    expect(guestFiscalInputSchema.safeParse({ ...FISCAL, rfc: 'BAD' }).success).toBe(false);
    expect(guestFiscalInputSchema.safeParse({ ...FISCAL, postcode: '2201' }).success).toBe(false);
    expect(guestFiscalInputSchema.safeParse({ ...FISCAL, name: 'x'.repeat(256) }).success).toBe(
      false,
    );
    expect(guestRequestInputSchema.safeParse({ ...REQUEST, formaPago: '05' }).success).toBe(false);
    expect(guestRequestInputSchema.safeParse(REQUEST).success).toBe(true);
    expect(guestSatCodeInputSchema.safeParse({ ...KEY, sku: 'A', code: '' }).success).toBe(false);
    expect(guestSatSearchInputSchema.safeParse({ query: 'a' }).success).toBe(false);
  });
});
