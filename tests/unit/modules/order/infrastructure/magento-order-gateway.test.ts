import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';
import { OrderGatewayError } from '@/modules/order/application/ports';
import { createMagentoOrderGateway } from '@/modules/order/infrastructure/magento-order-gateway';
import { createMagentoClient } from '@/shared/graphql/client';
import { setupMswServer } from '../../../../support/msw';
import { createCapturingObservability } from '../../../../support/observability';

const URL = 'https://magento.test/graphql';
const TOKEN = 'secret.jwt.token';
const server = setupMswServer();

interface Captured {
  authorization: string | null;
  body: { operationName: string; query: string; variables: Record<string, unknown> };
}

function setup() {
  const observability = createCapturingObservability();
  const client = createMagentoClient({
    url: URL,
    timeoutMs: 500,
    storeCode: 'default',
    currency: 'MXN',
    logger: observability.logger,
    metrics: observability.metrics,
  });
  return { gateway: createMagentoOrderGateway(client), ...observability };
}

function respondWith(payload: JsonBodyType, captured: Captured[] = []) {
  server.use(
    http.post(URL, async ({ request }) => {
      captured.push({
        authorization: request.headers.get('authorization'),
        body: (await request.json()) as Captured['body'],
      });
      return HttpResponse.json(payload);
    }),
  );
  return captured;
}

const kindOf = async (promise: Promise<unknown>) =>
  ((await promise.catch((caught: unknown) => caught)) as OrderGatewayError).kind;

const money = (value: number) => ({ currency: 'MXN', value });
const ADDRESS = {
  city: 'Tijuana',
  country_code: 'MX',
  firstname: 'Ana',
  lastname: 'Pérez',
  postcode: '22010',
  region: 'Baja California',
  street: ['Av. Revolución 1'],
  telephone: '6643119682',
};
const BILLING = {
  cfdiXml: '<cfdi/>',
  createdAt: '2026-08-02',
  errorMessage: null,
  invoiceId: '9',
  orderIncrementId: '000000123',
  pdf: 'JVBERg==',
  requestId: 'r1',
  rfc: 'XAXX010101000',
  status: 'completed',
  timbre: null,
  timbreXml: null,
  updatedAt: null,
  uuid: 'UUID-1',
  zip: null,
};
const RAW_ORDER = {
  billing_address: ADDRESS,
  billing_data: [BILLING],
  id: 'MTIz',
  invoices: [{ id: 'SW52MQ==' }],
  items: [
    {
      id: 'aXRlbTE=',
      product_name: 'Camisa',
      product_sale_price: money(199.5),
      product_sku: 'B0ABC',
      product_url_key: 'ebay-b0abc-camisa',
      selected_options: [{ label: 'Talla', value: 'M' }],
      quantity_ordered: 2,
    },
  ],
  number: '000000123',
  order_date: '2026-08-01 10:30:00',
  payment_methods: [{ name: 'OXXO', type: 'oxxo', additional_data: [] }],
  shipments: [{ id: 's1', tracking: [{ number: 'EST123' }] }],
  shipping_address: ADDRESS,
  shipping_method: 'Estafeta',
  status: 'Complete',
  state: 'complete',
  purchase_order: 'PO-7',
  total: {
    discounts: [{ amount: money(-10) }],
    grand_total: money(389),
    subtotal: money(399),
    total_shipping: money(0),
    total_tax: money(55.03),
  },
};

const ORDER_ADDRESS = {
  firstName: 'Ana',
  lastName: 'Pérez',
  street: ['Av. Revolución 1'],
  city: 'Tijuana',
  region: 'Baja California',
  postcode: '22010',
  countryCode: 'MX',
  telephone: '6643119682',
};

