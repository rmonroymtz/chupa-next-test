/**
 * Order history model, from the legacy `GetCustomerOrders` (`CustomerOrdersFragment`),
 * `customerInvoices` and `estafetaTrackingHistory` answers. Every Magento field is
 * optional here: the custom ones (`billing_data`, Estafeta) are not in the public
 * schema and are parsed defensively by the gateway.
 */

export interface Money {
  readonly value: number;
  readonly currency: string;
}

export interface OrderAddress {
  readonly firstName: string;
  readonly lastName: string;
  readonly street: readonly string[];
  readonly city: string;
  readonly region: string;
  readonly postcode: string;
  readonly countryCode: string;
  readonly telephone: string;
}

/** One CFDI request of an order (`billing_data` item, or `customerInvoices` item). */
export interface BillingRecord {
  /** `pending`, `processing`, `error`, `completed`, `refacturado`… as Magento sends it. */
  readonly status: string | null;
  readonly uuid: string | null;
  readonly rfc: string | null;
  /** Base64 PDF. */
  readonly pdf: string | null;
  /** The CFDI XML, raw or base64. */
  readonly cfdiXml: string | null;
  readonly orderIncrementId: string | null;
  readonly errorMessage: string | null;
}

export interface OrderItemOption {
  readonly label: string;
  readonly value: string;
}

export interface OrderItem {
  readonly id: string;
  readonly name: string;
  readonly sku: string;
  readonly urlKey: string;
  readonly salePrice: Money | null;
  readonly options: readonly OrderItemOption[];
  readonly quantity: number;
}

export interface OrderTotals {
  readonly subtotal: Money | null;
  readonly discounts: readonly Money[];
  readonly tax: Money | null;
  readonly shipping: Money | null;
  readonly grandTotal: Money | null;
}

export interface CustomerOrder {
  /** Magento uid (base64 of the entity id). */
  readonly id: string;
  /** Increment id shown to the shopper (`000000123`). */
  readonly number: string;
  /** Magento `order_date`, `YYYY-MM-DD HH:MM:SS`. */
  readonly orderDate: string;
  /** Magento status label: `Pending`, `Processing`, `Complete`, `Canceled`… */
  readonly status: string;
  readonly items: readonly OrderItem[];
  readonly billingAddress: OrderAddress | null;
  readonly shippingAddress: OrderAddress | null;
  /** CFDI requests, oldest first (the last one is the current one). */
  readonly billingData: readonly BillingRecord[];
  readonly invoiceIds: readonly string[];
  /** Payment method names, in Magento order. */
  readonly paymentMethods: readonly string[];
  /** First tracking number of the first shipment (legacy `shipments[0].tracking[0].number`). */
  readonly trackingNumber: string | null;
  readonly shippingMethod: string | null;
  readonly purchaseOrder: string | null;
  readonly totals: OrderTotals;
}

/** What "Volver a comprar" reads of an order, straight from Magento. */
export interface ReorderOrder {
  readonly number: string;
  readonly status: string;
  readonly items: readonly OrderItem[];
}

export interface OrdersPage {
  readonly orders: readonly CustomerOrder[];
  readonly currentPage: number;
  readonly totalPages: number;
  readonly totalCount: number;
}

export interface TrackingEvent {
  readonly activity: string;
  readonly location: string;
  readonly date: string;
  readonly time: string;
}

/** First entry of `estafetaTrackingHistory` (the legacy only reads `[0]`). */
export interface EstafetaTracking {
  readonly trackingNumber: string | null;
  readonly status: string | null;
  readonly signedBy: string | null;
  readonly deliveryDate: string | null;
  readonly deliveryTime: string | null;
  readonly deliveryLocation: string | null;
  readonly progress: readonly TrackingEvent[];
}
