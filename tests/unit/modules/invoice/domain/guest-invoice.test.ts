import { describe, expect, it } from 'vitest';
import {
  blockedOrderMessage,
  GUEST_ACCESS,
  guestFileName,
  helpCopyFor,
  hidesOrderSummary,
  isFiscalCheckValid,
  isGuestEmail,
  isGuestOrderNumber,
  isInvoiceCompleted,
  isOrderBlocked,
  orderNotFoundMessage,
  parseAllowedUsosCfdi,
} from '@/modules/invoice/domain/guest-invoice';

describe('guest invoice rules', () => {
  it('names the order in the not found message (legacy copy)', () => {
    expect(orderNotFoundMessage('000123')).toBe(
      'No encontramos la orden 000123. Verifica el número de orden y el correo.',
    );
  });

  it('blocks every access verdict but ELIGIBLE; a missing verdict does not block', () => {
    expect(isOrderBlocked(null)).toBe(false);
    expect(isOrderBlocked(GUEST_ACCESS.ELIGIBLE)).toBe(false);
    for (const status of [
      GUEST_ACCESS.ALREADY_INVOICED,
      GUEST_ACCESS.INVOICE_IN_PROGRESS,
      GUEST_ACCESS.ORDER_CANCELLED,
      GUEST_ACCESS.PENDING_PAYMENT,
      GUEST_ACCESS.WINDOW_EXPIRED,
      'SOMETHING_NEW',
    ]) {
      expect(isOrderBlocked(status)).toBe(true);
    }
  });

  it('gives the lookup form a message only for cancelled and pending payment orders', () => {
    expect(blockedOrderMessage(GUEST_ACCESS.ORDER_CANCELLED)).toBe(
      'Esta orden se canceló porque no recibimos el pago, así que no puede facturarse.',
    );
    expect(blockedOrderMessage(GUEST_ACCESS.PENDING_PAYMENT)).toBe(
      'Todavía no recibimos el pago de esta orden. Podrás facturarla en cuanto se confirme.',
    );
    expect(blockedOrderMessage(GUEST_ACCESS.WINDOW_EXPIRED)).toBeNull();
    expect(blockedOrderMessage(null)).toBeNull();
  });

  it('hides the order summary on the request tab for the help panel verdicts only', () => {
    for (const status of [
      'INVOICE_IN_PROGRESS',
      'ORDER_CANCELLED',
      'PENDING_PAYMENT',
      'WINDOW_EXPIRED',
    ]) {
      expect(hidesOrderSummary('generate', status)).toBe(true);
      expect(hidesOrderSummary('check', status)).toBe(false);
    }
    expect(hidesOrderSummary('generate', 'ELIGIBLE')).toBe(false);
    expect(hidesOrderSummary('generate', 'ALREADY_INVOICED')).toBe(false);
  });

  it('picks the help copy: not found first, then the verdict, else the idle copy', () => {
    expect(helpCopyFor({ notFound: false, status: null }).headline).toBe(
      '¿Cómo buscar tu # de orden?',
    );
    expect(helpCopyFor({ notFound: true, status: 'PENDING_PAYMENT' }).headline).toBe(
      '¡No encontramos ninguna orden!',
    );
    expect(helpCopyFor({ notFound: false, status: 'PENDING_PAYMENT' }).headline).toBe(
      '¡Pago en proceso de validación!',
    );
    expect(helpCopyFor({ notFound: false, status: 'ORDER_CANCELLED' }).title).toBe(
      'El tiempo para facturar online venció',
    );
    expect(helpCopyFor({ notFound: false, status: 'WINDOW_EXPIRED' }).title).toBe(
      'El tiempo para facturar online venció',
    );
    expect(helpCopyFor({ notFound: false, status: 'INVOICE_IN_PROGRESS' }).headline).toBe(
      '¡Tu Factura está en camino!',
    );
    expect(helpCopyFor({ notFound: false, status: 'ELIGIBLE' }).headline).toBe(
      '¿Cómo buscar tu # de orden?',
    );
  });

  it('accepts fiscal data only with code "200" and a valid RFC', () => {
    expect(isFiscalCheckValid({ code: '200', valid: true })).toBe(true);
    expect(isFiscalCheckValid({ code: '999', valid: true })).toBe(false);
    expect(isFiscalCheckValid({ code: '200', valid: false })).toBe(false);
  });

  it('reads the allowed usos de CFDI as a comma separated string or a list', () => {
    expect(parseAllowedUsosCfdi('G01, G03 ,S01')).toEqual(['G01', 'G03', 'S01']);
    expect(parseAllowedUsosCfdi(['G01', ' G03'])).toEqual(['G01', 'G03']);
    expect(parseAllowedUsosCfdi(null)).toEqual([]);
    expect(parseAllowedUsosCfdi('')).toEqual([]);
  });

  it('reads a request as completed when Magento says so or sends the PDF', () => {
    expect(isInvoiceCompleted({ status: 'completed', pdfBase64: null })).toBe(true);
    expect(isInvoiceCompleted({ status: 'processing', pdfBase64: 'JVBE' })).toBe(true);
    expect(isInvoiceCompleted({ status: 'processing', pdfBase64: null })).toBe(false);
  });

  it('names the files after the first identifier available', () => {
    expect(guestFileName(['', null, '000123'])).toBe('000123');
    expect(guestFileName(['UUID-1', 'INV-1'])).toBe('UUID-1');
    expect(guestFileName([null, ''])).toBe('factura');
  });

  it('validates the order number and the email the lookup sends', () => {
    expect(isGuestOrderNumber('000123')).toBe(true);
    expect(isGuestOrderNumber('A-12')).toBe(true);
    expect(isGuestOrderNumber('../1')).toBe(false);
    expect(isGuestOrderNumber('')).toBe(false);
    expect(isGuestOrderNumber('1'.repeat(33))).toBe(false);
    expect(isGuestEmail('ana@example.mx')).toBe(true);
    expect(isGuestEmail('ana@example')).toBe(false);
    expect(isGuestEmail('ana example.mx')).toBe(false);
    expect(isGuestEmail(`${'a'.repeat(250)}@x.mx`)).toBe(false);
  });
});
