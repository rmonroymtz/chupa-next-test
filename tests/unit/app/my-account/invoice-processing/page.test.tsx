import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/invoice/ui/invoice-processing', () => ({ InvoiceProcessing: () => null }));

const { default: InvoiceProcessingRoute } =
  await import('@/app/my-account/invoice-processing/[id]/page');

describe('invoice processing page', () => {
  it('passes the order number', async () => {
    const element = await InvoiceProcessingRoute({ params: Promise.resolve({ id: '000012' }) });
    expect(element.props).toEqual({ incrementId: '000012' });
  });
});
