import type { Logger } from 'pino';
import {
  BillingGatewayError,
  type BillingDataInput,
  type BillingGateway,
  type BillingRecord,
  type FiscalDataCheck,
  type FiscalDataQuery,
  type RegimenOption,
  type UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { fiscalDataErrorMessage } from '@/modules/billing/domain/billing-form';
import type { MetricsEmitter } from '@/shared/observability/metrics';

export type ListBillingResult =
  | { readonly status: 'ok'; readonly records: readonly BillingRecord[] }
  | { readonly status: 'not_authorized' }
  | { readonly status: 'failed' };

export type CatalogsResult =
  | {
      readonly status: 'ok';
      readonly regimenes: readonly RegimenOption[];
      readonly usosCfdi: readonly UsoCfdiOption[];
    }
  | { readonly status: 'failed' };

export type FiscalDataCheckResult =
  | { readonly status: 'ok'; readonly check: FiscalDataCheck }
  | { readonly status: 'not_authorized' }
  | { readonly status: 'failed' };

export type SaveBillingResult =
  | { readonly status: 'saved' }
  /** `validateRfc` listed the RFC. */
  | { readonly status: 'rfc_blacklisted' }
  /** `validarDatosFiscales` rejected the data; `message` is what the shopper reads. */
  | { readonly status: 'invalid_fiscal_data'; readonly message: string }
  | { readonly status: 'not_authorized' }
  | { readonly status: 'failed' };

export type RemoveBillingResult =
  | { readonly status: 'saved' }
  | { readonly status: 'not_authorized' }
  | { readonly status: 'failed' };

export interface BillingService {
  list(command: { readonly token: string }): Promise<ListBillingResult>;
  /** Both SAT catalogs (`regimenesFiscales`, `getCfdis`); a null token reads them as a guest. */
  catalogs(command: { readonly token: string | null }): Promise<CatalogsResult>;
  /** `validarDatosFiscales` alone, for the invoice flows that check before stamping. */
  validateFiscalData(command: {
    readonly token: string | null;
    readonly query: FiscalDataQuery;
  }): Promise<FiscalDataCheckResult>;
  /**
   * Legacy save order: `validateRfc` (blacklist), then `validarDatosFiscales`
   * (without the regimen), then `createBillingData` (no id) or `updateBillingData`.
   */
  save(command: {
    readonly token: string;
    readonly id: number | null;
    readonly data: BillingDataInput;
  }): Promise<SaveBillingResult>;
  remove(command: { readonly token: string; readonly id: number }): Promise<RemoveBillingResult>;
}

export interface BillingServiceDeps {
  readonly gateway: BillingGateway;
  readonly logger: Logger;
  readonly metrics: MetricsEmitter;
}

/**
 * Fiscal data use cases behind the Server Actions. Tokens, RFCs and names are
 * never logged: only the operation, the step and the error kind.
 */
export function createBillingService({
  gateway,
  logger,
  metrics,
}: BillingServiceDeps): BillingService {
  const kindOf = (caught: unknown) =>
    caught instanceof BillingGatewayError ? caught.kind : ('failure' as const);

  function record(operation: string, outcome: string): void {
    metrics.emitMetric({
      name: 'BillingChange',
      value: 1,
      dimensions: { Operation: operation, Outcome: outcome },
    });
  }

  return {
    async list({ token }) {
      try {
        return { status: 'ok', records: await gateway.listBillingData(token) };
      } catch (caught) {
        const kind = kindOf(caught);
        if (kind === 'not_authorized') return { status: 'not_authorized' };
        logger.warn({ kind }, 'billing data list failed');
        return { status: 'failed' };
      }
    },

    async catalogs({ token }) {
      try {
        const [regimenes, usosCfdi] = await Promise.all([
          gateway.getRegimenes(token),
          gateway.getUsosCfdi(token),
        ]);
        return { status: 'ok', regimenes, usosCfdi };
      } catch (caught) {
        logger.warn({ kind: kindOf(caught) }, 'billing catalogs read failed');
        return { status: 'failed' };
      }
    },

    async validateFiscalData({ token, query }) {
      try {
        return { status: 'ok', check: await gateway.validateFiscalData(token, query) };
      } catch (caught) {
        const kind = kindOf(caught);
        if (kind === 'not_authorized') return { status: 'not_authorized' };
        logger.warn({ kind }, 'fiscal data validation failed');
        return { status: 'failed' };
      }
    },

    async save({ token, id, data }) {
      const operation = id === null ? 'create' : 'update';
      let step = 'validate_rfc';
      try {
        if (await gateway.isRfcListed(token, data.rfc)) {
          record(operation, 'rfc_blacklisted');
          return { status: 'rfc_blacklisted' };
        }
        step = 'validate_fiscal_data';
        const check = await gateway.validateFiscalData(token, {
          rfc: data.rfc,
          postcode: data.postcode,
          name: data.razonSocial,
        });
        if (!check.valid) {
          record(operation, 'invalid_fiscal_data');
          return { status: 'invalid_fiscal_data', message: fiscalDataErrorMessage(check.status) };
        }
        step = operation;
        if (id === null) await gateway.createBillingData(token, data);
        else await gateway.updateBillingData(token, id, data);
        record(operation, 'saved');
        return { status: 'saved' };
      } catch (caught) {
        const kind = kindOf(caught);
        const outcome = kind === 'not_authorized' ? 'not_authorized' : 'failed';
        record(operation, outcome);
        logger.warn({ operation, step, kind }, 'billing data save failed');
        return { status: outcome };
      }
    },

    async remove({ token, id }) {
      try {
        await gateway.deleteBillingData(token, id);
        record('delete', 'saved');
        return { status: 'saved' };
      } catch (caught) {
        const kind = kindOf(caught);
        const outcome = kind === 'not_authorized' ? 'not_authorized' : 'failed';
        record('delete', outcome);
        logger.warn({ operation: 'delete', kind }, 'billing data delete failed');
        return { status: outcome };
      }
    },
  };
}
