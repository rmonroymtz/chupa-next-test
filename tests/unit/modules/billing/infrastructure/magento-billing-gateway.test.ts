import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';
import { BillingGatewayError, type BillingDataInput } from '@/modules/billing/application/ports';
import { createMagentoBillingGateway } from '@/modules/billing/infrastructure/magento-billing-gateway';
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
  return { gateway: createMagentoBillingGateway(client), ...observability };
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
  ((await promise.catch((caught: unknown) => caught)) as BillingGatewayError).kind;

const DATA: BillingDataInput = {
  rfc: 'ABC010101AB1',
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: '22010',
  usoCfdi: 'G03',
};
const PAYLOAD = {
  rfc: 'ABC010101AB1',
  razon_social: 'Chupaprecios SA de CV',
  persona_tipo: 'moral',
  regimen_fiscal: '601',
  codigo_postal: '22010',
  uso_cfdi: 'G03',
};

describe('createMagentoBillingGateway list', () => {
  it('reads customerBillingData with the token and maps it defensively', async () => {
    const captured = respondWith({
      data: {
        customerBillingData: [
          {
            entity_id: 3,
            rfc: 'ABC010101AB1',
            razon_social: 'Chupaprecios SA de CV',
            persona_tipo: 'Moral',
            regimen_fiscal: 601,
            codigo_postal: '22010',
            uso_cfdi: 'G03',
            email: 'ana@example.mx',
            is_default: '1',
            created_at: '2026-01-01 00:00:00',
            updated_at: null,
          },
          { entity_id: '4', rfc: 'GODE561231GR8', persona_tipo: 'fisica', is_default: false },
          { entity_id: 'x', rfc: 'NOID' },
          null,
          'junk',
        ],
      },
    });
    const { gateway, logLines } = setup();

    await expect(gateway.listBillingData(TOKEN)).resolves.toEqual([
      {
        id: 3,
        rfc: 'ABC010101AB1',
        razonSocial: 'Chupaprecios SA de CV',
        personType: 'moral',
        regimenFiscal: '601',
        postcode: '22010',
        usoCfdi: 'G03',
        email: 'ana@example.mx',
        isDefault: true,
        createdAt: '2026-01-01 00:00:00',
        updatedAt: '',
      },
      {
        id: 4,
        rfc: 'GODE561231GR8',
        razonSocial: '',
        personType: 'fisica',
        regimenFiscal: '',
        postcode: '',
        usoCfdi: '',
        email: '',
        isDefault: false,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.operationName).toBe('CustomerInvoiceAddresses');
    expect(JSON.stringify(logLines)).not.toContain(TOKEN);
  });

  it('answers no records for a null list and fails on a missing field', async () => {
    respondWith({ data: { customerBillingData: null } });
    await expect(setup().gateway.listBillingData(TOKEN)).resolves.toEqual([]);
    respondWith({ data: null });
    expect(await kindOf(setup().gateway.listBillingData(TOKEN))).toBe('failure');
  });

  it('maps a rejected token to not_authorized and other errors to failure', async () => {
    respondWith({ errors: [{ message: "The current customer isn't authorized." }], data: null });
    expect(await kindOf(setup().gateway.listBillingData(TOKEN))).toBe('not_authorized');
    respondWith({ errors: [{ message: 'Internal server error' }], data: null });
    expect(await kindOf(setup().gateway.listBillingData(TOKEN))).toBe('failure');
  });
});

describe('createMagentoBillingGateway catalogs', () => {
  it('reads the regimenes, dropping malformed entries', async () => {
    const captured = respondWith({
      data: {
        regimenesFiscales: [
          { key: '601', value: 'General de Ley', fisica: false, moral: true, usos: ['G01', 'G03'] },
          { key: 605, value: 'Sueldos', fisica: '1', moral: '0', usos: 'D01, S01' },
          { key: '', value: 'No key' },
          { value: 'Missing key' },
          null,
        ],
      },
    });
    await expect(setup().gateway.getRegimenes(null)).resolves.toEqual([
      { code: '601', label: 'General de Ley', fisica: false, moral: true, usos: ['G01', 'G03'] },
      { code: '605', label: 'Sueldos', fisica: true, moral: false, usos: ['D01', 'S01'] },
    ]);
    expect(captured[0]?.authorization).toBeNull();
    expect(captured[0]?.body.operationName).toBe('getFiscalRegiment');
  });

  it('reads the usos de CFDI with the token when there is one', async () => {
    const captured = respondWith({
      data: {
        getCfdis: [
          { key: 'G03', value: 'Gastos en general', fisica: true, moral: true },
          { key: 'D01', value: 'Honorarios', fisica: 1, moral: 0 },
          { key: 'X', value: '' },
        ],
      },
    });
    await expect(setup().gateway.getUsosCfdi(TOKEN)).resolves.toEqual([
      { code: 'G03', label: 'Gastos en general', fisica: true, moral: true },
      { code: 'D01', label: 'Honorarios', fisica: true, moral: false },
    ]);
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.operationName).toBe('getCfdis');
  });

  it('answers empty catalogs when Magento lists none', async () => {
    respondWith({ data: { regimenesFiscales: null } });
    await expect(setup().gateway.getRegimenes(null)).resolves.toEqual([]);
  });
});

describe('createMagentoBillingGateway validation', () => {
  it('treats any validateRfc result as a blacklisted RFC', async () => {
    const captured = respondWith({
      data: { validateRfc: [{ nombre: 'X', nombreTimbrado: 'X', rfc: 'ABC010101AB1' }] },
    });
    await expect(setup().gateway.isRfcListed(TOKEN, 'ABC010101AB1')).resolves.toBe(true);
    expect(captured[0]?.body.operationName).toBe('validateRfcQuery');
    expect(captured[0]?.body.variables).toEqual({ customerRfc: 'ABC010101AB1' });

    respondWith({ data: { validateRfc: { rfc: 'ABC010101AB1' } } });
    await expect(setup().gateway.isRfcListed(TOKEN, 'ABC010101AB1')).resolves.toBe(true);
  });

  it('treats an empty or null validateRfc as a clean RFC', async () => {
    respondWith({ data: { validateRfc: [] } });
    await expect(setup().gateway.isRfcListed(TOKEN, 'ABC010101AB1')).resolves.toBe(false);
    respondWith({ data: { validateRfc: null } });
    await expect(setup().gateway.isRfcListed(TOKEN, 'ABC010101AB1')).resolves.toBe(false);
  });

  it('sends validarDatosFiscales with the regimen only when given and reads the rfc details as list or object', async () => {
    const captured = respondWith({
      data: {
        validarDatosFiscales: {
          codigo: '200',
          mensaje: 'OK',
          rfc: [
            { esValido: true, estatus: 'Activo', rfc: 'ABC010101AB1', usosCFDIPermitidos: ['G03'] },
          ],
        },
      },
    });
    const query = { rfc: 'ABC010101AB1', postcode: '22010', name: 'Chupaprecios SA de CV' };
    await expect(setup().gateway.validateFiscalData(TOKEN, query)).resolves.toEqual({
      code: '200',
      message: 'OK',
      valid: true,
      status: 'Activo',
      rfc: 'ABC010101AB1',
      allowedUsosCfdi: ['G03'],
    });
    expect(captured[0]?.body.operationName).toBe('validateBillingDetails');
    expect(captured[0]?.body.variables).toEqual({
      billingDetails: {
        codigoPostal: '22010',
        nombreRazonSocial: 'Chupaprecios SA de CV',
        rfc: 'ABC010101AB1',
      },
    });

    // The invoice request sends the chosen regimen too (legacy createBillingDetailsInput).
    const withRegimen = respondWith({
      data: { validarDatosFiscales: { codigo: '200', mensaje: 'OK', rfc: [] } },
    });
    await setup().gateway.validateFiscalData(TOKEN, { ...query, regimenFiscal: '601' });
    expect(withRegimen[0]?.body.variables).toEqual({
      billingDetails: {
        codigoPostal: '22010',
        nombreRazonSocial: 'Chupaprecios SA de CV',
        rfc: 'ABC010101AB1',
        regimenFiscal: '601',
      },
    });

    respondWith({
      data: {
        validarDatosFiscales: {
          codigo: 999,
          mensaje: 'No válido',
          rfc: { esValido: 'false', estatus: 'Cancelado', usosCFDIPermitidos: 'G01,G03' },
        },
      },
    });
    await expect(setup().gateway.validateFiscalData(TOKEN, query)).resolves.toEqual({
      code: '999',
      message: 'No válido',
      valid: false,
      status: 'Cancelado',
      rfc: '',
      allowedUsosCfdi: ['G01', 'G03'],
    });
  });

  it('reads missing rfc details as not valid and a missing answer as a failure', async () => {
    respondWith({ data: { validarDatosFiscales: { codigo: '999', mensaje: 'Error', rfc: null } } });
    const query = { rfc: 'ABC010101AB1', postcode: '22010', name: 'X' };
    await expect(setup().gateway.validateFiscalData(TOKEN, query)).resolves.toMatchObject({
      valid: false,
      status: '',
      message: 'Error',
    });
    respondWith({ data: { validarDatosFiscales: null } });
    expect(await kindOf(setup().gateway.validateFiscalData(TOKEN, query))).toBe('failure');
  });
});

describe('createMagentoBillingGateway changes', () => {
  it('creates with the legacy BillingDataInput', async () => {
    const captured = respondWith({
      data: { createBillingData: { entity_id: 9, created_at: 'x' } },
    });
    await expect(setup().gateway.createBillingData(TOKEN, DATA)).resolves.toBeUndefined();
    expect(captured[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(captured[0]?.body.operationName).toBe('createBillingData');
    expect(captured[0]?.body.variables).toEqual({ billingAddress: PAYLOAD });
  });

  it('updates and deletes by entity id', async () => {
    const updated = respondWith({ data: { updateBillingData: { updated_at: 'x' } } });
    await setup().gateway.updateBillingData(TOKEN, 3, DATA);
    expect(updated[0]?.body.operationName).toBe('updateBillingData');
    expect(updated[0]?.body.variables).toEqual({ billingAddress: PAYLOAD, entityId: 3 });

    const deleted = respondWith({ data: { deleteBillingData: true } });
    await setup().gateway.deleteBillingData(TOKEN, 3);
    expect(deleted[0]?.body.operationName).toBe('deleteBillingData');
    expect(deleted[0]?.body.variables).toEqual({ entityId: 3 });
  });

  it('fails when Magento answers no record or refuses a delete', async () => {
    respondWith({ data: { createBillingData: null } });
    expect(await kindOf(setup().gateway.createBillingData(TOKEN, DATA))).toBe('failure');
    respondWith({ data: { updateBillingData: null } });
    expect(await kindOf(setup().gateway.updateBillingData(TOKEN, 3, DATA))).toBe('failure');
    respondWith({ data: { deleteBillingData: false } });
    expect(await kindOf(setup().gateway.deleteBillingData(TOKEN, 3))).toBe('failure');
    respondWith({ data: null });
    expect(await kindOf(setup().gateway.deleteBillingData(TOKEN, 3))).toBe('failure');
  });
});
