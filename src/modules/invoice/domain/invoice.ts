/**
 * Pure rules of the signed-in invoice flow (legacy `@chupaprecios/billing-module`
 * `RequestInvoicePage`, `useRequestInvoicePage`, `ProductTable`, `constants`
 * and `utils`). Copy is the legacy Spanish.
 */

import type { PersonType } from '@/modules/billing/domain/billing';

/** A SAT product code suggestion of an order line. */
export interface SatSuggestion {
  readonly code: string;
  readonly description: string;
  readonly confidence: number | null;
  readonly rank: number | null;
}

/** An order line of `getOrderInvoiceDetails`. */
export interface InvoiceItem {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly quantity: number;
  readonly rowTotal: number | null;
  readonly satSuggestions: readonly SatSuggestion[];
  /** Empty while the line has no SAT code. */
  readonly selectedSatCode: string;
  readonly selectedSatDescription: string;
}

export interface OrderInvoiceDetails {
  readonly incrementId: string;
  readonly orderDate: string;
  /** Null when Magento does not say. */
  readonly canRequestInvoice: boolean | null;
  readonly items: readonly InvoiceItem[];
}

/** A `billing_data` record of the order (the CFDI as stamped). */
export interface InvoiceRecord {
  readonly status: string | null;
  readonly uuid: string | null;
  readonly rfc: string | null;
  /** Base64 PDF. */
  readonly pdf: string | null;
  /** The CFDI XML, raw or base64. */
  readonly cfdiXml: string | null;
  readonly timbreXml: string | null;
  readonly orderIncrementId: string | null;
  readonly errorMessage: string | null;
}

/** `getInvoiceIssuerData` flattened as the legacy `mapIssuerToEmisor`. */
export interface InvoiceIssuer {
  readonly name: string;
  readonly rfc: string;
  readonly address: string;
  readonly city: string;
  readonly lugarExpedicion: string;
  readonly regimenFiscal: string;
  /** Base64 PNG; empty without a logo. */
  readonly logoBase64: string;
}

/** A `searchSatCodes` entry; `description` reads "code - title". */
export interface SatCode {
  readonly code: string;
  readonly description: string;
  readonly campo1: string;
}

