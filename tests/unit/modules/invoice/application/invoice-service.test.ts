import { describe, expect, it, vi } from 'vitest';
import type { BillingService } from '@/modules/billing/application/billing-service';
import type { BillingRecord, FiscalDataCheck } from '@/modules/billing/application/ports';
import {
  requestInvoiceInputSchema,
  searchSatCodesInputSchema,
  updateSatCodeInputSchema,
} from '@/modules/invoice/application/invoice-input';
import { createInvoiceService } from '@/modules/invoice/application/invoice-service';
import { InvoiceGatewayError, type InvoiceGateway } from '@/modules/invoice/application/ports';
import type { OrderInvoiceDetails } from '@/modules/invoice/domain/invoice';
import { createCapturingObservability } from '../../../../support/observability';

const TOKEN = 'secret.jwt.token';
const RFC = 'ABC010101AB1';
const RECORD: BillingRecord = {
  id: 3,
  rfc: RFC,
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: '22010',
  usoCfdi: 'G03',
  email: '',
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};
const DETAILS: OrderInvoiceDetails = {
  incrementId: '000012',
  orderDate: '2026-11-01 10:00:00',
  canRequestInvoice: true,
  items: [],
};
const VALID: FiscalDataCheck = {
  code: '200',
  message: 'OK',
  valid: true,
  status: 'Activo',
  rfc: RFC,
  allowedUsosCfdi: ['G03', 'S01'],
};
const REQUEST = {
  token: TOKEN,
  incrementId: '000012',
  billingDataId: 3,
  regimenFiscal: '601',
  usoCfdi: 'G03',
  formaPago: '99',
};

function setup(
  gateway: Partial<Record<keyof InvoiceGateway, unknown>> = {},
  billing: Partial<Record<keyof BillingService, unknown>> = {},
) {
  const observability = createCapturingObservability();
  const billingService = {
    list: vi.fn().mockResolvedValue({ status: 'ok', records: [RECORD] }),
    catalogs: vi.fn().mockResolvedValue({ status: 'ok', regimenes: [], usosCfdi: [] }),
    validateFiscalData: vi.fn().mockResolvedValue({ status: 'ok', check: VALID }),
    ...billing,
  };
  const fullGateway = {
    getOrderBilling: vi.fn().mockResolvedValue([]),
    getOrderInvoiceDetails: vi.fn().mockResolvedValue(DETAILS),
    getIssuer: vi.fn().mockResolvedValue(null),
    searchSatCodes: vi.fn().mockResolvedValue([]),
    updateSatCode: vi.fn().mockResolvedValue({ success: true, message: '' }),
    stampInvoice: vi.fn().mockResolvedValue({ status: 'completed', success: true, message: '' }),
    ...gateway,
  };
  const service = createInvoiceService({
    gateway: fullGateway as unknown as InvoiceGateway,
    billing: billingService as unknown as BillingService,
    logger: observability.logger,
    metrics: observability.metrics,
  });
  return { service, gateway: fullGateway, billing: billingService, ...observability };
}

