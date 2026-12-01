import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';
import { InvoiceGatewayError } from '@/modules/invoice/application/ports';
import { createMagentoInvoiceGateway } from '@/modules/invoice/infrastructure/magento-invoice-gateway';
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
  return { gateway: createMagentoInvoiceGateway(client), ...observability };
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
  ((await promise.catch((caught: unknown) => caught)) as InvoiceGatewayError).kind;

describe('Magento invoice gateway', () => {
  it('reads the billing_data of an order by number with the token', async () => {
    const captured = respondWith({
      data: {
        customer: {
          orders: {
            items: [
              {
                billing_data: [
                  {
                    status: 'completed',
                    uuid: 'U-1',
                    rfc: 'ABC010101AB1',
                    pdf: 'JVBERi0=',
                    cfdiXml: '<cfdi/>',
                    timbreXml: '<timbre/>',
                    orderIncrementId: '000012',
                    errorMessage: null,
                    invoiceId: 5,
                  },
                  'junk',
                ],
              },
            ],
          },
        },
      },
    });
    const { gateway } = setup();
    expect(await gateway.getOrderBilling(TOKEN, '000012')).toEqual([
      {
        status: 'completed',
        uuid: 'U-1',
        rfc: 'ABC010101AB1',
        pdf: 'JVBERi0=',
        cfdiXml: '<cfdi/>',
        timbreXml: '<timbre/>',
        orderIncrementId: '000012',
        errorMessage: null,
      },
    ]);
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.variables).toEqual({ incrementId: '000012' });
  });

  it('answers no billing records for a malformed or missing order', async () => {
    respondWith({ data: { customer: { orders: { items: [] } } } });
    expect(await setup().gateway.getOrderBilling(TOKEN, '1')).toEqual([]);
    respondWith({ data: { customer: null } });
    expect(await setup().gateway.getOrderBilling(TOKEN, '1')).toEqual([]);
  });

  it('maps getOrderInvoiceDetails defensively', async () => {
    const captured = respondWith({
      data: {
        getOrderInvoiceDetails: {
          order_increment_id: '000012',
          order_date: '2026-11-01 10:00:00',
          can_request_invoice: false,
          items: [
            {
              order_item_id: 7,
              sku: 'SKU-1',
              name: 'Laptop',
              qty: '2',
              row_total: '199.5',
              sat_suggestions: [
                { codigo_sat: '43211500', description: 'Computadoras', confidence: 0.9, rank: 1 },
                { description: 'sin código' },
              ],
              selected_codigo_sat: '43211500',
              selected_codigo_sat_description: 'Computadoras',
            },
            { name: 'sin sku' },
          ],
        },
      },
    });
    const details = await setup().gateway.getOrderInvoiceDetails(TOKEN, '000012');
    expect(details).toEqual({
      incrementId: '000012',
      orderDate: '2026-11-01 10:00:00',
      canRequestInvoice: false,
      items: [
        {
          id: '7',
          sku: 'SKU-1',
          name: 'Laptop',
          quantity: 2,
          rowTotal: 199.5,
          satSuggestions: [
            { code: '43211500', description: 'Computadoras', confidence: 0.9, rank: 1 },
          ],
          selectedSatCode: '43211500',
          selectedSatDescription: 'Computadoras',
        },
      ],
    });
    expect(captured[0]?.body.variables).toEqual({ incrementId: '000012' });
  });

  it('answers null for a missing order and an unknown can_request_invoice as null', async () => {
    respondWith({ data: { getOrderInvoiceDetails: null } });
    expect(await setup().gateway.getOrderInvoiceDetails(TOKEN, '1')).toBeNull();
    respondWith({ data: { getOrderInvoiceDetails: { items: 'nope' } } });
    expect(await setup().gateway.getOrderInvoiceDetails(TOKEN, '1')).toEqual({
      incrementId: '',
      orderDate: '',
      canRequestInvoice: null,
      items: [],
    });
  });

  it('flattens the issuer like the legacy mapIssuerToEmisor', async () => {
    respondWith({
      data: {
        getInvoiceIssuerData: {
          rfc: 'CHU010101AA1',
          business_name: 'Chupaprecios SA',
          fiscal_regime: '601',
          address: {
            street: 'Av. Uno',
            exterior_number: '10',
            interior_number: '2',
            neighborhood: 'Centro',
            postal_code: '22000',
            city: 'Tijuana',
            state: 'BC',
          },
          logo_base64: null,
        },
      },
    });
    expect(await setup().gateway.getIssuer(TOKEN)).toEqual({
      name: 'Chupaprecios SA',
      rfc: 'CHU010101AA1',
      address: 'Av. Uno 10 INT 2 Centro',
      city: 'Tijuana, BC',
      lugarExpedicion: '22000 Tijuana',
      regimenFiscal: '601',
      logoBase64: '',
    });
    respondWith({ data: { getInvoiceIssuerData: null } });
    expect(await setup().gateway.getIssuer(TOKEN)).toBeNull();
  });

  it('searches SAT codes, dropping entries without a code', async () => {
    const captured = respondWith({
      data: {
        searchSatCodes: [
          { codigo: '43211500', descripcion: '43211500 - Computadoras', campo1: 'x' },
          { descripcion: 'sin código' },
        ],
      },
    });
    expect(await setup().gateway.searchSatCodes(TOKEN, 'compu')).toEqual([
      { code: '43211500', description: '43211500 - Computadoras', campo1: 'x' },
    ]);
    expect(captured[0]?.body.variables).toEqual({ query: 'compu' });
  });

  it('sends the SAT code update input', async () => {
    const captured = respondWith({
      data: { updateOrderItemSatCode: { success: true, message: 'ok', sku: 'A' } },
    });
    expect(
      await setup().gateway.updateSatCode(TOKEN, { incrementId: '1', sku: 'A', code: '43' }),
    ).toEqual({ success: true, message: 'ok' });
    expect(captured[0]?.body.variables).toEqual({
      input: { increment_id: '1', sku: 'A', codigo_sat: '43' },
    });
    respondWith({ data: { updateOrderItemSatCode: null } });
    expect(
      await kindOf(setup().gateway.updateSatCode(TOKEN, { incrementId: '1', sku: 'A', code: '4' })),
    ).toBe('failure');
  });

  it('stamps with the legacy StampInvoiceInput', async () => {
    const captured = respondWith({
      data: { stampInvoice: { success: true, status: 'completed', message: null } },
    });
    expect(
      await setup().gateway.stampInvoice(TOKEN, {
        billingDataId: 3,
        fiscalRegime: '601',
        cfdiUsage: 'G03',
        formaPago: '99',
        incrementId: '000012',
      }),
    ).toEqual({ success: true, status: 'completed', message: '' });
    expect(captured[0]?.body.variables).toEqual({
      input: {
        billingDataId: 3,
        fiscalRegime: '601',
        cfdiUsage: 'G03',
        formaPago: '99',
        incrementID: '000012',
      },
    });
    respondWith({ data: { stampInvoice: 'nope' } });
    expect(
      await kindOf(
        setup().gateway.stampInvoice(TOKEN, {
          billingDataId: 3,
          fiscalRegime: '601',
          cfdiUsage: 'G03',
          formaPago: '99',
          incrementId: '1',
        }),
      ),
    ).toBe('failure');
  });

  it('classifies an unauthorized customer and keeps the token out of the logs', async () => {
    respondWith({ errors: [{ message: "The current customer isn't authorized." }] });
    const { gateway, logLines } = setup();
    expect(await kindOf(gateway.getOrderInvoiceDetails(TOKEN, '1'))).toBe('not_authorized');
    respondWith({ errors: [{ message: 'Internal error' }] });
    expect(await kindOf(setup().gateway.getIssuer(TOKEN))).toBe('failure');
    expect(JSON.stringify(logLines)).not.toContain(TOKEN);
  });
});
