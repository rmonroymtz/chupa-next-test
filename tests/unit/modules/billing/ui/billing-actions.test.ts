import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  list: vi.fn(),
  catalogs: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  validateFiscalData: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/billing/infrastructure/billing.composition', () => ({
  getBillingService: () => service,
}));
vi.mock('@/shared/observability/logger', () => ({
  getLogger: () => ({ child: () => ({ warn }) }),
}));

const actions = await import('@/modules/billing/ui/billing-actions');

const DATA = {
  rfc: 'ABC010101AB1',
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: '22010',
  usoCfdi: 'G03',
};

beforeEach(() => {
  Object.values(service).forEach((mock) => mock.mockReset());
  warn.mockReset();
});

describe('billing actions', () => {
  it('pass the validated input to the service', async () => {
    service.list.mockResolvedValue({ status: 'ok', records: [] });
    service.catalogs.mockResolvedValue({ status: 'ok', regimenes: [], usosCfdi: [] });
    service.save.mockResolvedValue({ status: 'saved' });
    service.remove.mockResolvedValue({ status: 'saved' });

    expect(await actions.listBillingDataAction({ token: 'a.b.c' })).toEqual({
      status: 'ok',
      records: [],
    });
    expect(await actions.getBillingCatalogsAction({ token: 'a.b.c' })).toEqual({
      status: 'ok',
      regimenes: [],
      usosCfdi: [],
    });
    expect(await actions.saveBillingDataAction({ token: 'a.b.c', id: null, data: DATA })).toEqual({
      status: 'saved',
    });
    expect(await actions.saveBillingDataAction({ token: 'a.b.c', id: 3, data: DATA })).toEqual({
      status: 'saved',
    });
    expect(await actions.deleteBillingDataAction({ token: 'a.b.c', id: 3 })).toEqual({
      status: 'saved',
    });
    expect(service.save).toHaveBeenLastCalledWith({ token: 'a.b.c', id: 3, data: DATA });
    expect(service.remove).toHaveBeenCalledWith({ token: 'a.b.c', id: 3 });
  });

  it('reject invalid input without reaching Magento and log only the action name', async () => {
    expect(await actions.listBillingDataAction({ token: '' })).toEqual({ status: 'failed' });
    expect(await actions.getBillingCatalogsAction({ token: 'bad token' })).toEqual({
      status: 'failed',
    });
    expect(
      await actions.saveBillingDataAction({
        token: 'a.b.c',
        id: null,
        data: { ...DATA, rfc: 'NOTANRFC' },
      }),
    ).toEqual({ status: 'failed' });
    expect(await actions.deleteBillingDataAction({ token: 'a.b.c', id: 0 })).toEqual({
      status: 'failed',
    });
    expect(service.list).not.toHaveBeenCalled();
    expect(service.catalogs).not.toHaveBeenCalled();
    expect(service.save).not.toHaveBeenCalled();
    expect(service.remove).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((call) => call[0])).toEqual([
      { action: 'list_billing_data' },
      { action: 'get_billing_catalogs' },
      { action: 'save_billing_data' },
      { action: 'delete_billing_data' },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('NOTANRFC');
  });

  it('answer failed when the service cannot be built', async () => {
    service.list.mockRejectedValue(new Error('MAGENTO_GRAPHQL_URL is not set'));
    service.save.mockRejectedValue(new Error('MAGENTO_GRAPHQL_URL is not set'));
    expect(await actions.listBillingDataAction({ token: 'a.b.c' })).toEqual({ status: 'failed' });
    expect(await actions.saveBillingDataAction({ token: 'a.b.c', id: null, data: DATA })).toEqual({
      status: 'failed',
    });
  });
});
