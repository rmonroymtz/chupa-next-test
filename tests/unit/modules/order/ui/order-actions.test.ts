import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  listOrders: vi.fn(),
  invoices: vi.fn(),
  tracking: vi.fn(),
  fiscalData: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/order/infrastructure/order.composition', () => ({
  getOrderService: () => service,
}));
vi.mock('@/shared/observability/logger', () => ({
  getLogger: () => ({ child: () => ({ warn }) }),
}));

const actions = await import('@/modules/order/ui/order-actions');

beforeEach(() => {
  Object.values(service).forEach((mock) => mock.mockReset());
  warn.mockReset();
});

describe('order actions', () => {
  it('pass the validated input to the service', async () => {
    const page = { orders: [], currentPage: 1, totalPages: 1, totalCount: 0 };
    service.listOrders.mockResolvedValue({ status: 'ok', page });
    service.invoices.mockResolvedValue({ status: 'ok', invoices: [] });
    service.tracking.mockResolvedValue({ status: 'ok', tracking: null });
    service.fiscalData.mockResolvedValue({ status: 'ok', hasFiscalData: false });

    expect(await actions.listOrdersAction({ token: 'a.b.c', currentPage: 1 })).toEqual({
      status: 'ok',
      page,
    });
    expect(
      await actions.customerInvoicesAction({ token: 'a.b.c', incrementId: '000000123' }),
    ).toEqual({ status: 'ok', invoices: [] });
    expect(
      await actions.estafetaTrackingAction({ token: 'a.b.c', incrementId: '000000123' }),
    ).toEqual({ status: 'ok', tracking: null });
    expect(await actions.fiscalDataAction({ token: 'a.b.c' })).toEqual({
      status: 'ok',
      hasFiscalData: false,
    });
    expect(service.listOrders).toHaveBeenCalledWith({ token: 'a.b.c', currentPage: 1 });
    expect(service.invoices).toHaveBeenCalledWith({ token: 'a.b.c', incrementId: '000000123' });
  });

  it('reject invalid input without reaching Magento and log only the action name', async () => {
    expect(await actions.listOrdersAction({ token: '', currentPage: 1 })).toEqual({
      status: 'failed',
    });
    expect(await actions.customerInvoicesAction({ token: 'a.b.c', incrementId: '../x' })).toEqual({
      status: 'failed',
    });
    expect(await actions.estafetaTrackingAction({ token: 'a.b.c' })).toEqual({ status: 'failed' });
    expect(await actions.fiscalDataAction(null)).toEqual({ status: 'failed' });
    expect(service.listOrders).not.toHaveBeenCalled();
    expect(service.invoices).not.toHaveBeenCalled();
    expect(service.tracking).not.toHaveBeenCalled();
    expect(service.fiscalData).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((call) => call[0])).toEqual([
      { action: 'list_orders' },
      { action: 'customer_invoices' },
      { action: 'estafeta_tracking' },
      { action: 'fiscal_data' },
    ]);
  });

  it('answer failed when the service cannot be built', async () => {
    service.listOrders.mockRejectedValue(new Error('MAGENTO_GRAPHQL_URL is not set'));
    expect(await actions.listOrdersAction({ token: 'a.b.c', currentPage: 1 })).toEqual({
      status: 'failed',
    });
  });
});
