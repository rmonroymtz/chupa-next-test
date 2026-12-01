import type { BillingRecord, CustomerOrder, EstafetaTracking } from '@/modules/order/domain/order';

/**
 * Pure rules of the order history, from the legacy PWA: `orderRow.js`,
 * `@chupaprecios/order-history` (`useOrderStatus`, `InvoiceStatusBadge`,
 * `InvoiceActionsBadge`), `useBillingInformation` and `billingInformation.js`.
 */

export const ORDER_PAGE_SIZE = 10;
export const ORDER_HISTORY_PATH = '/my-account/order-history';
export const WHATSAPP_URL = 'https://wa.me/526643119682';
export const BILLING_ADDRESS_HREF = `/my-account/billing-address?callbackUrl=${ORDER_HISTORY_PATH}`;

/** Days after `order_date` an order can still be invoiced online. */
export const INVOICE_WINDOW_DAYS = 60;
/** Legacy fallback delivery estimate: `order_date` + 15 days. */
const ESTIMATED_DELIVERY_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;

export const requestInvoiceHref = (number: string): string =>
  `/my-account/request-invoice/${encodeURIComponent(number)}`;

export const whatsappFollowUpHref = (number: string): string =>
  `${WHATSAPP_URL}?text=${encodeURIComponent(
    `Hola. Escribo para solicitar seguimiento a la facturación del pedido #${number}`,
  )}`;

/**
 * Reads the date formats Magento and Estafeta send as a local date:
 * `YYYY-MM-DD[ HH:MM[:SS]]` and `DD/MM/YYYY` (any separator). `null` when unreadable.
 */
export function parseMagentoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^\s*(\d{1,4})\D(\d{1,2})\D(\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(
    value,
  );
  if (!match) return null;
  const [, first = '', month = '', third = '', hours, minutes, seconds] = match;
  let year: number;
  let day: number;
  if (first.length === 4) [year, day] = [Number(first), Number(third)];
  else if (third.length === 4) [year, day] = [Number(third), Number(first)];
  else return null;
  const date = new Date(
    year,
    Number(month) - 1,
    day,
    Number(hours ?? 0),
    Number(minutes ?? 0),
    Number(seconds ?? 0),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

const upperDate = (date: Date, options: Intl.DateTimeFormatOptions): string =>
  date.toLocaleDateString('es-MX', options).toUpperCase();

/** "Pedido realizado" date: `1 DE AGOSTO DE 2026`. */
export function formatOrderPlacedDate(orderDate: string): string {
  const date = parseMagentoDate(orderDate);
  return date ? upperDate(date, { day: 'numeric', month: 'long', year: 'numeric' }) : orderDate;
}

export type StatusTone = 'canceled' | 'pending' | 'complete';

/** Row colour (legacy `getStatusClass`). */
export function statusTone(status: string): StatusTone | null {
  if (status === 'Canceled') return 'canceled';
  if (status === 'Pending') return 'pending';
  if (status === 'Complete' || status === 'Processing') return 'complete';
  return null;
}

const lastRecord = (records: readonly BillingRecord[]): BillingRecord | null =>
  records.length > 0 ? (records[records.length - 1] ?? null) : null;

export interface InvoiceBadge {
  readonly label: 'SIN FACTURAR' | 'FACTURADO' | 'REFACTURADO';
  /** Shown next to the label once invoiced. */
  readonly rfc: string | null;
}

/** Legacy `InvoiceStatusBadge`: driven by the last `billing_data` record. */
export function invoiceBadge(order: CustomerOrder): InvoiceBadge {
  const last = lastRecord(order.billingData);
  const invoiced = Boolean(last?.uuid) || last?.status === 'error';
  if (!last || !invoiced) return { label: 'SIN FACTURAR', rfc: null };
  return {
    label: last.status === 'refacturado' ? 'REFACTURADO' : 'FACTURADO',
    rfc: last.rfc,
  };
}

export interface OrderStatusLabel {
  readonly text: string;
  readonly tone: StatusTone;
}

const statusDate = (date: Date): string => upperDate(date, { day: 'numeric', month: 'long' });

function estimatedFromOrder(orderDate: string): string {
  const date = parseMagentoDate(orderDate);
  if (!date) return 'ENTREGA ESTIMADA';
  date.setDate(date.getDate() + ESTIMATED_DELIVERY_DAYS);
  return `ENTREGA ESTIMADA: ${statusDate(date)}`;
}

/**
 * Legacy `useOrderStatus`. Only a `Complete` order reads Estafeta: delivered
 * (`ENTREGADO`/`CONFIRMADO`) or its estimated date; otherwise `order_date` + 15 days.
 */
export function orderStatusLabel(
  order: CustomerOrder,
  tracking: Pick<EstafetaTracking, 'status' | 'deliveryDate'> | null,
): OrderStatusLabel {
  if (order.status === 'Canceled') return { text: 'ORDEN CANCELADA', tone: 'canceled' };
  if (order.status === 'Pending') return { text: 'ORDEN PENDIENTE DE PAGO', tone: 'pending' };
  if (order.status === 'Complete' && tracking) {
    const delivery = parseMagentoDate(tracking.deliveryDate);
    if (tracking.status === 'ENTREGADO' || tracking.status === 'CONFIRMADO') {
      return {
        text: delivery ? `ENTREGADO: ${statusDate(delivery)}` : 'ENTREGADO',
        tone: 'complete',
      };
    }
    if (delivery) return { text: `ENTREGA ESTIMADA: ${statusDate(delivery)}`, tone: 'complete' };
  }
  return { text: estimatedFromOrder(order.orderDate), tone: 'complete' };
}

/** Whole days on the calendar between two local times (DST-free). */
function elapsedDays(from: Date, to: Date): number {
  const utc = (date: Date) =>
    Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
    );
  return (utc(to) - utc(from)) / DAY_MS;
}

/**
 * Online invoicing window: from the order (one day of clock slack, as the
 * legacy) up to {@link INVOICE_WINDOW_DAYS} days after `order_date`.
 */
export function isInInvoiceWindow(orderDate: string, now: Date): boolean {
  const date = parseMagentoDate(orderDate);
  if (!date) return false;
  const days = elapsedDays(date, now);
  return days >= -1 && days <= INVOICE_WINDOW_DAYS;
}

/** Only a `Complete` order can be invoiced. */
export const isInvoiceable = (status: string): boolean => status === 'Complete';

export type InvoiceAction =
  | { readonly kind: 'awaiting_payment'; readonly label: 'Esperando pago' }
  | { readonly kind: 'payment_not_received'; readonly label: 'Pago no recibido' }
  | { readonly kind: 'in_process'; readonly label: 'Factura en proceso' }
  | {
      readonly kind: 'download';
      readonly label: 'Descargar PDF y XML';
      readonly record: BillingRecord;
    }
  | { readonly kind: 'request'; readonly label: 'Generar factura'; readonly href: string }
  | { readonly kind: 'contact'; readonly label: 'Comunícate con nosotros'; readonly href: string };

/** Legacy `InvoiceActionsBadge`, first match wins. */
export function invoiceAction(order: CustomerOrder, now: Date): InvoiceAction | null {
  if (order.status === 'Pending' && order.invoiceIds.length === 0) {
    return { kind: 'awaiting_payment', label: 'Esperando pago' };
  }
  if (order.status === 'Canceled')
    return { kind: 'payment_not_received', label: 'Pago no recibido' };
  if (!isInvoiceable(order.status)) return null;

  const last = lastRecord(order.billingData);
  if (last?.status === 'processing' || last?.status === 'error') {
    return { kind: 'in_process', label: 'Factura en proceso' };
  }
  if (last?.uuid) return { kind: 'download', label: 'Descargar PDF y XML', record: last };
  if (isInInvoiceWindow(order.orderDate, now)) {
    return { kind: 'request', label: 'Generar factura', href: requestInvoiceHref(order.number) };
  }
  return { kind: 'contact', label: 'Comunícate con nosotros', href: WHATSAPP_URL };
}

export type BillingBlockState =
  | 'canceled'
  | 'processing'
  | 'completed'
  | 'window_expired'
  | 'needs_fiscal_data'
  | 'ready_to_request'
  | 'pending_payment'
  | 'none';

export interface BillingBlockInput {
  readonly status: string;
  /** Status of the last `customerInvoices` record; `null` when not read (outside the window). */
  readonly invoiceStatus: string | null;
  /** Whether the customer saved fiscal data; `null` while unknown. */
  readonly hasFiscalData: boolean | null;
  readonly inWindow: boolean;
}

/**
 * Which billing block the order details show (legacy `billingInformation.js`
 * conditions, made exclusive). As in the legacy, "pending payment" only shows
 * to a customer with saved fiscal data.
 */
export function billingBlockState({
  status,
  invoiceStatus,
  hasFiscalData,
  inWindow,
}: BillingBlockInput): BillingBlockState {
  if (status === 'Canceled') return 'canceled';
  if (invoiceStatus === 'processing' || invoiceStatus === 'error') return 'processing';
  if (invoiceStatus === 'completed') return 'completed';
  const pending = invoiceStatus === 'pending';
  const invoiceable = isInvoiceable(status);
  if ((invoiceStatus === null || pending) && invoiceable && !inWindow) return 'window_expired';
  if (!pending || !inWindow || hasFiscalData === null) return 'none';
  if (invoiceable) return hasFiscalData ? 'ready_to_request' : 'needs_fiscal_data';
  return hasFiscalData ? 'pending_payment' : 'none';
}

/** Product page of an ordered item: the legacy upper-cases the sku segment of the url key. */
export function productHref(urlKey: string): string {
  const parts = urlKey.split('-');
  if (parts.length > 2 && parts[1]) parts[1] = parts[1].toUpperCase();
  return `/${parts.join('-')}.html`;
}

/** Estafeta date as `dd/mm/yyyy`, from `yyyy-mm-dd` or `dd-mm-yyyy`; unknown formats as given. */
export function formatTrackingDate(value: string): string {
  const parts = value.trim().replace(/\D/g, '-').split('-').filter(Boolean);
  if (parts.length !== 3) return value;
  const [a = '', month = '', c = ''] = parts;
  let year: string;
  let day: string;
  if (a.length === 4) [year, day] = [a, c];
  else if (c.length === 4) [year, day] = [c, a];
  else return value;
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
}

/** Estafeta time as `HH:MM`. */
export const formatTrackingTime = (value: string): string => value.trim().slice(0, 5);

/** Estafeta prefixes the signer with `SOE:`. */
export const cleanSignedBy = (value: string | null): string =>
  value ? value.replace(/^SOE:\s*/i, '').trim() : '';

export interface TrackingStep {
  readonly label: string;
  readonly completed: boolean;
}

/** Legacy Estafeta progress bar. */
export function trackingSteps(status: string | null): readonly TrackingStep[] {
  const confirmed = status === 'CONFIRMADO';
  const errorFlow = Boolean(status?.startsWith('DEVOLUCION') || status?.startsWith('INCIDENCIA'));
  const is = (...values: Array<string | null>) => confirmed || values.includes(status);
  return [
    { label: 'Importando', completed: is('DOCUMENTADO', null) },
    { label: 'Recolección', completed: is('RECOLECTADO', 'ALMACEN_ORIGEN') },
    { label: 'Tránsito', completed: is('EN_TRANSITO', 'ALMACEN_DESTINO', 'EN_REPARTO') },
    {
      label: errorFlow ? 'Contáctanos para más información' : 'Entregado',
      completed: confirmed || (!errorFlow && status === 'ENTREGADO'),
    },
  ];
}
