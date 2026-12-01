import { describe, expect, it } from 'vitest';
import {
  addRfcHref,
  CFDI_NOT_ALLOWED_ERROR,
  cfdiOptionsFor,
  DEFAULT_PAYMENT_METHOD,
  editRfcHref,
  estimatedDelivery,
  initialBillingId,
  itemsWithoutSatCode,
  loadRedirect,
  missingSatCodesMessage,
  PAYMENT_METHODS,
  satOptions,
  satSearchQuery,
  splitSatDescription,
  stampDestination,
  type InvoiceItem,
} from '@/modules/invoice/domain/invoice';

const item = (overrides: Partial<InvoiceItem> = {}): InvoiceItem => ({
  id: '1',
  sku: 'SKU-1',
  name: 'Producto',
  quantity: 1,
  rowTotal: 100,
  satSuggestions: [],
  selectedSatCode: '',
  selectedSatDescription: '',
  ...overrides,
});

describe('invoice domain', () => {
  it('offers the legacy formas de pago with 99 as the default', () => {
    expect(PAYMENT_METHODS.map((method) => method.value)).toEqual([
      '01',
      '02',
      '03',
      '04',
      '28',
      '99',
    ]);
    expect(PAYMENT_METHODS.at(-1)?.label).toBe('99 - Por definir');
    expect(DEFAULT_PAYMENT_METHOD).toBe('99');
  });

  it('preselects the entity_id record, else the first one', () => {
    const records = [{ id: 4 }, { id: 9 }];
    expect(initialBillingId(records, '9')).toBe(9);
    expect(initialBillingId(records, null)).toBe(4);
    expect(initialBillingId(records, '77')).toBe(4);
    expect(initialBillingId(records, 'abc')).toBe(4);
    expect(initialBillingId([], '9')).toBeNull();
  });

  it('counts the items without a SAT code and words the legacy message', () => {
    const items = [item({ selectedSatCode: '43211500' }), item({ sku: 'B' }), item({ sku: 'C' })];
    expect(itemsWithoutSatCode(items)).toHaveLength(2);
    expect(missingSatCodesMessage(2)).toBe('Faltan códigos SAT en 2 producto(s)');
  });

  it('keeps the legacy CFDI not allowed text', () => {
    expect(CFDI_NOT_ALLOWED_ERROR).toBe(
      'El uso CFDI ingresado es incorrecto, no existe la clave o no corresponde al del contribuyente que tiene registrado en el SAT',
    );
  });

  it('redirects on load when the order is already stamped or cannot be invoiced', () => {
    expect(loadRedirect({ records: [{ timbreXml: '<x/>' }], canRequestInvoice: true })).toBe(
      'ready',
    );
    expect(loadRedirect({ records: [{ timbreXml: '<x/>' }], canRequestInvoice: false })).toBe(
      'ready',
    );
    expect(loadRedirect({ records: [{ timbreXml: null }], canRequestInvoice: false })).toBe(
      'processing',
    );
    expect(loadRedirect({ records: [], canRequestInvoice: null })).toBeNull();
    expect(loadRedirect({ records: [{ timbreXml: '' }], canRequestInvoice: true })).toBeNull();
  });

  it('sends a completed stamp to ready, another non-error status to processing', () => {
    expect(stampDestination('completed')).toBe('ready');
    expect(stampDestination('processing')).toBe('processing');
    expect(stampDestination('')).toBe('processing');
    expect(stampDestination('error')).toBe('error');
  });

  it('searches SAT codes only from 2 characters', () => {
    expect(satSearchQuery(' a ')).toBeNull();
    expect(satSearchQuery('')).toBeNull();
    expect(satSearchQuery(' ab ')).toBe('ab');
  });

  it('splits the SAT search description into code and title', () => {
    expect(splitSatDescription('43211500 - Computadoras')).toEqual({
      code: '43211500',
      title: 'Computadoras',
    });
    expect(splitSatDescription('Sin separador')).toEqual({ code: 'Sin separador', title: '' });
  });

  it('puts the selected SAT code first when the suggestions lack it', () => {
    const suggestion = { code: '1', description: 'Uno', confidence: 0.9, rank: 1 };
    expect(
      satOptions(
        item({ satSuggestions: [suggestion], selectedSatCode: '2', selectedSatDescription: 'Dos' }),
      ).map((option) => option.code),
    ).toEqual(['2', '1']);
    expect(
      satOptions(item({ satSuggestions: [suggestion], selectedSatCode: '1' })).map((o) => o.code),
    ).toEqual(['1']);
  });

  it('filters the usos de CFDI by the regimen and the person type', () => {
    const usos = [
      { code: 'G03', label: 'Gastos', fisica: true, moral: true },
      { code: 'D01', label: 'Honorarios', fisica: true, moral: false },
      { code: 'I01', label: 'Construcciones', fisica: false, moral: true },
    ];
    const regimen = {
      code: '601',
      label: 'General',
      fisica: false,
      moral: true,
      usos: ['G03', 'D01'],
    };
    expect(cfdiOptionsFor(usos, regimen, 'moral').map((o) => o.code)).toEqual(['G03']);
    expect(cfdiOptionsFor(usos, undefined, 'moral')).toEqual([]);
    expect(cfdiOptionsFor(usos, regimen, '')).toEqual([]);
  });

  it('links to the fiscal data form coming back to the request', () => {
    expect(decodeURIComponent(addRfcHref('000012'))).toBe(
      '/my-account/billing-address?callbackUrl=/my-account/request-invoice/000012',
    );
    expect(decodeURIComponent(editRfcHref(7, '000012'))).toBe(
      '/my-account/billing-address/7?callbackUrl=/my-account/request-invoice/000012',
    );
  });

  it('estimates the delivery 7 days after the order date (legacy header)', () => {
    expect(estimatedDelivery('2026-11-01 10:00:00')).toBe('8 DE NOVIEMBRE');
    expect(estimatedDelivery('')).toBe('Fecha no disponible');
    expect(estimatedDelivery('nope')).toBe('Fecha no disponible');
  });
});
