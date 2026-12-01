import { describe, expect, it } from 'vitest';
import {
  buildSupportUrl,
  formatReorderDate,
  isReorderableOrder,
  reorderTarget,
  summarizeReorder,
  userErrorsOutcome,
} from '@/modules/order/domain/reorder';

const STORES = ['amazon', 'ebay', 'target', 'acme'];

describe('reorder rules', () => {
  it('only Complete and Processing orders can be bought again', () => {
    expect(isReorderableOrder('Complete')).toBe(true);
    expect(isReorderableOrder('Processing')).toBe(true);
    expect(isReorderableOrder('Pending')).toBe(false);
    expect(isReorderableOrder('Canceled')).toBe(false);
  });

  it('an item is external when the first url key segment is a CHAPI store', () => {
    expect(reorderTarget('ebay-b0abc-camisa', STORES)).toEqual({ isExternal: true, store: 'ebay' });
    expect(reorderTarget('chupachoice-123-lampara', STORES)).toEqual({
      isExternal: false,
      store: null,
    });
    expect(reorderTarget('lampara', STORES)).toEqual({ isExternal: false, store: null });
    expect(reorderTarget('', STORES)).toEqual({ isExternal: false, store: null });
  });

  it('PRODUCT_NOT_FOUND and NOT_SALABLE make the item unavailable; other errors are shown as given', () => {
    expect(userErrorsOutcome([{ code: 'NOT_SALABLE', message: 'Not salable' }])).toEqual({
      status: 'unavailable',
      message: 'Not salable',
    });
    expect(userErrorsOutcome([{ code: 'PRODUCT_NOT_FOUND', message: 'Missing' }])).toEqual({
      status: 'unavailable',
      message: 'Missing',
    });
    expect(
      userErrorsOutcome([
        { code: 'INSUFFICIENT_STOCK', message: 'Solo quedan 2.' },
        { code: 'INSUFFICIENT_STOCK', message: 'Solo quedan 2.' },
        { code: 'UNDEFINED', message: 'Límite.' },
      ]),
    ).toEqual({ status: 'cart_limit', message: 'Solo quedan 2. Límite.' });
  });

  it('summarizes the ticked confirmed products, counting products and not pieces', () => {
    expect(
      summarizeReorder({
        a: { status: 'confirmed', price: 10.005, quantity: 3, selected: true },
        b: { status: 'confirmed', price: 5, quantity: 1, selected: false },
        c: { status: 'unavailable', price: null, quantity: 1, selected: true },
      }),
    ).toEqual({ count: 1, subtotal: 30.02 });
  });

  it('builds the WhatsApp support link with the product and the order', () => {
    expect(buildSupportUrl({ productName: 'Camisa', orderNumber: '000000123' })).toBe(
      `https://wa.me/526643119682?text=${encodeURIComponent(
        'Hola, quiero volver a comprar "Camisa" de mi pedido 000000123.',
      )}`,
    );
  });

  it('formats the order date as es-MX short date, empty when unreadable', () => {
    expect(formatReorderDate('2026-08-02 10:30:00')).toBe(
      new Date(2026, 7, 2).toLocaleDateString('es-MX', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    );
    expect(formatReorderDate('')).toBe('');
    expect(formatReorderDate('nope')).toBe('');
  });
});
