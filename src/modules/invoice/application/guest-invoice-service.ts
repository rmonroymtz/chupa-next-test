import type { Logger } from 'pino';
import {
  InvoiceGatewayError,
  type GuestFiscalQuery,
  type GuestInvoiceGateway,
  type GuestInvoiceRequest,
  type GuestOrderKey,
} from '@/modules/invoice/application/ports';
import {
  FISCAL_VALIDATION_ERROR,
  GUEST_ACCESS,
  GUEST_SAT_CODE_ERROR,
  isFiscalCheckValid,
  isInvoiceCompleted,
  REQUEST_GUEST_INVOICE_ERROR,
  type GuestInvoiceAccess,
  type GuestIssuedInvoice,
  type GuestOrder,
} from '@/modules/invoice/domain/guest-invoice';
import type { InvoiceIssuer, SatCode } from '@/modules/invoice/domain/invoice';
import type { MetricsEmitter } from '@/shared/observability/metrics';

type Failed = { readonly status: 'failed' };

export type GuestLookupResult =
  | {
      readonly status: 'found';
      readonly order: GuestOrder;
      /** Null when the access query failed alone: the order still counts (legacy). */
      readonly access: GuestInvoiceAccess | null;
    }
  /** No order for the pair, or Magento said DATA_MISMATCH. */
  | { readonly status: 'not_found' }
  | Failed;

export type GuestFiscalResult =
  | { readonly status: 'valid' }
  /** `codigo` other than "200" or not `esValido`: Magento's `mensaje` or the legacy fallback. */
  | { readonly status: 'invalid'; readonly message: string }
  | { readonly status: 'cfdi_not_allowed' }
  | Failed;

export type GuestSatCodeResult =
  | {
      readonly status: 'ok';
      readonly sku: string;
      readonly code: string;
      readonly description: string;
    }
  | { readonly status: 'rejected'; readonly message: string }
  | Failed;

export type GuestInvoiceRequestResult =
  | { readonly status: 'requested'; readonly invoice: GuestIssuedInvoice }
  | { readonly status: 'rejected'; readonly message: string }
  | Failed;

export type GuestIssuerResult =
  { readonly status: 'ok'; readonly issuer: InvoiceIssuer | null } | Failed;

export type GuestSatSearchResult =
  { readonly status: 'ok'; readonly codes: readonly SatCode[] } | Failed;

export type GuestFiscalCommand = GuestOrderKey & GuestFiscalQuery & { readonly usoCfdi: string };
export type GuestInvoiceCommand = GuestOrderKey & GuestInvoiceRequest;

export interface GuestInvoiceService {
  /** `guestOrder` and `guestInvoiceAccess`, asked together (legacy single round trip). */
  lookup(key: GuestOrderKey): Promise<GuestLookupResult>;
  /** `validateGuestFiscalData`, then the uso de CFDI among `usosCFDIPermitidos`. */
  validateFiscalData(command: GuestFiscalCommand): Promise<GuestFiscalResult>;
  updateSatCode(
    command: GuestOrderKey & { readonly sku: string; readonly code: string },
  ): Promise<GuestSatCodeResult>;
  requestInvoice(command: GuestInvoiceCommand): Promise<GuestInvoiceRequestResult>;
  issuer(): Promise<GuestIssuerResult>;
  searchSatCodes(command: { readonly query: string }): Promise<GuestSatSearchResult>;
}

export interface GuestInvoiceServiceDeps {
  readonly gateway: GuestInvoiceGateway;
  readonly logger: Logger;
  readonly metrics: MetricsEmitter;
}

const keyOf = ({ orderNumber, email }: GuestOrderKey): GuestOrderKey => ({ orderNumber, email });

/**
 * Guest invoice use cases behind the public `/facturacion` Server Actions.
 * Emails, RFCs, names and order numbers are never logged: only the operation
 * and the error kind.
 */
