import { describe, expect, it, vi } from 'vitest';
import {
  guestFiscalInputSchema,
  guestOrderKeySchema,
  guestRequestInputSchema,
  guestSatCodeInputSchema,
  guestSatSearchInputSchema,
} from '@/modules/invoice/application/invoice-input';
import { createGuestInvoiceService } from '@/modules/invoice/application/guest-invoice-service';
import { createMagentoGuestInvoiceGateway } from '@/modules/invoice/infrastructure/magento-guest-invoice-gateway';
import { MagentoRequestError } from '@/shared/graphql/client';

const KEY = { orderNumber: '000777', email: 'ana@example.mx' };
const FISCAL = {
  ...KEY,
  rfc: 'ABC010101AB1',
  name: 'Ana',
  postcode: '22010',
  regimenFiscal: '612',
  usoCfdi: 'G03',
};
const REQ = {
  ...KEY,
  rfc: 'ABC010101AB1',
  razonSocial: 'Ana',
  postcode: '22010',
  regimenFiscal: '612',
  usoCfdi: 'G03',
  formaPago: '99',
};

describe('guest invoicing security: schemas', () => {
  const bad: [string, unknown][] = [
    ['no email', { orderNumber: '1' }],
    ['bad email', { ...KEY, email: 'a@b' }],
    ['email with space', { ...KEY, email: 'a b@c.mx' }],
    ['oversized email', { ...KEY, email: 'a'.repeat(250) + '@x.mx' }],
    ['order injection', { ...KEY, orderNumber: '1") { x }' }],
    ['order too long', { ...KEY, orderNumber: '1'.repeat(33) }],
    ['order empty', { ...KEY, orderNumber: '' }],
    ['email array', { ...KEY, email: ['a@b.mx'] }],
  ];
  it.each(bad)('key rejects %s', (_, v) =>
    expect(guestOrderKeySchema.safeParse(v).success).toBe(false),
  );
  it('key accepts trimmed', () =>
    expect(guestOrderKeySchema.parse({ orderNumber: ' 0007 ', email: ' a@b.mx ' })).toEqual({
      orderNumber: '0007',
      email: 'a@b.mx',
    }));
  it('fiscal rejects bad rfc/postcode/regimen/oversized name', () => {
    for (const patch of [
      { rfc: 'abc010101ab1' },
      { rfc: 'XXX' },
      { postcode: '2201' },
      { regimenFiscal: '6 12' },
      { name: 'x'.repeat(256) },
      { name: '   ' },
      { usoCfdi: '' },
    ])
      expect(
        guestFiscalInputSchema.safeParse({ ...FISCAL, ...patch }).success,
        JSON.stringify(patch),
      ).toBe(false);
  });
  it('request rejects bad formaPago / missing key', () => {
    expect(guestRequestInputSchema.safeParse({ ...REQ, formaPago: '05' }).success).toBe(false);
    const noEmail: Partial<typeof REQ> = { ...REQ };
    delete noEmail.email;
    expect(guestRequestInputSchema.safeParse(noEmail).success).toBe(false);
  });
  it('sat code rejects bad code and oversized sku; search rejects short/long', () => {
    expect(
      guestSatCodeInputSchema.safeParse({ ...KEY, sku: 'A', code: '1234567890123456789' }).success,
    ).toBe(false);
    expect(
      guestSatCodeInputSchema.safeParse({ ...KEY, sku: 'x'.repeat(129), code: '43211500' }).success,
    ).toBe(false);
    expect(guestSatCodeInputSchema.safeParse({ sku: 'A', code: '43211500' }).success).toBe(false);
    expect(guestSatSearchInputSchema.safeParse({ query: 'a' }).success).toBe(false);
    expect(guestSatSearchInputSchema.safeParse({ query: 'a'.repeat(101) }).success).toBe(false);
  });
});

type GatewayClient = Parameters<typeof createMagentoGuestInvoiceGateway>[0];
type ServiceDeps = Parameters<typeof createGuestInvoiceService>[0];
interface CapturedRequest {
  readonly operationName: string;
  readonly variables?: Record<string, unknown>;
  readonly token?: string | null;
  readonly headers?: Record<string, string>;
}

