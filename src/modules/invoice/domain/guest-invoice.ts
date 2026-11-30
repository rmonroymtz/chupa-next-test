/**
 * Pure rules of the guest invoice flow `/facturacion` (legacy
 * `@chupaprecios/billing-module` `GuestRequestInvoicePage`, `GuestInvoice/**`,
 * `context/guestInvoice`, `talons/GuestInvoice/**` and `constants`). Copy is
 * the legacy Spanish.
 */

import { validateEmail } from '@/modules/customer/domain/auth-forms';
import type { PersonType } from '@/modules/billing/domain/billing';
import type { InvoiceItem } from '@/modules/invoice/domain/invoice';

/** What Magento answers when asked whether an order may be invoiced (legacy `INVOICE_ACCESS_STATUS`). */
export const GUEST_ACCESS = {
  ALREADY_INVOICED: 'ALREADY_INVOICED',
  DATA_MISMATCH: 'DATA_MISMATCH',
  ELIGIBLE: 'ELIGIBLE',
  INVOICE_IN_PROGRESS: 'INVOICE_IN_PROGRESS',
  ORDER_CANCELLED: 'ORDER_CANCELLED',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  WINDOW_EXPIRED: 'WINDOW_EXPIRED',
} as const;

export type GuestInvoiceTab = 'generate' | 'check';

export const GUEST_TABS: readonly { readonly id: GuestInvoiceTab; readonly label: string }[] = [
  { id: 'generate', label: 'Generar Factura' },
  { id: 'check', label: 'Consultar Factura' },
];

/** The page heading follows the tab (legacy `PAGE_TITLES`). */
export const GUEST_PAGE_TITLES: Readonly<Record<GuestInvoiceTab, string>> = {
  generate: 'Generar factura',
  check: 'Consultar factura',
};

export interface Money {
  readonly value: number;
  readonly currency: string;
}

/** A `guestOrder` line, in the shape the shared product table reads plus its summary data. */
export interface GuestOrderItem extends InvoiceItem {
  /** `product_sale_price`: the guest order exposes the unit price, not a row total. */
  readonly price: Money | null;
  readonly imageUrl: string | null;
}

export interface GuestOrder {
  readonly number: string;
  readonly orderDate: string;
  readonly status: string;
  /**
   * Magento answered an order `token`. The token itself never reaches the
   * browser: the guest operations are authorized by the number/email pair the
   * server re-sends; the legacy only used it as a "lookup done" gate.
   */
  readonly hasAccessToken: boolean;
  readonly items: readonly GuestOrderItem[];
  readonly totals: {
    readonly subtotal: Money | null;
    readonly shipping: Money | null;
    readonly grandTotal: Money | null;
    readonly discounts: readonly { readonly label: string; readonly amount: Money }[];
  };
}

/** The fiscal data this email used the last time it invoiced (`saved_fiscal_data`). */
export interface SavedFiscalData {
  readonly rfc: string;
  readonly razonSocial: string;
  readonly personType: PersonType | '';
  readonly regimenFiscal: string;
  readonly postcode: string;
  readonly usoCfdi: string;
  readonly formaPago: string;
}

/** An invoice `guestInvoiceAccess` hands back inline (base64 PDF and zip, XML raw or base64). */
export interface GuestInvoiceDocument {
  readonly status: string | null;
  readonly uuid: string | null;
  readonly rfc: string | null;
  readonly pdf: string | null;
  readonly cfdiXml: string | null;
  readonly timbreXml: string | null;
  readonly zip: string | null;
  readonly invoiceId: string | null;
}

export interface GuestInvoiceAccess {
  /** Upper case; null when Magento does not say. */
  readonly status: string | null;
  readonly invoiceMaxDays: number | null;
  readonly savedFiscalData: SavedFiscalData | null;
  readonly invoices: readonly GuestInvoiceDocument[];
  readonly requestStatus: {
    readonly requestId: string;
    readonly status: string;
    readonly canProceed: boolean | null;
  } | null;
}

/** The `validateGuestFiscalData` answer. */
export interface GuestFiscalCheck {
  readonly code: string;
  readonly message: string;
  /** `rfc.esValido`; false when Magento does not say. */
  readonly valid: boolean;
  readonly allowedUsosCfdi: readonly string[];
}

/** The `updateGuestOrderItemSatCode` answer; `code`/`description` are what the line now holds. */
export interface GuestSatCodeAnswer {
  /** Null when Magento does not say (the legacy only failed on `success === false`). */
  readonly success: boolean | null;
  readonly message: string;
  readonly sku: string;
  readonly code: string;
  readonly description: string;
}

/** The `requestGuestInvoice` answer. */
export interface GuestInvoiceAnswer {
  readonly success: boolean | null;
  /** Lower case; empty when Magento does not say. */
  readonly status: string;
  readonly requestId: string;
  readonly invoiceId: string;
  readonly message: string;
  readonly pdfBase64: string | null;
  /** Named base64 by Magento but sometimes the raw XML. */
  readonly xmlBase64: string | null;
}

/** What the result screen needs from an accepted request. */
export interface GuestIssuedInvoice {
  readonly completed: boolean;
  readonly invoiceId: string;
  readonly pdfBase64: string | null;
  readonly xmlBase64: string | null;
}

export const VALID_FISCAL_CODE = '200';
export const FISCAL_VALIDATION_ERROR = 'No pudimos validar tus datos fiscales. Intenta de nuevo.';
export const REQUEST_GUEST_INVOICE_ERROR = 'Error al solicitar la factura';
export const GUEST_SAT_CODE_ERROR = 'Error al guardar la clave SAT';
export const TERMS_URL = '/terminos-y-condiciones';
export const PRIVACY_URL = '/aviso-privacidad';
export const SUPPORT_EMAIL = 'orders@chupaprecios.com.mx';
export const WHATSAPP_URL = 'https://wa.me/526643119682';

