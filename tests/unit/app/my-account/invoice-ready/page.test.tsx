import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/invoice/ui/invoice-ready.client', () => ({ InvoiceReady: () => null }));

const { default: InvoiceReadyRoute } = await import('@/app/my-account/invoice-ready/[id]/page');

describe('invoice ready page', () => {
  it('passes the order number', async () => {
    const element = await InvoiceReadyRoute({ params: Promise.resolve({ id: '000012' }) });
    expect(element.props).toEqual({ incrementId: '000012' });
  });
});
