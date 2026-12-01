import { describe, expect, it } from 'vitest';
import type { BillingRecord } from '@/modules/billing/application/ports';
import {
  billingCallbackPath,
  billingToValues,
  blacklistedRfcMessage,
  emptyBillingValues,
  fiscalDataErrorMessage,
  isInvoiceCallback,
  isRfcValid,
  nameLabel,
  POSTCODE_INVALID,
  REQUIRED,
  RFC_INVALID,
  sanitizePostcode,
  sanitizeRfc,
  submitLabel,
  toBillingInput,
  validateBillingForm,
  type BillingFormValues,
} from '@/modules/billing/domain/billing-form';

const VALID: BillingFormValues = {
  personType: 'moral',
  rfc: 'ABC010101AB1',
  postcode: '22010',
  name: '  Chupaprecios SA de CV ',
  regimenFiscal: '601',
  usoCfdi: 'G03',
};

describe('RFC rule', () => {
  it('accepts the legacy RFC shapes, including Ñ and &', () => {
    for (const rfc of ['ABC010101AB1', 'GODE561231GR8', 'ÑAÑ991231AA1', 'A&B200229XYA']) {
      expect(isRfcValid(rfc), rfc).toBe(true);
    }
  });

  it('rejects malformed RFCs', () => {
    for (const rfc of [
      '',
      'AB010101AB1', // two letters
      'ABCDE010101AB1', // five letters
      'ABC011301AB1', // month 13
      'ABC010132AB1', // day 32
      'ABC010101AB', // short homoclave
      'ABC010101ABZ', // check digit must be A or a digit
      'abc010101ab1', // lowercase
    ]) {
      expect(isRfcValid(rfc), rfc).toBe(false);
    }
  });

  it('uppercases while typing, keeps only A-Z, 0-9, Ñ and & and stops at 13', () => {
    expect(sanitizeRfc('gode-561231 gr8')).toBe('GODE561231GR8');
    expect(sanitizeRfc('ñañ991231aa1')).toBe('ÑAÑ991231AA1');
    expect(sanitizeRfc('a&b.200229_xya')).toBe('A&B200229XYA');
    expect(sanitizeRfc('ABCD0101011234567')).toBe('ABCD010101123');
  });
});

describe('postcode rule', () => {
  it('keeps digits only, five at most', () => {
    expect(sanitizePostcode('22-01 0x9')).toBe('22010');
    expect(sanitizePostcode('ab')).toBe('');
  });
});

describe('validateBillingForm', () => {
  it('accepts a complete form', () => {
    expect(validateBillingForm(VALID)).toEqual({});
  });

  it('requires every field with the legacy message', () => {
    expect(validateBillingForm(emptyBillingValues())).toEqual({
      personType: REQUIRED,
      rfc: REQUIRED,
      postcode: REQUIRED,
      name: REQUIRED,
      regimenFiscal: REQUIRED,
      usoCfdi: REQUIRED,
    });
    expect(validateBillingForm({ ...VALID, name: '   ' })).toEqual({ name: REQUIRED });
  });

  it('shows the legacy RFC and postcode messages', () => {
    expect(validateBillingForm({ ...VALID, rfc: 'ABC0101' })).toEqual({ rfc: RFC_INVALID });
    expect(validateBillingForm({ ...VALID, postcode: '2201' })).toEqual({
      postcode: POSTCODE_INVALID,
    });
    expect(RFC_INVALID).toBe('El RFC ingresado es incorrecto.');
    expect(POSTCODE_INVALID).toBe('El código postal debe tener 5 dígitos.');
    expect(REQUIRED).toBe('Este campo es obligatorio');
  });
});

describe('form values and payload', () => {
  it('trims the payload', () => {
    expect(toBillingInput(VALID)).toEqual({
      personType: 'moral',
      rfc: 'ABC010101AB1',
      postcode: '22010',
      razonSocial: 'Chupaprecios SA de CV',
      regimenFiscal: '601',
      usoCfdi: 'G03',
    });
  });

  it('fills the form from a saved record', () => {
    const record: BillingRecord = {
      id: 3,
      rfc: 'GODE561231GR8',
      razonSocial: 'Ana',
      personType: 'fisica',
      regimenFiscal: '605',
      postcode: '22010',
      usoCfdi: 'S01',
      email: '',
      isDefault: false,
      createdAt: '',
      updatedAt: '',
    };
    expect(billingToValues(record)).toEqual({
      personType: 'fisica',
      rfc: 'GODE561231GR8',
      postcode: '22010',
      name: 'Ana',
      regimenFiscal: '605',
      usoCfdi: 'S01',
    });
  });

  it('labels the name field by person type', () => {
    expect(nameLabel('moral')).toBe('Razón social');
    expect(nameLabel('fisica')).toBe('Nombre(s)');
    expect(nameLabel('')).toBe('Nombre(s)');
  });
});

describe('billingCallbackPath', () => {
  it('accepts same-site absolute paths, raw or JSON as the legacy sent them', () => {
    expect(billingCallbackPath('/my-account/request-invoice/100001')).toBe(
      '/my-account/request-invoice/100001',
    );
    expect(billingCallbackPath('"/my-account/order-history"')).toBe('/my-account/order-history');
    expect(billingCallbackPath('{"pathname":"/my-account/address-book"}')).toBe(
      '/my-account/address-book',
    );
  });

  it('falls back to the address book for anything else', () => {
    for (const raw of [
      null,
      undefined,
      '',
      '//evil.com',
      '//evil.com/my-account',
      'https://evil.com/my-account',
      'my-account',
      '/\\evil.com',
      '{"pathname":"//evil.com"}',
      '{"pathname":42}',
      '/my-account\n',
    ]) {
      expect(billingCallbackPath(raw), String(raw)).toBe('/my-account/address-book');
    }
  });

  it('knows when the form finishes an invoice request', () => {
    expect(isInvoiceCallback('/my-account/request-invoice/100001')).toBe(true);
    expect(isInvoiceCallback('/my-account/address-book')).toBe(false);
    expect(submitLabel({ editing: false, callbackPath: '/my-account/request-invoice/1' })).toBe(
      'Guardar y terminar factura',
    );
    expect(submitLabel({ editing: true, callbackPath: '/my-account/request-invoice/1' })).toBe(
      'Guardar y terminar factura',
    );
    expect(submitLabel({ editing: false, callbackPath: '/my-account/address-book' })).toBe(
      'Guardar',
    );
    expect(submitLabel({ editing: true, callbackPath: '/my-account/address-book' })).toBe(
      'Actualizar',
    );
  });
});

describe('save messages', () => {
  it('uses the legacy blacklist error', () => {
    expect(blacklistedRfcMessage('ABC010101AB1')).toBe('RFC ABC010101AB1 is in black list');
  });

  it('shows the SAT status of invalid fiscal data, else a default', () => {
    expect(fiscalDataErrorMessage('El RFC no está registrado')).toBe('El RFC no está registrado');
    expect(fiscalDataErrorMessage('  ')).toBe('Los datos fiscales no son válidos');
  });
});
