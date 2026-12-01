import { beforeEach, describe, expect, it, vi } from 'vitest';

const reorder = vi.hoisted(() => ({ confirm: vi.fn(), add: vi.fn() }));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/order/infrastructure/order.composition', () => ({
  getOrderService: () => ({}),
  getReorderService: () => reorder,
}));
vi.mock('@/shared/observability/logger', () => ({
  getLogger: () => ({ child: () => ({ warn }) }),
}));

const actions = await import('@/modules/order/ui/order-actions');

beforeEach(() => {
  reorder.confirm.mockReset();
  reorder.add.mockReset();
  warn.mockReset();
});

describe('reorder actions', () => {
  it('pass the validated input to the reorder service', async () => {
    reorder.confirm.mockResolvedValue({ status: 'ok', items: [] });
    reorder.add.mockResolvedValue({ status: 'not_authorized' });
    expect(
      await actions.confirmReorderAction({ token: 'a.b.c', orderNumber: '000000123' }),
    ).toEqual({ status: 'ok', items: [] });
    expect(
      await actions.addReorderItemsAction({
        token: 'a.b.c',
        orderNumber: '000000123',
        cartId: null,
        items: [{ id: 'i1', quantity: 2 }],
      }),
    ).toEqual({ status: 'not_authorized' });
    expect(reorder.confirm).toHaveBeenCalledWith({ token: 'a.b.c', orderNumber: '000000123' });
    expect(reorder.add).toHaveBeenCalledWith({
      token: 'a.b.c',
      orderNumber: '000000123',
      cartId: null,
      items: [{ id: 'i1', quantity: 2 }],
    });
  });

  it('reject invalid input without reaching Magento and log only the action name', async () => {
    expect(await actions.confirmReorderAction({ token: '', orderNumber: '1' })).toEqual({
      status: 'failed',
    });
    expect(
      await actions.addReorderItemsAction({
        token: 'a.b.c',
        orderNumber: '1',
        cartId: null,
        items: [{ id: 'i1', quantity: 0 }],
      }),
    ).toEqual({ status: 'failed' });
    expect(reorder.confirm).not.toHaveBeenCalled();
    expect(reorder.add).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((call) => call[0])).toEqual([
      { action: 'confirm_reorder' },
      { action: 'add_reorder_items' },
    ]);
  });

  it('answer failed when the service throws', async () => {
    reorder.confirm.mockRejectedValue(new Error('CHAPI_BASE_URL is not set'));
    expect(await actions.confirmReorderAction({ token: 'a.b.c', orderNumber: '1' })).toEqual({
      status: 'failed',
    });
  });
});
