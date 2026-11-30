import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/invoice/ui/request-invoice.client', () => ({ RequestInvoice: () => null }));

const { default: RequestInvoiceRoute } = await import('@/app/my-account/request-invoice/[id]/page');

describe('request invoice page', () => {
  it('passes the order number and the first entity_id', async () => {
    const element = await RequestInvoiceRoute({
      params: Promise.resolve({ id: '000012' }),
      searchParams: Promise.resolve({ entity_id: ['9', '4'] }),
    });
    expect(element.props).toEqual({ incrementId: '000012', entityId: '9' });
    const bare = await RequestInvoiceRoute({
      params: Promise.resolve({ id: '000012' }),
      searchParams: Promise.resolve({}),
    });
    expect(bare.props).toEqual({ incrementId: '000012', entityId: null });
  });
});
