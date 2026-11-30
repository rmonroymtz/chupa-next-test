import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/billing/ui/billing-form.client', () => ({ BillingForm: () => null }));

const { default: NewBillingAddressRoute } = await import('@/app/my-account/billing-address/page');
const { default: EditBillingAddressRoute } =
  await import('@/app/my-account/billing-address/[id]/page');

describe('billing address pages', () => {
  it('pass the callbackUrl to a new form', async () => {
    const element = await NewBillingAddressRoute({
      searchParams: Promise.resolve({ callbackUrl: ['/my-account/request-invoice/1', '/x'] }),
    });
    expect(element.props).toEqual({ callbackUrl: '/my-account/request-invoice/1' });
    const bare = await NewBillingAddressRoute({ searchParams: Promise.resolve({}) });
    expect(bare.props).toEqual({ callbackUrl: null });
  });

  it('edit by numeric entity id, else id 0', async () => {
    const element = await EditBillingAddressRoute({
      params: Promise.resolve({ id: '12' }),
      searchParams: Promise.resolve({ callbackUrl: '/my-account/address-book' }),
    });
    expect(element.props).toEqual({ entityId: 12, callbackUrl: '/my-account/address-book' });
    for (const id of ['0', 'abc', '1e3', '-4', '12345678901']) {
      const other = await EditBillingAddressRoute({
        params: Promise.resolve({ id }),
        searchParams: Promise.resolve({}),
      });
      expect(other.props.entityId, id).toBe(0);
    }
  });
});
