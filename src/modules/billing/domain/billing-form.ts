import type { BillingDataInput, BillingRecord } from '@/modules/billing/application/ports';
import type { PersonType } from '@/modules/billing/domain/billing';
import { parseCallbackUrl } from '@/modules/account/domain/account-pages';

/**
 * Values, validation and messages of the fiscal data form (legacy
 * `InformationBillingForm` and `utils/formValidators.js`).
 */

export const REQUIRED = 'Este campo es obligatorio';
export const RFC_INVALID = 'El RFC ingresado es incorrecto.';
export const POSTCODE_INVALID = 'El código postal debe tener 5 dígitos.';
export const FISCAL_DATA_INVALID = 'Los datos fiscales no son válidos';

export const RFC_MAX_LENGTH = 13;
export const POSTCODE_DIGITS = 5;
export const RFC_PATTERN =
  /^([A-ZÑ&]{3,4})(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))([A-Z\d]{2})([A\d])$/;

export const ADDRESS_BOOK_PATH = '/my-account/address-book';
export const BILLING_FORM_PATH = '/my-account/billing-address';
const REQUEST_INVOICE_PREFIX = '/my-account/request-invoice/';

export interface BillingFormValues {
  readonly personType: PersonType | '';
  readonly rfc: string;
  readonly postcode: string;
  /** Razón social (moral) or Nombre(s) (física). */
  readonly name: string;
  readonly regimenFiscal: string;
  readonly usoCfdi: string;
}

export type BillingField = keyof BillingFormValues;
export type BillingFormErrors = Partial<Record<BillingField, string>>;

export function isRfcValid(value: string): boolean {
  return RFC_PATTERN.test(value);
}

/** The legacy RFC mask: uppercase, only A-Z, 0-9, Ñ and &, 13 characters at most. */
export function sanitizeRfc(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ&]/g, '')
    .slice(0, RFC_MAX_LENGTH);
}

/** The legacy postal code mask: digits only, 5 at most. */
export function sanitizePostcode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, POSTCODE_DIGITS);
}

export function emptyBillingValues(): BillingFormValues {
  return { personType: '', rfc: '', postcode: '', name: '', regimenFiscal: '', usoCfdi: '' };
}

export function billingToValues(record: BillingRecord): BillingFormValues {
  return {
    personType: record.personType,
    rfc: sanitizeRfc(record.rfc),
    postcode: sanitizePostcode(record.postcode),
    name: record.razonSocial,
    regimenFiscal: record.regimenFiscal,
    usoCfdi: record.usoCfdi,
  };
}

/** Every field is required; RFC and postal code also have their own format. */
export function validateBillingForm(values: BillingFormValues): BillingFormErrors {
  const errors: BillingFormErrors = {};
  if (values.personType === '') errors.personType = REQUIRED;
  const rfc = values.rfc.trim();
  if (rfc === '') errors.rfc = REQUIRED;
  else if (!isRfcValid(rfc)) errors.rfc = RFC_INVALID;
  const postcode = values.postcode.trim();
  if (postcode === '') errors.postcode = REQUIRED;
  else if (postcode.length !== POSTCODE_DIGITS) errors.postcode = POSTCODE_INVALID;
  if (values.name.trim() === '') errors.name = REQUIRED;
  if (values.regimenFiscal === '') errors.regimenFiscal = REQUIRED;
  if (values.usoCfdi === '') errors.usoCfdi = REQUIRED;
  return errors;
}

/** The `BillingDataInput` of a valid form (call only when {@link validateBillingForm} is empty). */
export function toBillingInput(values: BillingFormValues): BillingDataInput {
  return {
    personType: values.personType === '' ? 'fisica' : values.personType,
    rfc: values.rfc.trim(),
    postcode: values.postcode.trim(),
    razonSocial: values.name.trim(),
    regimenFiscal: values.regimenFiscal,
    usoCfdi: values.usoCfdi,
  };
}

export function nameLabel(personType: PersonType | ''): string {
  return personType === 'moral' ? 'Razón social' : 'Nombre(s)';
}

/**
 * Where to go after saving: the `callbackUrl` when it is a path on this site
 * (raw, JSON string or the legacy JSON location `{pathname}`), else the address
 * book. Never `//host`, an absolute url or a path with control characters.
 */
export function billingCallbackPath(raw: string | null | undefined): string {
  if (!raw) return ADDRESS_BOOK_PATH;
  let candidate: string = raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && 'pathname' in parsed) {
      const { pathname } = parsed as { pathname: unknown };
      if (typeof pathname !== 'string') return ADDRESS_BOOK_PATH;
      candidate = pathname;
    }
  } catch {
    // A raw path is not JSON.
  }
  return parseCallbackUrl(candidate) ?? ADDRESS_BOOK_PATH;
}

export function isInvoiceCallback(path: string): boolean {
  return path.startsWith(REQUEST_INVOICE_PREFIX);
}

/**
 * Submit text: "Guardar y terminar factura" when the form came from an invoice
 * request, else the legacy "Actualizar" (edit) or "Guardar" (new).
 */
export function submitLabel({
  editing,
  callbackPath,
}: {
  readonly editing: boolean;
  readonly callbackPath: string;
}): string {
  if (isInvoiceCallback(callbackPath)) return 'Guardar y terminar factura';
  return editing ? 'Actualizar' : 'Guardar';
}

/** The legacy error for an RFC `validateRfc` lists (it shows the thrown message as is). */
export function blacklistedRfcMessage(rfc: string): string {
  return `RFC ${rfc} is in black list`;
}

/** The legacy shows the SAT `estatus` of invalid fiscal data. */
export function fiscalDataErrorMessage(status: string): string {
  return status.trim() || FISCAL_DATA_INVALID;
}
