import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  lookup: vi.fn(),
  validateFiscalData: vi.fn(),
  updateSatCode: vi.fn(),
  requestInvoice: vi.fn(),
  issuer: vi.fn(),
  searchSatCodes: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/invoice/infrastructure/invoice.composition', () => ({
  getGuestInvoiceService: () => service,
}));
vi.mock('@/shared/observability/logger', () => ({
  getLogger: () => ({ child: () => ({ warn }) }),
}));

const actions = await import('@/modules/invoice/ui/guest/guest-invoice-actions');

const EMAIL = 'ana.secret@example.mx';
const KEY = { orderNumber: '000777', email: EMAIL };
const RFC = 'ABC010101AB1';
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
  formaPago: '99',
};

beforeEach(() => {
  Object.values(service).forEach((mock) => mock.mockReset());
  warn.mockReset();
});

describe('guest invoice actions', () => {
  it('pass the validated input to the service', async () => {
    service.lookup.mockResolvedValue({ status: 'not_found' });
    service.validateFiscalData.mockResolvedValue({ status: 'valid' });
    service.updateSatCode.mockResolvedValue({ status: 'failed' });
    service.requestInvoice.mockResolvedValue({ status: 'failed' });
    service.issuer.mockResolvedValue({ status: 'ok', issuer: null });
    service.searchSatCodes.mockResolvedValue({ status: 'ok', codes: [] });

    expect(await actions.lookupGuestOrderAction({ ...KEY, orderNumber: ' 000777 ' })).toEqual({
      status: 'not_found',
    });
    expect(service.lookup).toHaveBeenCalledWith(KEY);
    expect(await actions.validateGuestFiscalDataAction(FISCAL)).toEqual({ status: 'valid' });
    expect(service.validateFiscalData).toHaveBeenCalledWith(FISCAL);
    await actions.updateGuestSatCodeAction({ ...KEY, sku: 'SKU-1', code: '43211500' });
    expect(service.updateSatCode).toHaveBeenCalledWith({ ...KEY, sku: 'SKU-1', code: '43211500' });
    await actions.requestGuestInvoiceAction(REQUEST);
    expect(service.requestInvoice).toHaveBeenCalledWith(REQUEST);
    expect(await actions.guestInvoiceIssuerAction()).toEqual({ status: 'ok', issuer: null });
    expect(await actions.searchGuestSatCodesAction({ query: 'compu' })).toEqual({
      status: 'ok',
      codes: [],
    });
  });

  it('reject a bad email or order number without reaching Magento, logging only the action', async () => {
    expect(await actions.lookupGuestOrderAction({ ...KEY, email: 'not-an-email' })).toEqual({
      status: 'failed',
    });
    expect(await actions.lookupGuestOrderAction({ ...KEY, orderNumber: '1 OR 1=1' })).toEqual({
      status: 'failed',
    });
    expect(await actions.validateGuestFiscalDataAction({ ...FISCAL, rfc: 'BAD' })).toEqual({
      status: 'failed',
    });
    expect(await actions.updateGuestSatCodeAction({ ...KEY, sku: '', code: '1' })).toEqual({
      status: 'failed',
    });
    expect(await actions.requestGuestInvoiceAction({ ...REQUEST, email: 'x@y' })).toEqual({
      status: 'failed',
    });
    expect(await actions.searchGuestSatCodesAction({ query: 'a' })).toEqual({ status: 'failed' });
    Object.values(service).forEach((mock) => expect(mock).not.toHaveBeenCalled());
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(EMAIL);
    expect(logged).not.toContain(RFC);
    expect(logged).not.toContain('000777');
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { action: 'lookup_guest_order' },
      { action: 'lookup_guest_order' },
      { action: 'validate_guest_fiscal_data' },
      { action: 'update_guest_sat_code' },
      { action: 'request_guest_invoice' },
      { action: 'search_guest_sat_codes' },
    ]);
  });

  it('answer failed when the service throws', async () => {
    service.lookup.mockRejectedValue(new Error('boom'));
    service.issuer.mockRejectedValue(new Error('boom'));
    expect(await actions.lookupGuestOrderAction(KEY)).toEqual({ status: 'failed' });
    expect(await actions.guestInvoiceIssuerAction()).toEqual({ status: 'failed' });
  });
});