/** Magento increment ids (same rule as the signed-in actions). */
export const GUEST_ORDER_NUMBER_PATTERN = /^[A-Za-z0-9-]{1,32}$/;
export const EMAIL_MAX_LENGTH = 254;

export function isGuestOrderNumber(value: string): boolean {
  return GUEST_ORDER_NUMBER_PATTERN.test(value);
}

export function isGuestEmail(value: string): boolean {
  return value.length <= EMAIL_MAX_LENGTH && validateEmail(value);
}

export function orderNotFoundMessage(orderNumber: string): string {
  return `No encontramos la orden ${orderNumber}. Verifica el número de orden y el correo.`;
}

const BLOCKED_ORDER_MESSAGES: Readonly<Record<string, string>> = {
  [GUEST_ACCESS.ORDER_CANCELLED]:
    'Esta orden se canceló porque no recibimos el pago, así que no puede facturarse.',
  [GUEST_ACCESS.PENDING_PAYMENT]:
    'Todavía no recibimos el pago de esta orden. Podrás facturarla en cuanto se confirme.',
};

/** The lookup form's line for a found order that cannot be invoiced (legacy `BLOCKED_ORDER_MESSAGES`). */
export function blockedOrderMessage(status: string | null): string | null {
  return (status && BLOCKED_ORDER_MESSAGES[status]) ?? null;
}

/**
 * Anything but ELIGIBLE locks the fiscal form: an unknown verdict is not
 * permission. A missing one does not (the access query can fail alone).
 */
export function isOrderBlocked(status: string | null): boolean {
  return Boolean(status) && status !== GUEST_ACCESS.ELIGIBLE;
}

const HELP_PANEL_STATUSES: readonly string[] = [
  GUEST_ACCESS.INVOICE_IN_PROGRESS,
  GUEST_ACCESS.ORDER_CANCELLED,
  GUEST_ACCESS.PENDING_PAYMENT,
  GUEST_ACCESS.WINDOW_EXPIRED,
];

/** On the request tab these verdicts swap the order summary for the help panel. */
export function hidesOrderSummary(tab: GuestInvoiceTab, status: string | null): boolean {
  return tab === 'generate' && status !== null && HELP_PANEL_STATUSES.includes(status);
}

export interface HelpCopy {
  readonly headline: string;
  readonly title: string;
  readonly text: string;
}

const HELP: Readonly<Record<string, HelpCopy>> = {
  idle: {
    headline: '¿Cómo buscar tu # de orden?',
    title: 'Revisa el email de tu compra',
    text: 'Encontrarás el número de orden en la parte superior.',
  },
  notFound: {
    headline: '¡No encontramos ninguna orden!',
    title: 'Revisa los datos de tu orden',
    text: 'Encontrarás el número de orden en el mail de compra que recibiste al finalizar la compra, y el email es aquel a donde te llegó esa confirmación de compra.',
  },
  pendingPayment: {
    headline: '¡Pago en proceso de validación!',
    title:
      'Para confirmar tu orden, necesitamos recibir tu comprobante de pago (transferencia o depósito).',
    text: 'Por favor, envíalo a: crm@chupaprecios.com.mx dentro de los 5 días hábiles siguientes para que tu orden sea procesado sin demoras.',
  },
  noLongerBillable: {
    headline: '¡Tenemos una noticia para ti!',
    title: 'El tiempo para facturar online venció',
    text: 'Comunícate con nuestro equipo lo antes posible para poder apoyarte con tu factura.',
  },
  inProgress: {
    headline: '¡Tu Factura está en camino!',
    title: 'Gracias por facturar tu orden',
    text: 'Tu documento se ha generado y llegará a tu bandeja de entrada en las próximas horas. También podrás descargarlo en el detalle de tu orden.',
  },
};

const STATUS_HELP: Readonly<Record<string, string>> = {
  [GUEST_ACCESS.INVOICE_IN_PROGRESS]: 'inProgress',
  [GUEST_ACCESS.ORDER_CANCELLED]: 'noLongerBillable',
  [GUEST_ACCESS.PENDING_PAYMENT]: 'pendingPayment',
  [GUEST_ACCESS.WINDOW_EXPIRED]: 'noLongerBillable',
};

/** Help panel copy: a failed search wins over any verdict, else the verdict, else the idle copy. */
export function helpCopyFor({
  notFound,
  status,
}: {
  readonly notFound: boolean;
  readonly status: string | null;
}): HelpCopy {
  const key = notFound ? 'notFound' : ((status && STATUS_HELP[status]) ?? 'idle');
  return HELP[key] ?? (HELP.idle as HelpCopy);
}

/** Legacy guest check: `String(codigo) === "200"` and `rfc.esValido`. */
export function isFiscalCheckValid(check: Pick<GuestFiscalCheck, 'code' | 'valid'>): boolean {
  return check.code === VALID_FISCAL_CODE && check.valid;
}

/** The SAT answers the allowed usos de CFDI as one comma separated string (some answers a list). */
export function parseAllowedUsosCfdi(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  return parts
    .filter((part): part is string => typeof part === 'string')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/** The legacy result reads "lista" when Magento says completed or already sends the PDF. */
export function isInvoiceCompleted({
  status,
  pdfBase64,
}: {
  readonly status: string;
  readonly pdfBase64: string | null;
}): boolean {
  return status === 'completed' || Boolean(pdfBase64);
}

/** Base name of the downloaded files: the first identifier available, else "factura". */
export function guestFileName(candidates: readonly (string | null | undefined)[]): string {
  return candidates.find((candidate) => Boolean(candidate)) ?? 'factura';
}
