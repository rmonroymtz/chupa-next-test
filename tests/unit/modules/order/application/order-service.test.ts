import { describe, expect, it, vi } from 'vitest';
import {
  incrementIdInputSchema,
  listOrdersInputSchema,
} from '@/modules/order/application/order-input';
import { createOrderService } from '@/modules/order/application/order-service';
import { OrderGatewayError, type OrderGateway } from '@/modules/order/application/ports';
import type { OrdersPage } from '@/modules/order/domain/order';
import { createCapturingObservability } from '../../../../support/observability';

const TOKEN = 'secret.jwt.token';
const PAGE: OrdersPage = { orders: [], currentPage: 1, totalPages: 1, totalCount: 0 };

function setup(gateway: Partial<Record<keyof OrderGateway, unknown>>) {
  const observability = createCapturingObservability();
  const service = createOrderService({
    gateway: gateway as unknown as OrderGateway,
    logger: observability.logger,
    metrics: observability.metrics,
  });
  return { service, ...observability };
}

const fail = (kind: ConstructorParameters<typeof OrderGatewayError>[0]) =>
  vi.fn().mockRejectedValue(new OrderGatewayError(kind, 'boom'));

describe('order service', () => {
  it('answers a page of orders', async () => {
    const listOrders = vi.fn().mockResolvedValue(PAGE);
    const { service } = setup({ listOrders });
    expect(await service.listOrders({ token: TOKEN, currentPage: 2 })).toEqual({
      status: 'ok',
      page: PAGE,
    });
    expect(listOrders).toHaveBeenCalledWith(TOKEN, 2);
  });

  it('answers the invoices, the tracking and the fiscal data flag', async () => {
    const customerInvoices = vi.fn().mockResolvedValue([]);
    const estafetaTracking = vi.fn().mockResolvedValue(null);
    const hasFiscalData = vi.fn().mockResolvedValue(true);
    const { service } = setup({ customerInvoices, estafetaTracking, hasFiscalData });
    expect(await service.invoices({ token: TOKEN, incrementId: '000000123' })).toEqual({
      status: 'ok',
      invoices: [],
    });
    expect(await service.tracking({ token: TOKEN, incrementId: '000000123' })).toEqual({
      status: 'ok',
      tracking: null,
    });
    expect(await service.fiscalData({ token: TOKEN })).toEqual({
      status: 'ok',
      hasFiscalData: true,
    });
    expect(customerInvoices).toHaveBeenCalledWith(TOKEN, '000000123');
    expect(estafetaTracking).toHaveBeenCalledWith(TOKEN, '000000123');
  });

  it('reports a rejected token and other failures without logging the token', async () => {
    const unauthorized = setup({
      listOrders: fail('not_authorized'),
      customerInvoices: fail('not_authorized'),
      estafetaTracking: fail('not_authorized'),
      hasFiscalData: fail('not_authorized'),
    });
    expect(await unauthorized.service.listOrders({ token: TOKEN, currentPage: 1 })).toEqual({
      status: 'not_authorized',
    });
    expect(await unauthorized.service.invoices({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'not_authorized',
    });
    expect(await unauthorized.service.tracking({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'not_authorized',
    });
    expect(await unauthorized.service.fiscalData({ token: TOKEN })).toEqual({
      status: 'not_authorized',
    });

    const failing = setup({
      listOrders: fail('failure'),
      estafetaTracking: vi.fn().mockRejectedValue(new Error('x')),
    });
    expect(await failing.service.listOrders({ token: TOKEN, currentPage: 1 })).toEqual({
      status: 'failed',
    });
    expect(await failing.service.tracking({ token: TOKEN, incrementId: '1' })).toEqual({
      status: 'failed',
    });
    expect(failing.logLines.length).toBeGreaterThan(0);
    expect(JSON.stringify(failing.logLines)).not.toContain(TOKEN);
  });
});

describe('order input', () => {
  it('accepts a token and a page between 1 and 1000', () => {
    expect(listOrdersInputSchema.safeParse({ token: 'a.b.c', currentPage: 1 }).success).toBe(true);
    expect(listOrdersInputSchema.safeParse({ token: 'a.b.c', currentPage: 0 }).success).toBe(false);
    expect(listOrdersInputSchema.safeParse({ token: 'a.b.c', currentPage: 1.5 }).success).toBe(
      false,
    );
  });

  it('accepts an increment id of letters, digits and dashes only', () => {
    expect(
      incrementIdInputSchema.safeParse({ token: 'a.b.c', incrementId: '000000123' }).success,
    ).toBe(true);
    expect(
      incrementIdInputSchema.safeParse({ token: 'a.b.c', incrementId: '1 OR 1' }).success,
    ).toBe(false);
    expect(incrementIdInputSchema.safeParse({ token: 'a.b.c', incrementId: '' }).success).toBe(
      false,
    );
  });
});