export function createGuestInvoiceService({
  gateway,
  logger,
  metrics,
}: GuestInvoiceServiceDeps): GuestInvoiceService {
  function fail(operation: string, caught: unknown, step?: string): Failed {
    const kind = caught instanceof InvoiceGatewayError ? caught.kind : 'failure';
    logger.warn({ operation, ...(step ? { step } : {}), kind }, 'guest invoice operation failed');
    return { status: 'failed' };
  }

  function record(outcome: string): void {
    metrics.emitMetric({ name: 'GuestInvoiceRequest', value: 1, dimensions: { Outcome: outcome } });
  }

  return {
    async lookup(input) {
      const key = keyOf(input);
      // Each rejection is caught on its own so a failing query cannot discard
      // what its sibling already brought back (legacy).
      const [order, access] = await Promise.all([
        gateway.getGuestOrder(key).then(
          (value) => ({ ok: true as const, value }),
          (caught: unknown) => ({ ok: false as const, caught }),
        ),
        gateway.getGuestInvoiceAccess(key).catch((caught: unknown) => {
          fail('guest_lookup', caught, 'access');
          return null;
        }),
      ]);
      // The access query is the one that knows the pair belongs to different
      // purchases: the same dead end as a missing order, read first.
      if (access?.status === GUEST_ACCESS.DATA_MISMATCH) return { status: 'not_found' };
      if (!order.ok) return fail('guest_lookup', order.caught, 'order');
      if (!order.value) return { status: 'not_found' };
      return { status: 'found', order: order.value, access };
    },

    async validateFiscalData({ usoCfdi, rfc, name, postcode, regimenFiscal, ...key }) {
      try {
        const check = await gateway.validateGuestFiscalData(keyOf(key), {
          rfc,
          name,
          postcode,
          regimenFiscal,
        });
        if (!isFiscalCheckValid(check)) {
          return { status: 'invalid', message: check.message.trim() || FISCAL_VALIDATION_ERROR };
        }
        // The form's catalog is wider than what the SAT allows for this RFC.
        if (!check.allowedUsosCfdi.includes(usoCfdi)) return { status: 'cfdi_not_allowed' };
        return { status: 'valid' };
      } catch (caught) {
        return fail('guest_validate_fiscal_data', caught);
      }
    },

    async updateSatCode({ sku, code, ...key }) {
      try {
        const answer = await gateway.updateGuestSatCode(keyOf(key), { sku, code });
        if (answer.success === false) {
          return { status: 'rejected', message: answer.message.trim() || GUEST_SAT_CODE_ERROR };
        }
        return {
          status: 'ok',
          sku: answer.sku || sku,
          code: answer.code || code,
          description: answer.description,
        };
      } catch (caught) {
        return fail('guest_update_sat_code', caught);
      }
    },

    async requestInvoice({
      rfc,
      razonSocial,
      postcode,
      regimenFiscal,
      usoCfdi,
      formaPago,
      ...key
    }) {
      try {
        const answer = await gateway.requestGuestInvoice(keyOf(key), {
          rfc,
          razonSocial,
          postcode,
          regimenFiscal,
          usoCfdi,
          formaPago,
        });
        if (answer.success === false) {
          record('rejected');
          return {
            status: 'rejected',
            message: answer.message.trim() || REQUEST_GUEST_INVOICE_ERROR,
          };
        }
        const completed = isInvoiceCompleted(answer);
        record(completed ? 'ready' : 'processing');
        return {
          status: 'requested',
          invoice: {
            completed,
            invoiceId: answer.invoiceId,
            pdfBase64: answer.pdfBase64,
            xmlBase64: answer.xmlBase64,
          },
        };
      } catch (caught) {
        record('failed');
        return fail('guest_request_invoice', caught);
      }
    },

    async issuer() {
      try {
        return { status: 'ok', issuer: await gateway.getIssuer() };
      } catch (caught) {
        return fail('guest_issuer', caught);
      }
    },

    async searchSatCodes({ query }) {
      try {
        return { status: 'ok', codes: await gateway.searchSatCodes(query) };
      } catch (caught) {
        return fail('guest_search_sat_codes', caught);
      }
    },
  };
}
