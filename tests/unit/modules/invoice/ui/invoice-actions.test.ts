import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  loadRequest: vi.fn(),
  invoiceFiles: vi.fn(),
  searchSatCodes: vi.fn(),
  updateSatCode: vi.fn(),
  requestInvoice: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/invoice/infrastructure/invoice.composition', () => ({
  getInvoiceService: () => service,
}));
vi.mock('@/shared/observability/logger', () => ({
  getLogger: () => ({ child: () => ({ warn }) }),
}));

const actions = await import('@/modules/invoice/ui/invoice-actions');

const TOKEN = 'a.b.c';
const REQUEST = {
  token: TOKEN,
  incrementId: '000012',
  billingDataId: 3,
  regimenFiscal: '601',
  usoCfdi: 'G03',
  formaPago: '99',
};

beforeEach(() => {
  Object.values(service).forEach((mock) => mock.mockReset());
  warn.mockReset();
});

describe('invoice actions', () => {
  it('pass the validated input to the service', async () => {
    service.loadRequest.mockResolvedValue({ status: 'not_found' });
    service.invoiceFiles.mockResolvedValue({ status: 'ok', record: null });
    service.searchSatCodes.mockResolvedValue({ status: 'ok', codes: [] });
    service.updateSatCode.mockResolvedValue({ status: 'ok', items: [] });
    service.requestInvoice.mockResolvedValue({ status: 'ready' });

    expect(await actions.loadInvoiceRequestAction({ token: TOKEN, incrementId: '000012' })).toEqual(
      { status: 'not_found' },
    );
    expect(await actions.invoiceFilesAction({ token: TOKEN, incrementId: '000012' })).toEqual({
      status: 'ok',
      record: null,
    });
    expect(await actions.searchSatCodesAction({ token: TOKEN, query: 'compu' })).toEqual({
      status: 'ok',
      codes: [],
    });
    expect(
      await actions.updateSatCodeAction({ token: TOKEN, incrementId: '1', sku: 'A', code: '43' }),
    ).toEqual({ status: 'ok', items: [] });
    expect(await actions.requestInvoiceAction(REQUEST)).toEqual({ status: 'ready' });
    expect(service.requestInvoice).toHaveBeenCalledWith(REQUEST);
  });

  it('reject invalid input without reaching Magento and log only the action name', async () => {
    expect(await actions.loadInvoiceRequestAction({ token: '', incrementId: '1' })).toEqual({
      status: 'failed',
    });
    expect(await actions.invoiceFilesAction({ token: TOKEN, incrementId: '../1' })).toEqual({
      status: 'failed',
    });
    expect(await actions.searchSatCodesAction({ token: TOKEN, query: 'a' })).toEqual({
      status: 'failed',
    });
    expect(
      await actions.updateSatCodeAction({ token: TOKEN, incrementId: '1', sku: 'A', code: '' }),
    ).toEqual({ status: 'failed' });
    expect(await actions.requestInvoiceAction({ ...REQUEST, usoCfdi: 'not a code!' })).toEqual({
      status: 'failed',
    });
    Object.values(service).forEach((mock) => expect(mock).not.toHaveBeenCalled());
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { action: 'load_invoice_request' },
      { action: 'invoice_files' },
      { action: 'search_sat_codes' },
      { action: 'update_sat_code' },
      { action: 'request_invoice' },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
  });

  it('answer failed when the service throws', async () => {
    service.requestInvoice.mockRejectedValue(new Error('boom'));
    expect(await actions.requestInvoiceAction(REQUEST)).toEqual({ status: 'failed' });
  });
});