export const PAYMENT_METHODS = [
  { value: '01', label: '01 - Efectivo' },
  { value: '02', label: '02 - Cheque nominativo' },
  { value: '03', label: '03 - Transferencia electrónica de fondos' },
  { value: '04', label: '04 - Tarjeta de crédito' },
  { value: '28', label: '28 - Tarjeta de débito' },
  { value: '99', label: '99 - Por definir' },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['value'];
export const PAYMENT_METHOD_CODES = PAYMENT_METHODS.map((method) => method.value) as [
  PaymentMethod,
  ...PaymentMethod[],
];
export const DEFAULT_PAYMENT_METHOD: PaymentMethod = '99';

export const CFDI_NOT_ALLOWED_ERROR =
  'El uso CFDI ingresado es incorrecto, no existe la clave o no corresponde al del contribuyente que tiene registrado en el SAT';
export const STAMP_ERROR_FALLBACK = 'Error al timbrar la factura';
export const MIN_SAT_QUERY_LENGTH = 2;

export const REQUEST_INVOICE_PATH = '/my-account/request-invoice';
export const requestInvoicePath = (incrementId: string): string =>
  `${REQUEST_INVOICE_PATH}/${encodeURIComponent(incrementId)}`;
export const invoiceReadyPath = (incrementId: string): string =>
  `/my-account/invoice-ready/${encodeURIComponent(incrementId)}`;
export const invoiceProcessingPath = (incrementId: string): string =>
  `/my-account/invoice-processing/${encodeURIComponent(incrementId)}`;

const BILLING_FORM_PATH = '/my-account/billing-address';
const callbackQuery = (incrementId: string): string =>
  `callbackUrl=${encodeURIComponent(requestInvoicePath(incrementId))}`;

/** "Agregar RFC": the fiscal data form, coming back to this request. */
export const addRfcHref = (incrementId: string): string =>
  `${BILLING_FORM_PATH}?${callbackQuery(incrementId)}`;
/** "Editar RFC": the selected record in the fiscal data form, coming back here. */
export const editRfcHref = (entityId: number, incrementId: string): string =>
  `${BILLING_FORM_PATH}/${entityId}?${callbackQuery(incrementId)}`;

/** Lines that still lack a SAT code: an invoice cannot be stamped without one on every line. */
export function itemsWithoutSatCode(items: readonly InvoiceItem[]): InvoiceItem[] {
  return items.filter((item) => item.selectedSatCode === '');
}

export function missingSatCodesMessage(count: number): string {
  return `Faltan códigos SAT en ${count} producto(s)`;
}

/** The `?entity_id=` record when it exists, else the first one (legacy preselection). */
export function initialBillingId(
  records: readonly { readonly id: number }[],
  entityId: string | null,
): number | null {
  const wanted = entityId !== null && /^\d{1,10}$/.test(entityId) ? Number(entityId) : null;
  const match = wanted === null ? undefined : records.find((record) => record.id === wanted);
  return match?.id ?? records[0]?.id ?? null;
}

export type InvoiceDestination = 'ready' | 'processing';

/**
 * Legacy load guard: a stamped order (first `billing_data` with a
 * `timbreXml`) goes to ready; one Magento refuses to invoice, to processing.
 */
export function loadRedirect({
  records,
  canRequestInvoice,
}: {
  readonly records: readonly { readonly timbreXml: string | null }[];
  readonly canRequestInvoice: boolean | null;
}): InvoiceDestination | null {
  if (records[0]?.timbreXml) return 'ready';
  if (canRequestInvoice === false) return 'processing';
  return null;
}

/** `stampInvoice` status: completed → ready, error → error, anything else → processing. */
export function stampDestination(status: string): InvoiceDestination | 'error' {
  if (status === 'completed') return 'ready';
  if (status === 'error') return 'error';
  return 'processing';
}

/** The trimmed SAT search text, or null under the legacy minimum of 2 characters. */
export function satSearchQuery(raw: string): string | null {
  const query = raw.trim();
  return query.length >= MIN_SAT_QUERY_LENGTH ? query : null;
}

/** "43211500 - Computadoras" → code and title (legacy autocomplete rendering). */
export function splitSatDescription(description: string): {
  readonly code: string;
  readonly title: string;
} {
  const [code = '', ...rest] = description.split(' - ');
  return { code, title: rest.join(' - ') };
}

/** The line's suggestions, with the selected code first when they lack it. */
export function satOptions(item: InvoiceItem): readonly SatSuggestion[] {
  const selected = item.selectedSatCode;
  if (selected === '' || item.satSuggestions.some((option) => option.code === selected)) {
    return item.satSuggestions;
  }
  return [
    { code: selected, description: item.selectedSatDescription, confidence: null, rank: null },
    ...item.satSuggestions,
  ];
}

interface PersonTypeFlags {
  readonly code: string;
  readonly fisica: boolean;
  readonly moral: boolean;
}

/** Usos de CFDI of the selected regimen (`usos`) for the person type (legacy `filterAvailableCFDI`). */
export function cfdiOptionsFor<T extends PersonTypeFlags>(
  usosCfdi: readonly T[],
  regimen: { readonly usos: readonly string[] } | undefined,
  personType: PersonType | '',
): T[] {
  if (!regimen || personType === '') return [];
  return usosCfdi.filter((uso) => regimen.usos.includes(uso.code) && uso[personType]);
}

/** Legacy order header: order date + 7 days, "8 DE NOVIEMBRE". */
export function estimatedDelivery(orderDate: string): string {
  if (!orderDate) return 'Fecha no disponible';
  const date = new Date(orderDate.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
  date.setDate(date.getDate() + 7);
  return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' }).toUpperCase();
}

/** Legacy `formatCurrency` (MXN). */
export function formatAmount(amount: number | null): string {
  if (amount === null) return '';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);
}