function fakeClient(answers: Record<string, unknown>) {
  const calls: CapturedRequest[] = [];
  return {
    calls,
    client: {
      request: vi.fn(async (req: CapturedRequest) => {
        calls.push(req);
        const a = answers[req.operationName];
        if (a instanceof Error) throw a;
        return a;
      }),
    } as unknown as GatewayClient,
  };
}
const ORDER = {
  guestOrder: {
    number: '000777',
    order_date: '2026-11-01',
    status: 'Complete',
    token: 'SECRET-ORDER-TOKEN',
    items: [{ product_sku: 'SKU1', product_name: 'P', quantity_ordered: 1 }],
  },
};
const ACCESS = (status: string) => ({
  guestInvoiceAccess: {
    status,
    saved_fiscal_data: { rfc: 'OTHERRFC', razon_social: 'Leak' },
    invoices: [],
  },
});
function logger() {
  const spies = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() };
  return Object.assign(spies, { deps: spies as unknown as ServiceDeps['logger'] });
}
function metrics() {
  const spies = { emitMetric: vi.fn() };
  return Object.assign(spies, { deps: spies as unknown as ServiceDeps['metrics'] });
}

describe('guest invoicing security: access control through service+gateway', () => {
  it('order token never leaves the server; no Authorization header on any guest call', async () => {
    const { client, calls } = fakeClient({
      GetGuestOrder: ORDER,
      GetGuestInvoiceAccess: ACCESS('ELIGIBLE'),
    });
    const svc = createGuestInvoiceService({
      gateway: createMagentoGuestInvoiceGateway(client),
      logger: logger().deps,
      metrics: metrics().deps,
    });
    const r = await svc.lookup(KEY);
    expect(r.status).toBe('found');
    expect(JSON.stringify(r)).not.toContain('SECRET-ORDER-TOKEN');
    for (const c of calls)
      expect(c.headers?.Authorization ?? c.headers?.authorization).toBeUndefined();
    expect(calls.map((c) => c.variables)).toEqual([
      { number: '000777', email: 'ana@example.mx' },
      { orderNumber: '000777', email: 'ana@example.mx' },
    ]);
  });
  it('DATA_MISMATCH hides order and saved fiscal data', async () => {
    const { client } = fakeClient({
      GetGuestOrder: ORDER,
      GetGuestInvoiceAccess: ACCESS('DATA_MISMATCH'),
    });
    const svc = createGuestInvoiceService({
      gateway: createMagentoGuestInvoiceGateway(client),
      logger: logger().deps,
      metrics: metrics().deps,
    });
    const r = await svc.lookup(KEY);
    expect(r).toEqual({ status: 'not_found' });
  });
  it('order graphql-missing + access answering data -> not_found (no saved data leak)', async () => {
    const err = new MagentoRequestError({
      kind: 'graphql',
      operation: 'GetGuestOrder',
      message: 'x',
      graphqlMessages: ['not found'],
    });
    const { client } = fakeClient({
      GetGuestOrder: err,
      GetGuestInvoiceAccess: ACCESS('ELIGIBLE'),
    });
    const svc = createGuestInvoiceService({
      gateway: createMagentoGuestInvoiceGateway(client),
      logger: logger().deps,
      metrics: metrics().deps,
    });
    expect(await svc.lookup(KEY)).toEqual({ status: 'not_found' });
  });
  it('mutations re-send the key as given; logs carry no PII', async () => {
    const http = new MagentoRequestError({
      kind: 'http',
      operation: 'x',
      message: 'x',
      status: 500,
    });
    const { client, calls } = fakeClient({
      RequestGuestInvoice: http,
      ValidateGuestFiscalData: http,
      UpdateGuestOrderItemSatCode: http,
    });
    const log = logger();
    const m = metrics();
    const svc = createGuestInvoiceService({
      gateway: createMagentoGuestInvoiceGateway(client),
      logger: log.deps,
      metrics: m.deps,
    });
    expect(await svc.requestInvoice(REQ)).toEqual({ status: 'failed' });
    expect(await svc.validateFiscalData(FISCAL)).toEqual({ status: 'failed' });
    expect(await svc.updateSatCode({ ...KEY, sku: 'SKU1', code: '43211500' })).toEqual({
      status: 'failed',
    });
    for (const c of calls) {
      expect(c.variables?.orderNumber).toBe('000777');
      expect(c.variables?.email).toBe('ana@example.mx');
    }
    const logged = JSON.stringify([
      log.warn.mock.calls,
      log.error.mock.calls,
      log.info.mock.calls,
      m.emitMetric.mock.calls,
    ]);
    for (const pii of ['000777', 'ana@example.mx', 'ABC010101AB1', 'Ana', '22010'])
      expect(logged, pii).not.toContain(pii);
  });
});
