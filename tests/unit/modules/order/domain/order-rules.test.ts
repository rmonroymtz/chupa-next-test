import { describe, expect, it } from 'vitest';
import type { BillingRecord, CustomerOrder } from '@/modules/order/domain/order';
import {
  billingBlockState,
  formatOrderPlacedDate,
  formatTrackingDate,
  invoiceAction,
  invoiceBadge,
  isInInvoiceWindow,
  orderStatusLabel,
  productHref,
  statusTone,
  trackingSteps,
  whatsappFollowUpHref,
} from '@/modules/order/domain/order-rules';

const NOW = new Date(2026, 10, 30, 12, 0, 0);
const pad = (value: number) => String(value).padStart(2, '0');
/** Magento `order_date` (`YYYY-MM-DD HH:MM:SS`) `days` before {@link NOW}, same time of day. */
function daysBefore(days: number): string {
  const date = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - days, 12, 0, 0);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} 12:00:00`;
}

const record = (overrides: Partial<BillingRecord> = {}): BillingRecord => ({
  status: null,
  uuid: null,
  rfc: null,
  pdf: null,
  cfdiXml: null,
  orderIncrementId: null,
  errorMessage: null,
  ...overrides,
});

const order = (overrides: Partial<CustomerOrder> = {}): CustomerOrder => ({
  id: 'MTIz',
  number: '000000123',
  orderDate: '2026-08-01 10:30:00',
  status: 'Complete',
  items: [],
  billingAddress: null,
  shippingAddress: null,
  billingData: [],
  invoiceIds: [],
  paymentMethods: [],
  trackingNumber: null,
  shippingMethod: null,
  purchaseOrder: null,
  totals: { subtotal: null, discounts: [], tax: null, shipping: null, grandTotal: null },
  ...overrides,
});

describe('order placed date', () => {
  it('formats the Magento date in es-MX, upper case', () => {
    expect(formatOrderPlacedDate('2026-08-01 10:30:00')).toBe('1 DE AGOSTO DE 2026');
  });
});

describe('status tone', () => {
  it('maps the four legacy colours and nothing else', () => {
    expect(statusTone('Canceled')).toBe('canceled');
    expect(statusTone('Pending')).toBe('pending');
    expect(statusTone('Complete')).toBe('complete');
    expect(statusTone('Processing')).toBe('complete');
    expect(statusTone('Closed')).toBeNull();
  });
});

describe('invoice badge', () => {
  it('is SIN FACTURAR without billing data', () => {
    expect(invoiceBadge(order())).toEqual({ label: 'SIN FACTURAR', rfc: null });
  });

  it('is FACTURADO with the RFC when the last record has a uuid', () => {
    const billingData = [
      record({ status: 'error' }),
      record({ uuid: 'U-1', rfc: 'XAXX010101000' }),
    ];
    expect(invoiceBadge(order({ billingData }))).toEqual({
      label: 'FACTURADO',
      rfc: 'XAXX010101000',
    });
  });

  it('is FACTURADO when the last record is an error', () => {
    const billingData = [record({ status: 'error', rfc: 'XAXX010101000' })];
    expect(invoiceBadge(order({ billingData })).label).toBe('FACTURADO');
  });

  it('is REFACTURADO when the last invoiced record is refacturado', () => {
    const billingData = [record({ status: 'refacturado', uuid: 'U-2', rfc: 'XAXX010101000' })];
    expect(invoiceBadge(order({ billingData }))).toEqual({
      label: 'REFACTURADO',
      rfc: 'XAXX010101000',
    });
  });

  it('stays SIN FACTURAR when the last record is pending without uuid', () => {
    const billingData = [record({ uuid: 'U-1' }), record({ status: 'pending' })];
    expect(invoiceBadge(order({ billingData })).label).toBe('SIN FACTURAR');
  });
});

describe('order status label', () => {
  it('is ORDEN CANCELADA for a canceled order', () => {
    expect(orderStatusLabel(order({ status: 'Canceled' }), null).text).toBe('ORDEN CANCELADA');
  });

  it('is ORDEN PENDIENTE DE PAGO for a pending order', () => {
    expect(orderStatusLabel(order({ status: 'Pending' }), null).text).toBe(
      'ORDEN PENDIENTE DE PAGO',
    );
  });

  it('is ENTREGADO with the Estafeta date when Estafeta says ENTREGADO or CONFIRMADO', () => {
    expect(
      orderStatusLabel(order(), { status: 'ENTREGADO', deliveryDate: '2026-08-12' }).text,
    ).toBe('ENTREGADO: 12 DE AGOSTO');
    expect(
      orderStatusLabel(order(), { status: 'CONFIRMADO', deliveryDate: '13/08/2026' }).text,
    ).toBe('ENTREGADO: 13 DE AGOSTO');
  });

  it('is ENTREGA ESTIMADA with the Estafeta date while in transit', () => {
    expect(
      orderStatusLabel(order(), { status: 'EN_TRANSITO', deliveryDate: '2026-08-10' }).text,
    ).toBe('ENTREGA ESTIMADA: 10 DE AGOSTO');
  });

  it('is ENTREGA ESTIMADA 15 days after the order without an Estafeta date', () => {
    expect(orderStatusLabel(order(), null).text).toBe('ENTREGA ESTIMADA: 16 DE AGOSTO');
    expect(orderStatusLabel(order({ status: 'Processing' }), null).text).toBe(
      'ENTREGA ESTIMADA: 16 DE AGOSTO',
    );
  });

  it('ignores Estafeta for a non complete order, as the legacy', () => {
    expect(
      orderStatusLabel(order({ status: 'Processing' }), {
        status: 'ENTREGADO',
        deliveryDate: '2026-08-12',
      }).text,
    ).toBe('ENTREGA ESTIMADA: 16 DE AGOSTO');
  });
});

describe('invoice window', () => {
  it('is open on the order day and on day 60', () => {
    expect(isInInvoiceWindow(daysBefore(0), NOW)).toBe(true);
    expect(isInInvoiceWindow(daysBefore(60), NOW)).toBe(true);
  });

  it('is closed on day 61', () => {
    expect(isInInvoiceWindow(daysBefore(61), NOW)).toBe(false);
  });

  it('is closed for an unreadable date', () => {
    expect(isInInvoiceWindow('not a date', NOW)).toBe(false);
  });
});

describe('invoice action', () => {
  it('is Esperando pago for a pending order without invoices', () => {
    expect(invoiceAction(order({ status: 'Pending' }), NOW)).toEqual({
      kind: 'awaiting_payment',
      label: 'Esperando pago',
    });
    expect(invoiceAction(order({ status: 'Pending', invoiceIds: ['1'] }), NOW)).toBeNull();
  });

  it('is Pago no recibido for a canceled order', () => {
    expect(invoiceAction(order({ status: 'Canceled' }), NOW)).toEqual({
      kind: 'payment_not_received',
      label: 'Pago no recibido',
    });
  });

  it('is Factura en proceso when the last record is processing or error', () => {
    for (const status of ['processing', 'error']) {
      const billingData = [record({ status })];
      expect(invoiceAction(order({ billingData }), NOW)).toEqual({
        kind: 'in_process',
        label: 'Factura en proceso',
      });
    }
  });

  it('is Descargar PDF y XML when the last record has a uuid', () => {
    const last = record({ uuid: 'U-1', pdf: 'cGRm', cfdiXml: '<x/>' });
    expect(invoiceAction(order({ billingData: [last] }), NOW)).toEqual({
      kind: 'download',
      label: 'Descargar PDF y XML',
      record: last,
    });
  });

  it('is Generar factura inside the window', () => {
    expect(invoiceAction(order({ orderDate: daysBefore(60) }), NOW)).toEqual({
      kind: 'request',
      label: 'Generar factura',
      href: '/my-account/request-invoice/000000123',
    });
  });

  it('is Comunícate con nosotros outside the window', () => {
    expect(invoiceAction(order({ orderDate: daysBefore(61) }), NOW)).toEqual({
      kind: 'contact',
      label: 'Comunícate con nosotros',
      href: 'https://wa.me/526643119682',
    });
  });

  it('is nothing for other statuses', () => {
    expect(invoiceAction(order({ status: 'Processing' }), NOW)).toBeNull();
  });
});

describe('billing block state', () => {
  const base = {
    status: 'Complete',
    invoiceStatus: 'pending',
    hasFiscalData: false,
    inWindow: true,
  } as const;

  it('asks for fiscal data when the invoice is pending and none is saved', () => {
    expect(billingBlockState(base)).toBe('needs_fiscal_data');
  });

  it('is ready to request when fiscal data is saved', () => {
    expect(billingBlockState({ ...base, hasFiscalData: true })).toBe('ready_to_request');
  });

  it('is processing for processing and error invoices', () => {
    expect(billingBlockState({ ...base, invoiceStatus: 'processing' })).toBe('processing');
    expect(billingBlockState({ ...base, invoiceStatus: 'error' })).toBe('processing');
  });

  it('is completed for a completed invoice', () => {
    expect(billingBlockState({ ...base, invoiceStatus: 'completed' })).toBe('completed');
  });

  it('is window expired outside the window, with no invoice read', () => {
    expect(billingBlockState({ ...base, invoiceStatus: null, inWindow: false })).toBe(
      'window_expired',
    );
  });

  it('is pending payment for a pending invoice of an unpaid order with fiscal data', () => {
    expect(billingBlockState({ ...base, status: 'Pending', hasFiscalData: true })).toBe(
      'pending_payment',
    );
  });

  it('is canceled for a canceled order', () => {
    expect(billingBlockState({ ...base, status: 'Canceled' })).toBe('canceled');
  });

  it('is nothing while the fiscal data or the invoice is unknown', () => {
    expect(billingBlockState({ ...base, hasFiscalData: null })).toBe('none');
    expect(billingBlockState({ ...base, invoiceStatus: null })).toBe('none');
  });
});

describe('links and Estafeta formatting', () => {
  it('builds the WhatsApp follow-up link with the legacy text', () => {
    expect(whatsappFollowUpHref('000000123')).toBe(
      `https://wa.me/526643119682?text=${encodeURIComponent('Hola. Escribo para solicitar seguimiento a la facturación del pedido #000000123')}`,
    );
  });

  it('upper-cases the sku segment of the product url key, as the legacy', () => {
    expect(productHref('ebay-b0abc-shirt')).toBe('/ebay-B0ABC-shirt.html');
    expect(productHref('simple-key')).toBe('/simple-key.html');
  });

  it('formats Estafeta dates as dd/mm/yyyy from either order', () => {
    expect(formatTrackingDate('2026-8-1')).toBe('01/08/2026');
    expect(formatTrackingDate('1/8/2026')).toBe('01/08/2026');
    expect(formatTrackingDate('ayer')).toBe('ayer');
  });

  it('marks the Estafeta steps', () => {
    expect(trackingSteps('EN_TRANSITO').map((step) => step.completed)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(trackingSteps('CONFIRMADO').every((step) => step.completed)).toBe(true);
    expect(trackingSteps('DEVOLUCION_X').at(-1)?.label).toBe('Contáctanos para más información');
    expect(trackingSteps(null)[0]?.completed).toBe(true);
  });
});