describe('createMagentoOrderGateway listOrders', () => {
  it('sends GetCustomerOrders with the page, size 10 and newest first, and maps the orders', async () => {
    const captured = respondWith({
      data: {
        customer: {
          orders: {
            items: [RAW_ORDER],
            page_info: { current_page: 2, total_pages: 3 },
            total_count: 21,
          },
        },
      },
    });
    const { gateway, logLines } = setup();

    await expect(gateway.listOrders(TOKEN, 2)).resolves.toEqual({
      currentPage: 2,
      totalPages: 3,
      totalCount: 21,
      orders: [
        {
          id: 'MTIz',
          number: '000000123',
          orderDate: '2026-08-01 10:30:00',
          status: 'Complete',
          items: [
            {
              id: 'aXRlbTE=',
              name: 'Camisa',
              sku: 'B0ABC',
              urlKey: 'ebay-b0abc-camisa',
              salePrice: money(199.5),
              options: [{ label: 'Talla', value: 'M' }],
              quantity: 2,
            },
          ],
          billingAddress: ORDER_ADDRESS,
          shippingAddress: ORDER_ADDRESS,
          billingData: [
            {
              status: 'completed',
              uuid: 'UUID-1',
              rfc: 'XAXX010101000',
              pdf: 'JVBERg==',
              cfdiXml: '<cfdi/>',
              orderIncrementId: '000000123',
              errorMessage: null,
            },
          ],
          invoiceIds: ['SW52MQ=='],
          paymentMethods: ['OXXO'],
          trackingNumber: 'EST123',
          shippingMethod: 'Estafeta',
          purchaseOrder: 'PO-7',
          totals: {
            subtotal: money(399),
            discounts: [money(-10)],
            tax: money(55.03),
            shipping: money(0),
            grandTotal: money(389),
          },
        },
      ],
    });
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.operationName).toBe('GetCustomerOrders');
    expect(captured[0]?.body.variables).toEqual({
      pageSize: 10,
      currentPage: 2,
      sort: { sort_field: 'CREATED_AT', sort_direction: 'DESC' },
    });
    expect(captured[0]?.body.query).toContain('billing_data');
    expect(JSON.stringify(logLines)).not.toContain(TOKEN);
  });

  it('tolerates a missing or malformed billing_data and drops orders without a number', async () => {
    respondWith({
      data: {
        customer: {
          orders: {
            items: [
              { ...RAW_ORDER, billing_data: 'oops', total: null, shipments: null, invoices: null },
              {
                ...RAW_ORDER,
                number: '000000124',
                billing_data: [{ uuid: 7, status: 'pending' }, null],
              },
              { ...RAW_ORDER, billing_data: undefined, number: '000000125' },
              { ...RAW_ORDER, number: null },
              null,
            ],
            page_info: null,
            total_count: 'x',
          },
        },
      },
    });
    const page = await setup().gateway.listOrders(TOKEN, 1);

    expect(page.orders.map((order) => order.number)).toEqual([
      '000000123',
      '000000124',
      '000000125',
    ]);
    expect(page.orders[0]?.billingData).toEqual([]);
    expect(page.orders[0]?.invoiceIds).toEqual([]);
    expect(page.orders[0]?.trackingNumber).toBeNull();
    expect(page.orders[0]?.totals).toEqual({
      subtotal: null,
      discounts: [],
      tax: null,
      shipping: null,
      grandTotal: null,
    });
    expect(page.orders[1]?.billingData).toEqual([
      {
        status: 'pending',
        uuid: null,
        rfc: null,
        pdf: null,
        cfdiXml: null,
        orderIncrementId: null,
        errorMessage: null,
      },
    ]);
    expect(page.orders[2]?.billingData).toEqual([]);
    expect(page).toMatchObject({ currentPage: 1, totalPages: 1, totalCount: 3 });
  });

  it('fails when Magento answers no customer orders', async () => {
    respondWith({ data: { customer: null } });
    expect(await kindOf(setup().gateway.listOrders(TOKEN, 1))).toBe('failure');
  });

  it('maps a rejected token to not_authorized and other errors to failure', async () => {
    respondWith({ errors: [{ message: "The current customer isn't authorized." }], data: null });
    expect(await kindOf(setup().gateway.listOrders(TOKEN, 1))).toBe('not_authorized');
    respondWith({ errors: [{ message: 'Cannot query field "billing_data"' }], data: null });
    expect(await kindOf(setup().gateway.listOrders(TOKEN, 1))).toBe('failure');
  });
});

describe('createMagentoOrderGateway customerInvoices', () => {
  it('reads the CFDI records of an order', async () => {
    // `customerInvoices` does not select `rfc`.
    const invoice = { ...BILLING, rfc: undefined };
    const captured = respondWith({ data: { customerInvoices: [invoice, 'x'] } });
    await expect(setup().gateway.customerInvoices(TOKEN, '000000123')).resolves.toEqual([
      {
        status: 'completed',
        uuid: 'UUID-1',
        rfc: null,
        pdf: 'JVBERg==',
        cfdiXml: '<cfdi/>',
        orderIncrementId: '000000123',
        errorMessage: null,
      },
    ]);
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.operationName).toBe('CustomerInvoices');
    expect(captured[0]?.body.variables).toEqual({ incrementId: '000000123' });
  });

  it('answers no records when the field is missing', async () => {
    respondWith({ data: { customerInvoices: null } });
    await expect(setup().gateway.customerInvoices(TOKEN, '1')).resolves.toEqual([]);
  });
});

