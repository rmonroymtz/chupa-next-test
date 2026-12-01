import type {
  InvoiceIssuer,
  InvoiceRecord,
  OrderInvoiceDetails,
  SatCode,
} from '@/modules/invoice/domain/invoice';

/** What `updateOrderItemSatCode` receives (legacy `UpdateSatCodeInput`). */
export interface SatCodeChange {
  readonly incrementId: string;
  readonly sku: string;
  readonly code: string;
}

export interface SatCodeUpdate {
  readonly success: boolean;
  readonly message: string;
}

/** Legacy `StampInvoiceInput`. */
export interface StampRequest {
  readonly billingDataId: number;
  readonly fiscalRegime: string;
  readonly cfdiUsage: string;
  readonly formaPago: string;
  readonly incrementId: string;
}

/** The `stampInvoice` answer, without the documents (the ready page reads them from `billing_data`). */
export interface StampAnswer {
  readonly success: boolean;
  /** `completed`, `error`, `processing`…; empty when Magento does not say. */
  readonly status: string;
  readonly message: string;
}

export type InvoiceGatewayErrorKind = 'not_authorized' | 'failure';

export class InvoiceGatewayError extends Error {
  override readonly name = 'InvoiceGatewayError';
  constructor(
    readonly kind: InvoiceGatewayErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/**
 * Magento invoice operations (custom schema, unverified on the real Magento:
 * answers are parsed defensively, O1). Every method rejects with an
 * {@link InvoiceGatewayError}.
 */
export interface InvoiceGateway {
  /** `customer.orders(filter: {number: {eq}}).billing_data`; empty without the order. */
  getOrderBilling(token: string, incrementId: string): Promise<readonly InvoiceRecord[]>;
  /** Null when Magento answers no order. */
  getOrderInvoiceDetails(token: string, incrementId: string): Promise<OrderInvoiceDetails | null>;
  getIssuer(token: string): Promise<InvoiceIssuer | null>;
  searchSatCodes(token: string, query: string): Promise<readonly SatCode[]>;
  updateSatCode(token: string, change: SatCodeChange): Promise<SatCodeUpdate>;
  stampInvoice(token: string, request: StampRequest): Promise<StampAnswer>;
}
