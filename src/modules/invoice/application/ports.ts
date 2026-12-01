import type {
  GuestFiscalCheck,
  GuestInvoiceAccess,
  GuestInvoiceAnswer,
  GuestOrder,
  GuestSatCodeAnswer,
} from '@/modules/invoice/domain/guest-invoice';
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

/** The proof of access of every guest operation: Magento checks the pair. */
export interface GuestOrderKey {
  readonly orderNumber: string;
  readonly email: string;
}

/** What `validateGuestFiscalData` checks. */
export interface GuestFiscalQuery {
  readonly rfc: string;
  /** Razón social or name. */
  readonly name: string;
  readonly postcode: string;
  readonly regimenFiscal: string;
}

/** The `requestGuestInvoice` input. */
export interface GuestInvoiceRequest {
  readonly rfc: string;
  readonly razonSocial: string;
  readonly postcode: string;
  readonly regimenFiscal: string;
  readonly usoCfdi: string;
  readonly formaPago: string;
}

/**
 * Magento guest invoice operations, without a customer token (custom schema,
 * unverified on the real Magento: answers are parsed defensively, O1). Every
 * method rejects with an {@link InvoiceGatewayError}.
 */
export interface GuestInvoiceGateway {
  /** Null when Magento has no order for the pair (it answers a GraphQL error or no order). */
  getGuestOrder(key: GuestOrderKey): Promise<GuestOrder | null>;
  /** Null when Magento answers nothing usable. */
  getGuestInvoiceAccess(key: GuestOrderKey): Promise<GuestInvoiceAccess | null>;
  validateGuestFiscalData(key: GuestOrderKey, query: GuestFiscalQuery): Promise<GuestFiscalCheck>;
  /** The order number is also the line's `increment_id` (legacy). */
  updateGuestSatCode(
    key: GuestOrderKey,
    change: { readonly sku: string; readonly code: string },
  ): Promise<GuestSatCodeAnswer>;
  requestGuestInvoice(
    key: GuestOrderKey,
    request: GuestInvoiceRequest,
  ): Promise<GuestInvoiceAnswer>;
  getIssuer(): Promise<InvoiceIssuer | null>;
  searchSatCodes(query: string): Promise<readonly SatCode[]>;
}