describe('createMagentoOrderGateway estafetaTracking', () => {
  it('reads the first Estafeta entry with its progress', async () => {
    const captured = respondWith({
      data: {
        estafetaTrackingHistory: [
          {
            carrier: 'estafeta',
            carrier_title: 'Estafeta',
            service: 'Terrestre',
            status: 'ENTREGADO',
            signedby: 'SOE: JUAN',
            deliverydate: '2026-08-12',
            deliverytime: '13:45:00',
            delivery_location: 'TIJUANA',
            progressdetail: [
              {
                activity: 'Entregado',
                deliverylocation: 'TIJUANA',
                deliverytime: '13:45:00',
                deliverydate: '2026-08-12',
              },
              null,
            ],
            tracking_number: 'EST123',
          },
        ],
      },
    });
    await expect(setup().gateway.estafetaTracking(TOKEN, '000000123')).resolves.toEqual({
      trackingNumber: 'EST123',
      status: 'ENTREGADO',
      signedBy: 'SOE: JUAN',
      deliveryDate: '2026-08-12',
      deliveryTime: '13:45:00',
      deliveryLocation: 'TIJUANA',
      progress: [
        { activity: 'Entregado', location: 'TIJUANA', date: '2026-08-12', time: '13:45:00' },
      ],
    });
    expect(captured[0]?.body.operationName).toBe('estafetaTrackingHistory');
    expect(captured[0]?.body.variables).toEqual({ incrementId: '000000123' });
  });

  it('answers null without an entry', async () => {
    respondWith({ data: { estafetaTrackingHistory: [] } });
    await expect(setup().gateway.estafetaTracking(TOKEN, '1')).resolves.toBeNull();
    respondWith({ data: { estafetaTrackingHistory: { status: 'x' } } });
    await expect(setup().gateway.estafetaTracking(TOKEN, '1')).resolves.toBeNull();
  });
});

describe('createMagentoOrderGateway hasFiscalData', () => {
  it('is true with at least one saved record', async () => {
    const captured = respondWith({ data: { customerBillingData: [{ entity_id: 4 }] } });
    await expect(setup().gateway.hasFiscalData(TOKEN)).resolves.toBe(true);
    expect(captured[0]?.body.operationName).toBe('CustomerInvoiceAddresses');
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('is false with no records or an unexpected answer', async () => {
    respondWith({ data: { customerBillingData: [] } });
    await expect(setup().gateway.hasFiscalData(TOKEN)).resolves.toBe(false);
    respondWith({ data: { customerBillingData: null } });
    await expect(setup().gateway.hasFiscalData(TOKEN)).resolves.toBe(false);
  });
});

describe('createMagentoOrderGateway orderForReorder', () => {
  it('reads one order by number with its status and items', async () => {
    const captured = respondWith({
      data: {
        customer: {
          orders: {
            items: [
              {
                number: '000000123',
                status: 'Complete',
                items: [
                  {
                    id: 'i1',
                    product_name: 'Camisa',
                    product_sale_price: money(199.5),
                    product_sku: 'B0ABC|7',
                    product_url_key: 'ebay-b0abc-camisa',
                    quantity_ordered: 2,
                  },
                ],
              },
            ],
          },
        },
      },
    });
    await expect(setup().gateway.orderForReorder(TOKEN, '000000123')).resolves.toEqual({
      number: '000000123',
      status: 'Complete',
      items: [
        {
          id: 'i1',
          name: 'Camisa',
          sku: 'B0ABC|7',
          urlKey: 'ebay-b0abc-camisa',
          salePrice: money(199.5),
          options: [],
          quantity: 2,
        },
      ],
    });
    expect(captured[0]?.body.operationName).toBe('ReorderOrderItems');
    expect(captured[0]?.body.variables).toEqual({ number: '000000123' });
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('answers null when the customer has no such order', async () => {
    respondWith({ data: { customer: { orders: { items: [] } } } });
    await expect(setup().gateway.orderForReorder(TOKEN, '9')).resolves.toBeNull();
  });

  it('maps a rejected token to not_authorized', async () => {
    respondWith({ errors: [{ message: "The current customer isn't authorized." }], data: null });
    expect(await kindOf(setup().gateway.orderForReorder(TOKEN, '1'))).toBe('not_authorized');
  });
});