describe('invoice service: loadRequest', () => {
  it('reads the order, the fiscal data and the catalogs', async () => {
    const { service, billing } = setup();
    const result = await service.loadRequest({ token: TOKEN, incrementId: '000012' });
    expect(result).toMatchObject({ status: 'ok', order: DETAILS, records: [RECORD], issuer: null });
    expect(billing.list).toHaveBeenCalledWith({ token: TOKEN });
    expect(billing.catalogs).toHaveBeenCalledWith({ token: TOKEN });
  });

  it('redirects when already stamped or when it cannot be invoiced', async () => {
    const stamped = setup({ getOrderBilling: vi.fn().mockResolvedValue([{ timbreXml: '<x/>' }]) });
    expect(await stamped.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'redirect',
      to: 'ready',
    });
    const blocked = setup({
      getOrderInvoiceDetails: vi.fn().mockResolvedValue({ ...DETAILS, canRequestInvoice: false }),
    });
    expect(await blocked.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'redirect',
      to: 'processing',
    });
  });

  it('answers not_found without the order, not_authorized for a rejected token', async () => {
    const missing = setup({ getOrderInvoiceDetails: vi.fn().mockResolvedValue(null) });
    expect(await missing.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'not_found',
    });
    const rejected = setup({
      getOrderInvoiceDetails: vi
        .fn()
        .mockRejectedValue(new InvoiceGatewayError('not_authorized', 'x')),
    });
    expect(await rejected.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'not_authorized',
    });
    const listRejected = setup(
      {},
      { list: vi.fn().mockResolvedValue({ status: 'not_authorized' }) },
    );
    expect(await listRejected.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'not_authorized',
    });
  });

  it('keeps going without the issuer and fails on a broken order read, logging no token', async () => {
    const noIssuer = setup({ getIssuer: vi.fn().mockRejectedValue(new Error('boom')) });
    expect((await noIssuer.service.loadRequest({ token: TOKEN, incrementId: '1' })).status).toBe(
      'ok',
    );
    const broken = setup({
      getOrderInvoiceDetails: vi.fn().mockRejectedValue(new InvoiceGatewayError('failure', 'x')),
    });
    expect(await broken.service.loadRequest({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'failed',
    });
    expect(JSON.stringify(broken.logLines)).not.toContain(TOKEN);
  });
});

describe('invoice service: requestInvoice', () => {
  it('validates the saved fiscal data and stamps: completed goes to ready', async () => {
    const { service, billing, gateway } = setup();
    expect(await service.requestInvoice(REQUEST)).toEqual({ status: 'ready' });
    expect(billing.validateFiscalData).toHaveBeenCalledWith({
      token: TOKEN,
      query: {
        rfc: RFC,
        postcode: '22010',
        name: 'Chupaprecios SA de CV',
        regimenFiscal: '601',
      },
    });
    expect(gateway.stampInvoice).toHaveBeenCalledWith(TOKEN, {
      billingDataId: 3,
      fiscalRegime: '601',
      cfdiUsage: 'G03',
      formaPago: '99',
      incrementId: '000012',
    });
  });

  it('goes to processing on any other non-error status', async () => {
    const { service } = setup({
      stampInvoice: vi.fn().mockResolvedValue({ status: 'processing', success: true, message: '' }),
    });
    expect(await service.requestInvoice(REQUEST)).toEqual({ status: 'processing' });
  });

  it('shows the stamp error message, or the legacy fallback', async () => {
    const withMessage = setup({
      stampInvoice: vi
        .fn()
        .mockResolvedValue({ status: 'error', success: false, message: 'RFC no válido' }),
    });
    expect(await withMessage.service.requestInvoice(REQUEST)).toEqual({
      status: 'stamp_failed',
      message: 'RFC no válido',
    });
    const bare = setup({
      stampInvoice: vi.fn().mockResolvedValue({ status: 'error', success: false, message: '' }),
    });
    expect(await bare.service.requestInvoice(REQUEST)).toEqual({
      status: 'stamp_failed',
      message: 'Error al timbrar la factura',
    });
  });

  it('stops on invalid fiscal data with the SAT status or the fallback text', async () => {
    const withStatus = setup(
      {},
      {
        validateFiscalData: vi.fn().mockResolvedValue({
          status: 'ok',
          check: { ...VALID, valid: false, status: 'RFC cancelado' },
        }),
      },
    );
    expect(await withStatus.service.requestInvoice(REQUEST)).toEqual({
      status: 'invalid_fiscal_data',
      message: 'RFC cancelado',
    });
    expect(withStatus.gateway.stampInvoice).not.toHaveBeenCalled();
    const bare = setup(
      {},
      {
        validateFiscalData: vi
          .fn()
          .mockResolvedValue({ status: 'ok', check: { ...VALID, valid: false, status: '' } }),
      },
    );
    expect(await bare.service.requestInvoice(REQUEST)).toEqual({
      status: 'invalid_fiscal_data',
      message: 'Los datos fiscales no son válidos',
    });
  });

  it('stops when the uso de CFDI is not allowed for the RFC', async () => {
    const { service, gateway } = setup();
    expect(await service.requestInvoice({ ...REQUEST, usoCfdi: 'D01' })).toEqual({
      status: 'cfdi_not_allowed',
    });
    expect(gateway.stampInvoice).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown fiscal data id and not_authorized for a rejected token', async () => {
    const { service } = setup();
    expect(await service.requestInvoice({ ...REQUEST, billingDataId: 99 })).toEqual({
      status: 'not_found',
    });
    const rejected = setup({
      stampInvoice: vi.fn().mockRejectedValue(new InvoiceGatewayError('not_authorized', 'x')),
    });
    expect(await rejected.service.requestInvoice(REQUEST)).toEqual({ status: 'not_authorized' });
    const failed = setup({ stampInvoice: vi.fn().mockRejectedValue(new Error('boom')) });
    expect(await failed.service.requestInvoice(REQUEST)).toEqual({ status: 'failed' });
    expect(JSON.stringify(failed.logLines)).not.toContain(RFC);
  });
});

