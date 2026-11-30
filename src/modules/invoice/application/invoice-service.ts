import type { Logger } from 'pino';
import type { BillingService } from '@/modules/billing/application/billing-service';
import type {
  BillingRecord,
  RegimenOption,
  UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { fiscalDataErrorMessage } from '@/modules/billing/domain/billing-form';
import { InvoiceGatewayError, type InvoiceGateway } from '@/modules/invoice/application/ports';
import {
  loadRedirect,
  stampDestination,
  STAMP_ERROR_FALLBACK,
  type InvoiceDestination,
  type InvoiceIssuer,
  type InvoiceItem,
  type InvoiceRecord,
  type OrderInvoiceDetails,
  type SatCode,
} from '@/modules/invoice/domain/invoice';
import type { MetricsEmitter } from '@/shared/observability/metrics';

type Unauthorized = { readonly status: 'not_authorized' };
type Failed = { readonly status: 'failed' };

export type LoadRequestResult =
  | {
      readonly status: 'ok';
      readonly order: OrderInvoiceDetails;
      /** Null when Magento does not answer it: the issuer block is then hidden (legacy). */
      readonly issuer: InvoiceIssuer | null;
      readonly records: readonly BillingRecord[];
      readonly regimenes: readonly RegimenOption[];
      readonly usosCfdi: readonly UsoCfdiOption[];
    }
  | { readonly status: 'redirect'; readonly to: InvoiceDestination }
  | { readonly status: 'not_found' }
  | Unauthorized
  | Failed;

export type InvoiceFilesResult =
  { readonly status: 'ok'; readonly record: InvoiceRecord | null } | Unauthorized | Failed;

export type SearchSatCodesResult =
  { readonly status: 'ok'; readonly codes: readonly SatCode[] } | Unauthorized | Failed;

export type UpdateSatCodeResult =
  | { readonly status: 'ok'; readonly items: readonly InvoiceItem[] }
  /** Magento answered `success: false`; `message` is its text. */
  | { readonly status: 'rejected'; readonly message: string }
  | Unauthorized
  | Failed;

export type RequestInvoiceResult =
  | { readonly status: InvoiceDestination }
  /** `validarDatosFiscales` said not valid: its `estatus`, or the legacy fallback. */
  | { readonly status: 'invalid_fiscal_data'; readonly message: string }
  | { readonly status: 'cfdi_not_allowed' }
  /** `stampInvoice` answered `error`: its message (the legacy swallowed it). */
  | { readonly status: 'stamp_failed'; readonly message: string }
  /** The fiscal data record is not the customer's (any more). */
  | { readonly status: 'not_found' }
  | Unauthorized
  | Failed;

interface OrderCommand {
  readonly token: string;
  readonly incrementId: string;
}

export interface RequestInvoiceCommand extends OrderCommand {
  readonly billingDataId: number;
  readonly regimenFiscal: string;
  readonly usoCfdi: string;
  readonly formaPago: string;
}

export interface InvoiceService {
  /** Everything `/my-account/request-invoice/:id` shows, or where to go instead. */
  loadRequest(command: OrderCommand): Promise<LoadRequestResult>;
  /** The first `billing_data` record (legacy ready page). */
  invoiceFiles(command: OrderCommand): Promise<InvoiceFilesResult>;
  searchSatCodes(command: {
    readonly token: string;
    readonly query: string;
  }): Promise<SearchSatCodesResult>;
  /** `updateOrderItemSatCode`, then the order lines again (legacy refetch). */
  updateSatCode(
    command: OrderCommand & { readonly sku: string; readonly code: string },
  ): Promise<UpdateSatCodeResult>;
  /**
   * Legacy submit order after the SAT code check: `validarDatosFiscales` on the
   * saved record, the uso de CFDI among `usosCFDIPermitidos`, then `stampInvoice`.
   */
  requestInvoice(command: RequestInvoiceCommand): Promise<RequestInvoiceResult>;
}

export interface InvoiceServiceDeps {
  readonly gateway: InvoiceGateway;
  /** The fiscal data module: records, catalogs and `validarDatosFiscales` are its operations. */
  readonly billing: Pick<BillingService, 'list' | 'catalogs' | 'validateFiscalData'>;
  readonly logger: Logger;
  readonly metrics: MetricsEmitter;
}

/** The billing service answered not_authorized inside a multi-step use case. */
class BillingNotAuthorized extends Error {}

/**
 * Signed-in invoice use cases behind the Server Actions. Tokens, RFCs, names
 * and order numbers are never logged: only the operation, the step and the
 * error kind.
 */
export function createInvoiceService({
  gateway,
  billing,
  logger,
  metrics,
}: InvoiceServiceDeps): InvoiceService {
  const kindOf = (caught: unknown) =>
    caught instanceof BillingNotAuthorized
      ? ('not_authorized' as const)
      : caught instanceof InvoiceGatewayError
        ? caught.kind
        : ('failure' as const);

  function fail(operation: string, caught: unknown, step?: string): Unauthorized | Failed {
    const kind = kindOf(caught);
    if (kind === 'not_authorized') return { status: 'not_authorized' };
    logger.warn({ operation, ...(step ? { step } : {}), kind }, 'invoice operation failed');
    return { status: 'failed' };
  }

  function record(outcome: string): void {
    metrics.emitMetric({
      name: 'InvoiceRequest',
      value: 1,
      dimensions: { Outcome: outcome },
    });
  }

  return {
    async loadRequest({ token, incrementId }) {
      try {
        const [details, billingRecords, issuer, list, catalogs] = await Promise.all([
          gateway.getOrderInvoiceDetails(token, incrementId),
          gateway.getOrderBilling(token, incrementId),
          // The legacy hid the issuer block without data: a failed read is not fatal.
          gateway.getIssuer(token).catch((caught: unknown) => {
            if (kindOf(caught) === 'not_authorized') throw caught;
            logger.warn(
              { operation: 'load_request', step: 'issuer' },
              'invoice issuer read failed',
            );
            return null;
          }),
          billing.list({ token }),
          billing.catalogs({ token }),
        ]);
        if (!details) return { status: 'not_found' };
        const to = loadRedirect({
          records: billingRecords,
          canRequestInvoice: details.canRequestInvoice,
        });
        if (to) return { status: 'redirect', to };
        if (list.status === 'not_authorized') return { status: 'not_authorized' };
        if (list.status !== 'ok' || catalogs.status !== 'ok') return { status: 'failed' };
        return {
          status: 'ok',
          order: details,
          issuer,
          records: list.records,
          regimenes: catalogs.regimenes,
          usosCfdi: catalogs.usosCfdi,
        };
      } catch (caught) {
        return fail('load_request', caught);
      }
    },

    async invoiceFiles({ token, incrementId }) {
      try {
        const records = await gateway.getOrderBilling(token, incrementId);
        return { status: 'ok', record: records[0] ?? null };
      } catch (caught) {
        return fail('invoice_files', caught);
      }
    },

    async searchSatCodes({ token, query }) {
      try {
        return { status: 'ok', codes: await gateway.searchSatCodes(token, query) };
      } catch (caught) {
        return fail('search_sat_codes', caught);
      }
    },

    async updateSatCode({ token, incrementId, sku, code }) {
      try {
        const update = await gateway.updateSatCode(token, { incrementId, sku, code });
        if (!update.success) return { status: 'rejected', message: update.message };
        const details = await gateway.getOrderInvoiceDetails(token, incrementId);
        if (!details) return { status: 'failed' };
        return { status: 'ok', items: details.items };
      } catch (caught) {
        return fail('update_sat_code', caught);
      }
    },

    async requestInvoice({ token, incrementId, billingDataId, regimenFiscal, usoCfdi, formaPago }) {
      let step = 'billing_data';
      try {
        const list = await billing.list({ token });
        if (list.status === 'not_authorized') throw new BillingNotAuthorized();
        if (list.status !== 'ok') throw new Error('billing data list failed');
        const saved = list.records.find((entry) => entry.id === billingDataId);
        if (!saved) {
          record('not_found');
          return { status: 'not_found' };
        }

        step = 'validate_fiscal_data';
        const validation = await billing.validateFiscalData({
          token,
          query: {
            rfc: saved.rfc,
            postcode: saved.postcode,
            name: saved.razonSocial,
            regimenFiscal,
          },
        });
        if (validation.status === 'not_authorized') throw new BillingNotAuthorized();
        if (validation.status !== 'ok') throw new Error('fiscal data validation failed');
        if (!validation.check.valid) {
          record('invalid_fiscal_data');
          return {
            status: 'invalid_fiscal_data',
            message: fiscalDataErrorMessage(validation.check.status),
          };
        }
        if (!validation.check.allowedUsosCfdi.includes(usoCfdi)) {
          record('cfdi_not_allowed');
          return { status: 'cfdi_not_allowed' };
        }

        step = 'stamp';
        const answer = await gateway.stampInvoice(token, {
          billingDataId,
          fiscalRegime: regimenFiscal,
          cfdiUsage: usoCfdi,
          formaPago,
          incrementId,
        });
        const destination = stampDestination(answer.status);
        record(destination === 'error' ? 'stamp_failed' : destination);
        if (destination === 'error') {
          return { status: 'stamp_failed', message: answer.message.trim() || STAMP_ERROR_FALLBACK };
        }
        return { status: destination };
      } catch (caught) {
        const result = fail('request_invoice', caught, step);
        record(result.status);
        return result;
      }
    },
  };
}
