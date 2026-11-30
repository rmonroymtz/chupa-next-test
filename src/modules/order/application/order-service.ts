import type { Logger } from 'pino';
import { OrderGatewayError, type OrderGateway } from '@/modules/order/application/ports';
import type { BillingRecord, EstafetaTracking, OrdersPage } from '@/modules/order/domain/order';
import type { MetricsEmitter } from '@/shared/observability/metrics';

type Failure = { readonly status: 'not_authorized' } | { readonly status: 'failed' };

export type ListOrdersResult = { readonly status: 'ok'; readonly page: OrdersPage } | Failure;
export type InvoicesResult =
  { readonly status: 'ok'; readonly invoices: readonly BillingRecord[] } | Failure;
export type TrackingResult =
  { readonly status: 'ok'; readonly tracking: EstafetaTracking | null } | Failure;
export type FiscalDataResult = { readonly status: 'ok'; readonly hasFiscalData: boolean } | Failure;

export interface OrderService {
  listOrders(command: {
    readonly token: string;
    readonly currentPage: number;
  }): Promise<ListOrdersResult>;
  invoices(command: {
    readonly token: string;
    readonly incrementId: string;
  }): Promise<InvoicesResult>;
  tracking(command: {
    readonly token: string;
    readonly incrementId: string;
  }): Promise<TrackingResult>;
  fiscalData(command: { readonly token: string }): Promise<FiscalDataResult>;
}

export interface OrderServiceDeps {
  readonly gateway: OrderGateway;
  readonly logger: Logger;
  readonly metrics: MetricsEmitter;
}

/**
 * Order history use cases behind the Server Actions. Read-only. Tokens and
 * order data (addresses, RFCs, invoices) are never logged: only the operation
 * and the error kind.
 */
export function createOrderService({ gateway, logger, metrics }: OrderServiceDeps): OrderService {
  async function read<T>(operation: string, run: () => Promise<T>): Promise<T | Failure> {
    try {
      return await run();
    } catch (caught) {
      const kind = caught instanceof OrderGatewayError ? caught.kind : 'failure';
      const outcome = kind === 'not_authorized' ? 'not_authorized' : 'failed';
      metrics.emitMetric({
        name: 'OrderRead',
        value: 1,
        dimensions: { Operation: operation, Outcome: outcome },
      });
      if (outcome === 'failed') logger.warn({ operation, kind }, 'order read failed');
      return { status: outcome };
    }
  }

  return {
    listOrders: ({ token, currentPage }) =>
      read('list_orders', async () => ({
        status: 'ok' as const,
        page: await gateway.listOrders(token, currentPage),
      })),
    invoices: ({ token, incrementId }) =>
      read('customer_invoices', async () => ({
        status: 'ok' as const,
        invoices: await gateway.customerInvoices(token, incrementId),
      })),
    tracking: ({ token, incrementId }) =>
      read('estafeta_tracking', async () => ({
        status: 'ok' as const,
        tracking: await gateway.estafetaTracking(token, incrementId),
      })),
    fiscalData: ({ token }) =>
      read('fiscal_data', async () => ({
        status: 'ok' as const,
        hasFiscalData: await gateway.hasFiscalData(token),
      })),
  };
}
