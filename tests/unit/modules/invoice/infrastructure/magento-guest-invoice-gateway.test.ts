import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';
import { InvoiceGatewayError } from '@/modules/invoice/application/ports';
import { createMagentoGuestInvoiceGateway } from '@/modules/invoice/infrastructure/magento-guest-invoice-gateway';
import { createMagentoClient } from '@/shared/graphql/client';
import { setupMswServer } from '../../../../support/msw';
import { createCapturingObservability } from '../../../../support/observability';

const URL = 'https://magento.test/graphql';
const EMAIL = 'ana@example.mx';
const KEY = { orderNumber: '000777', email: EMAIL };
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
  return { gateway: createMagentoGuestInvoiceGateway(client), ...observability };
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

describe('Magento guest invoice gateway', () => {
  it('looks up a guest order without a token and maps it defensively', async () => {
    const captured = respondWith({
      data: {
        guestOrder: {
          number: '000777',
          order_date: '2026-11-01 10:00:00',
          status: 'Complete',
          token: 'order-token',
          billing_address: { firstname: 'Ana' },
          items: [
            {
              product_name: 'Laptop',
              product_sku: 'SKU-1',
              quantity_ordered: '2',
              product_sale_price: { value: '1999.5', currency: 'MXN' },
              product: { uid: 'X', image: { url: 'https://img.test/a.jpg' } },
              sat_suggestions: [
                { codigo_sat: '43211500', description: 'Computadoras', confidence: 0.9, rank: 1 },
                'junk',
              ],
              selected_codigo_sat: null,
              selected_codigo_sat_description: null,
            },
            { product_name: 'sin sku' },
            'junk',
          ],
          total: {
            subtotal: { value: 1999.5, currency: 'MXN' },
            total_shipping: { value: 'free', currency: 'MXN' },
            grand_total: { value: 2099.5, currency: 'MXN' },
            discounts: [
              { label: 'CUPON', amount: { value: 100, currency: 'MXN' } },
              { label: 'x' },
            ],
          },
        },
      },
    });
    const { gateway } = setup();
    expect(await gateway.getGuestOrder(KEY)).toEqual({
      number: '000777',
      orderDate: '2026-11-01 10:00:00',
      status: 'Complete',
      hasAccessToken: true,
      items: [
        {
          id: 'SKU-1',
          sku: 'SKU-1',
          name: 'Laptop',
          quantity: 2,
          rowTotal: 1999.5,
          price: { value: 1999.5, currency: 'MXN' },
          imageUrl: 'https://img.test/a.jpg',
          satSuggestions: [
            { code: '43211500', description: 'Computadoras', confidence: 0.9, rank: 1 },
          ],
          selectedSatCode: '',
          selectedSatDescription: '',
        },
      ],
      totals: {
        subtotal: { value: 1999.5, currency: 'MXN' },
        shipping: null,
        grandTotal: { value: 2099.5, currency: 'MXN' },
        discounts: [{ label: 'CUPON', amount: { value: 100, currency: 'MXN' } }],
      },
    });
    expect(captured[0]?.authorization).toBeNull();
    expect(captured[0]?.body.operationName).toBe('GetGuestOrder');
    expect(captured[0]?.body.variables).toEqual({ number: '000777', email: EMAIL });
  });

  it('answers null for a missing order and for the GraphQL error Magento gives on no match', async () => {
    respondWith({ data: { guestOrder: null } });
    expect(await setup().gateway.getGuestOrder(KEY)).toBeNull();
    respondWith({
      errors: [{ message: "We couldn't locate an order with the information provided." }],
      data: { guestOrder: null },
    });
    expect(await setup().gateway.getGuestOrder(KEY)).toBeNull();
  });

  it('rejects a guest order lookup that fails at the transport', async () => {
    server.use(http.post(URL, () => new HttpResponse('boom', { status: 502 })));
    expect(await kindOf(setup().gateway.getGuestOrder(KEY))).toBe('failure');
  });

  it('maps guestInvoiceAccess defensively', async () => {
    const captured = respondWith({
      data: {
        guestInvoiceAccess: {
          status: ' already_invoiced ',
          invoice_max_days: '60',
          saved_fiscal_data: {
            rfc: 'ABC010101AB1',
            razon_social: 'Ana Pérez',
            persona_tipo: 'fisica',
            regimen_fiscal: '612',
            codigo_postal: 22010,
            uso_cfdi: 'G03',
            forma_pago: '04',
          },
          invoices: [
            {
              status: 'completed',
              uuid: 'U-1',
              rfc: 'ABC010101AB1',
              pdf: 'JVBE',
              cfdiXml: null,
              timbreXml: '<t/>',
              zip: 'UEsD',
              invoiceId: 9,
            },
            'junk',
          ],
          request_status: { requestId: 'R1', status: 'processing', canProceed: '1' },
        },
      },
    });
    expect(await setup().gateway.getGuestInvoiceAccess(KEY)).toEqual({
      status: 'ALREADY_INVOICED',
      invoiceMaxDays: 60,
      savedFiscalData: {
        rfc: 'ABC010101AB1',
        razonSocial: 'Ana Pérez',
        personType: 'fisica',
        regimenFiscal: '612',
        postcode: '22010',
        usoCfdi: 'G03',
        formaPago: '04',
      },
      invoices: [
        {
          status: 'completed',
          uuid: 'U-1',
          rfc: 'ABC010101AB1',
          pdf: 'JVBE',
          cfdiXml: null,
          timbreXml: '<t/>',
          zip: 'UEsD',
          invoiceId: '9',
        },
      ],
      requestStatus: { requestId: 'R1', status: 'processing', canProceed: true },
    });
    expect(captured[0]?.body.variables).toEqual({ orderNumber: '000777', email: EMAIL });
    respondWith({ data: { guestInvoiceAccess: 'junk' } });
    expect(await setup().gateway.getGuestInvoiceAccess(KEY)).toBeNull();
    respondWith({ data: { guestInvoiceAccess: { saved_fiscal_data: { persona_tipo: 'x' } } } });
    expect(await setup().gateway.getGuestInvoiceAccess(KEY)).toEqual({
      status: null,
      invoiceMaxDays: null,
      savedFiscalData: {
        rfc: '',
        razonSocial: '',
        personType: '',
        regimenFiscal: '',
        postcode: '',
        usoCfdi: '',
        formaPago: '',
      },
      invoices: [],
      requestStatus: null,
    });
  });

  it('validates guest fiscal data with the legacy variables', async () => {
    const captured = respondWith({
      data: {
        validateGuestFiscalData: {
          codigo: 200,
          mensaje: 'OK',
          rfc: [{ esValido: true, usosCFDIPermitidos: 'G01,G03' }],
        },
      },
    });
    expect(
      await setup().gateway.validateGuestFiscalData(KEY, {
        rfc: 'ABC010101AB1',
        name: 'Ana Pérez',
        postcode: '22010',
        regimenFiscal: '612',
      }),
    ).toEqual({ code: '200', message: 'OK', valid: true, allowedUsosCfdi: ['G01', 'G03'] });
    expect(captured[0]?.body.variables).toEqual({
      orderNumber: '000777',
      email: EMAIL,
      rfc: 'ABC010101AB1',
      nombreRazonSocial: 'Ana Pérez',
      codigoPostal: '22010',
      regimenFiscal: '612',
    });
    respondWith({ data: { validateGuestFiscalData: { codigo: '999', mensaje: 'No' } } });
    expect(
      await setup().gateway.validateGuestFiscalData(KEY, {
        rfc: 'X',
        name: 'Y',
        postcode: '1',
        regimenFiscal: '1',
      }),
    ).toEqual({ code: '999', message: 'No', valid: false, allowedUsosCfdi: [] });
    respondWith({ data: { validateGuestFiscalData: null } });
    expect(
      await kindOf(
        setup().gateway.validateGuestFiscalData(KEY, {
          rfc: 'X',
          name: 'Y',
          postcode: '1',
          regimenFiscal: '1',
        }),
      ),
    ).toBe('failure');
  });

  it('updates a guest SAT code, preferring the selected pair Magento answers', async () => {
    const captured = respondWith({
      data: {
        updateGuestOrderItemSatCode: {
          success: true,
          message: '',
          sku: 'SKU-1',
          codigo_sat: '43211500',
          sat_description: 'Computadoras',
          selected_codigo_sat: '43211501',
          selected_codigo_sat_description: 'Laptops',
        },
      },
    });
    expect(
      await setup().gateway.updateGuestSatCode(KEY, { sku: 'SKU-1', code: '43211500' }),
    ).toEqual({
      success: true,
      message: '',
      sku: 'SKU-1',
      code: '43211501',
      description: 'Laptops',
    });
    expect(captured[0]?.body.variables).toEqual({
      orderNumber: '000777',
      email: EMAIL,
      incrementId: '000777',
      sku: 'SKU-1',
      codigoSat: '43211500',
    });
    respondWith({ data: { updateGuestOrderItemSatCode: { success: false, message: 'No' } } });
    expect(await setup().gateway.updateGuestSatCode(KEY, { sku: 'SKU-1', code: '1' })).toEqual({
      success: false,
      message: 'No',
      sku: 'SKU-1',
      code: '1',
      description: '',
    });
  });

  it('requests a guest invoice with the legacy variables and maps the answer', async () => {
    const captured = respondWith({
      data: {
        requestGuestInvoice: {
          success: true,
          status: 'Completed',
          requestId: 7,
          invoiceId: 'INV-1',
          message: null,
          pdfBase64: 'JVBE',
          xmlBase64: 'PGNmZGkvPg==',
        },
      },
    });
    expect(
      await setup().gateway.requestGuestInvoice(KEY, {
        rfc: 'ABC010101AB1',
        razonSocial: 'Ana Pérez',
        postcode: '22010',
        regimenFiscal: '612',
        usoCfdi: 'G03',
        formaPago: '99',
      }),
    ).toEqual({
      success: true,
      status: 'completed',
      requestId: '7',
      invoiceId: 'INV-1',
      message: '',
      pdfBase64: 'JVBE',
      xmlBase64: 'PGNmZGkvPg==',
    });
    expect(captured[0]?.body.variables).toEqual({
      orderNumber: '000777',
      email: EMAIL,
      rfc: 'ABC010101AB1',
      razonSocial: 'Ana Pérez',
      codigoPostal: '22010',
      regimenFiscal: '612',
      usoCfdi: 'G03',
      formaPago: '99',
    });
    respondWith({ data: { requestGuestInvoice: 'junk' } });
    expect(
      await kindOf(
        setup().gateway.requestGuestInvoice(KEY, {
          rfc: 'X',
          razonSocial: 'Y',
          postcode: '1',
          regimenFiscal: '1',
          usoCfdi: '1',
          formaPago: '99',
        }),
      ),
    ).toBe('failure');
  });

  it('reads the issuer and searches SAT codes without a token', async () => {
    const captured = respondWith({
      data: {
        searchSatCodes: [{ codigo: '43211500', descripcion: '43211500 - Computadoras' }, {}],
      },
    });
    expect(await setup().gateway.searchSatCodes('compu')).toEqual([
      { code: '43211500', description: '43211500 - Computadoras', campo1: '' },
    ]);
    expect(captured[0]?.authorization).toBeNull();
    const issuerCalls = respondWith({
      data: { getInvoiceIssuerData: { rfc: 'CHU010101AB1', business_name: 'Chupaprecios' } },
    });
    expect((await setup().gateway.getIssuer())?.rfc).toBe('CHU010101AB1');
    expect(issuerCalls[0]?.authorization).toBeNull();
  });
});