describe('invoice service: SAT codes and files', () => {
  it('updates a SAT code and reads the items again', async () => {
    const items = [{ sku: 'A' }];
    const { service, gateway } = setup({
      getOrderInvoiceDetails: vi.fn().mockResolvedValue({ ...DETAILS, items }),
    });
    expect(
      await service.updateSatCode({ token: TOKEN, incrementId: '000012', sku: 'A', code: '1' }),
    ).toEqual({ status: 'ok', items });
    expect(gateway.updateSatCode).toHaveBeenCalledWith(TOKEN, {
      incrementId: '000012',
      sku: 'A',
      code: '1',
    });
  });

  it('reports a refused SAT code update with its message', async () => {
    const { service } = setup({
      updateSatCode: vi.fn().mockResolvedValue({ success: false, message: 'Clave inválida' }),
    });
    expect(
      await service.updateSatCode({ token: TOKEN, incrementId: '1', sku: 'A', code: '1' }),
    ).toEqual({ status: 'rejected', message: 'Clave inválida' });
  });

  it('searches SAT codes and reads the first billing record', async () => {
    const codes = [{ code: '1', description: '1 - Uno', campo1: '' }];
    const record = { pdf: 'AA==' };
    const { service } = setup({
      searchSatCodes: vi.fn().mockResolvedValue(codes),
      getOrderBilling: vi.fn().mockResolvedValue([record, { pdf: 'BB==' }]),
    });
    expect(await service.searchSatCodes({ token: TOKEN, query: 'uno' })).toEqual({
      status: 'ok',
      codes,
    });
    expect(await service.invoiceFiles({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'ok',
      record,
    });
  });
});

describe('invoice inputs', () => {
  it('validate the request, SAT search and SAT update shapes', () => {
    expect(requestInvoiceInputSchema.safeParse(REQUEST).success).toBe(true);
    expect(requestInvoiceInputSchema.safeParse({ ...REQUEST, formaPago: '05' }).success).toBe(
      false,
    );
    expect(requestInvoiceInputSchema.safeParse({ ...REQUEST, billingDataId: 0 }).success).toBe(
      false,
    );
    expect(requestInvoiceInputSchema.safeParse({ ...REQUEST, incrementId: '../x' }).success).toBe(
      false,
    );
    expect(searchSatCodesInputSchema.safeParse({ token: TOKEN, query: 'a' }).success).toBe(false);
    expect(searchSatCodesInputSchema.safeParse({ token: TOKEN, query: 'ab' }).success).toBe(true);
    expect(
      updateSatCodeInputSchema.safeParse({ token: TOKEN, incrementId: '1', sku: 'A', code: '' })
        .success,
    ).toBe(false);
  });
});
