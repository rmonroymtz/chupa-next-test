import { isValidElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/invoice/ui/guest/guest-invoice-page.client', () => ({
  GuestInvoicePage: () => null,
}));

const { default: FacturacionRoute, metadata } = await import('@/app/facturacion/page');
const { GuestInvoicePage } = await import('@/modules/invoice/ui/guest/guest-invoice-page.client');

describe('/facturacion page', () => {
  it('renders the public guest flow with the legacy title and no robots rule', () => {
    const element = FacturacionRoute() as ReactElement<{ children: unknown }>;
    const child = element.props.children;
    expect(isValidElement(child) && child.type).toBe(GuestInvoicePage);
    expect(metadata).toEqual({ title: 'Generar factura' });
  });
});
