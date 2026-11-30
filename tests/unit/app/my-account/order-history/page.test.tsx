import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/order/ui/order-history.client', () => ({ OrderHistory: () => null }));

const route = await import('@/app/my-account/order-history/page');
const { OrderHistory } = await import('@/modules/order/ui/order-history.client');

describe('/my-account/order-history', () => {
  it('has the legacy tab title and renders the order history', () => {
    expect(route.metadata).toEqual({ title: 'Historial de pedidos' });
    expect(route.default().type).toBe(OrderHistory);
  });
});
