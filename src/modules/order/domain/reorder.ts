import { parseMagentoDate, WHATSAPP_URL } from '@/modules/order/domain/order-rules';

/**
 * Pure rules of "Volver a comprar", from the legacy PWA
 * `@chupaprecios/order-history/reorder` (`constants.js`, `utils/reorderItems.js`,
 * `services/reorderService.js`).
 */

export const REORDERABLE_ORDER_STATUSES: readonly string[] = ['Complete', 'Processing'];

/** Each product is confirmed on its own; past this CHAPI wait it stays unconfirmed. */
export const CONFIRM_TIMEOUT_MS = 10_000;
/** How long adding waits for Magento to refresh an external product; past it, it adds anyway. */
export const SYNC_WAIT_MS = 5_000;

/**
 * Legacy `ITEM_STATUS`, without `PRICE_UPDATED` and `OTHER_STORE`: the legacy
 * never produces them (no visit token yet, no store check).
 */
export type ReorderItemStatus =
  | 'confirming'
  | 'confirmed'
  | 'unconfirmed'
  | 'unavailable'
  | 'chapi_unavailable'
  | 'added'
  | 'add_failed'
  | 'cart_limit';

/** Answer of the confirmation of one product. */
export type ConfirmStatus = Extract<
  ReorderItemStatus,
  'confirmed' | 'unconfirmed' | 'unavailable' | 'chapi_unavailable'
>;
/** Answer of adding one product to the cart. */
export type AddStatus = Extract<
  ReorderItemStatus,
  'added' | 'unavailable' | 'cart_limit' | 'add_failed'
>;

export const isReorderableOrder = (status: string): boolean =>
  REORDERABLE_ORDER_STATUSES.includes(status);

/** Only a confirmed product can be ticked and counted in the summary. */
export const isSelectable = (status: ReorderItemStatus): boolean => status === 'confirmed';

/** These offer "Reintentar" on that product alone. */
export const isRetryable = (status: ReorderItemStatus): boolean =>
  status === 'unconfirmed' || status === 'add_failed';

export interface ReorderTarget {
  readonly isExternal: boolean;
  /** CHAPI store (`ebay`, `amazon`…) of an external product; null otherwise. */
  readonly store: string | null;
}

/**
 * Legacy `toReorderItem`: the store is the first `-` segment of the url key
 * (never the SKU: the url key loses the case of Amazon ASINs and Acme encodes
 * it). Only the stores CHAPI serves (`CHAPI_STORES_AVAILABLE`, here
 * `PRODUCT_VENDORS`) count as external: a native product also has a first segment.
 */
export function reorderTarget(urlKey: string, chapiStores: readonly string[]): ReorderTarget {
  const prefix = urlKey.includes('-') ? (urlKey.split('-')[0] ?? '') : '';
  return chapiStores.includes(prefix)
    ? { isExternal: true, store: prefix }
    : { isExternal: false, store: null };
}

/** `user_errors` codes that mean the product cannot be bought at all. */
export const UNAVAILABLE_CODES: readonly string[] = ['PRODUCT_NOT_FOUND', 'NOT_SALABLE'];

/**
 * A product the cart refused: unavailable for {@link UNAVAILABLE_CODES}; any
 * other error goes back to the shopper as the message the cart gave
 * (insufficient stock, a cart limit).
 */
export function userErrorsOutcome(
  errors: readonly { readonly code: string; readonly message: string }[],
): { readonly status: 'unavailable' | 'cart_limit'; readonly message: string } {
  const message = [...new Set(errors.map((error) => error.message))].join(' ');
  return UNAVAILABLE_CODES.includes(errors[0]?.code ?? '')
    ? { status: 'unavailable', message }
    : { status: 'cart_limit', message };
}

export interface SummaryState {
  readonly status: ReorderItemStatus;
  readonly price: number | null;
  readonly quantity: number;
  readonly selected: boolean;
}

/** Legacy `summarize`: counts distinct products, not pieces; subtotal rounded to cents. */
export function summarizeReorder(states: Readonly<Record<string, SummaryState>>): {
  readonly count: number;
  readonly subtotal: number;
} {
  const chosen = Object.values(states).filter(
    (state) => isSelectable(state.status) && state.selected && state.price !== null,
  );
  const subtotal = chosen.reduce((total, state) => total + (state.price ?? 0) * state.quantity, 0);
  return { count: chosen.length, subtotal: Math.round(subtotal * 100) / 100 };
}

/** The ordered quantity, capped by the CHAPI stock when known. */
export const initialQuantity = (ordered: number, stock: number | null): number =>
  Math.max(1, stock ? Math.min(ordered, stock) : ordered);

/** Legacy `formatOrderDate`: es-MX short date, empty when unreadable. */
export function formatReorderDate(orderDate: string): string {
  const date = parseMagentoDate(orderDate);
  return date
    ? date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
}

export const buildSupportUrl = ({
  productName,
  orderNumber,
}: {
  readonly productName: string;
  readonly orderNumber: string;
}): string =>
  `${WHATSAPP_URL}?text=${encodeURIComponent(
    `Hola, quiero volver a comprar "${productName}" de mi pedido ${orderNumber}.`,
  )}`;
