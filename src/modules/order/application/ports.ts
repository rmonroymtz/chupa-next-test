import type {
  BillingRecord,
  EstafetaTracking,
  OrdersPage,
  ReorderOrder,
} from '@/modules/order/domain/order';

export type OrderGatewayErrorKind = 'not_authorized' | 'failure';

export class OrderGatewayError extends Error {
  override readonly name = 'OrderGatewayError';
  constructor(
    readonly kind: OrderGatewayErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** Magento order history operations. Every method rejects with an {@link OrderGatewayError}. */
export interface OrderGateway {
  /** `GetCustomerOrders`, newest first, {@link ORDER_PAGE_SIZE} per page. */
  listOrders(token: string, currentPage: number): Promise<OrdersPage>;
  /** `customerInvoices(increment_id)`: the CFDI records of an order, oldest first. */
  customerInvoices(token: string, incrementId: string): Promise<readonly BillingRecord[]>;
  /** First `estafetaTrackingHistory(increment_id)` entry; `null` when Estafeta has none. */
  estafetaTracking(token: string, incrementId: string): Promise<EstafetaTracking | null>;
  /**
   * Whether the customer saved at least one `customerBillingData` record.
   * Minimal read kept here until the billing module owns the fiscal data.
   */
  hasFiscalData(token: string): Promise<boolean>;
  /** One order of the customer by number, with what "Volver a comprar" reads; `null` when missing. */
  orderForReorder(token: string, number: string): Promise<ReorderOrder | null>;
}
