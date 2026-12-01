import { describe, expect, it, vi } from 'vitest';
import {
  billingIdInputSchema,
  catalogsInputSchema,
  deleteBillingInputSchema,
  saveBillingInputSchema,
} from '@/modules/billing/application/billing-input';
import { createBillingService } from '@/modules/billing/application/billing-service';
import {
  BillingGatewayError,
  type BillingDataInput,
  type BillingGateway,
  type BillingRecord,
  type FiscalDataCheck,
} from '@/modules/billing/application/ports';
import { createCapturingObservability } from '../../../../support/observability';

const TOKEN = 'secret.jwt.token';
const DATA: BillingDataInput = {
  rfc: 'ABC010101AB1',
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: '22010',
  usoCfdi: 'G03',
};
const RECORD = { id: 3, rfc: 'ABC010101AB1' } as unknown as BillingRecord;
const VALID_CHECK: FiscalDataCheck = {
  code: '200',
  message: 'OK',
  valid: true,
  status: 'Válido',
  rfc: 'ABC010101AB1',
  allowedUsosCfdi: ['G03'],
};

function setup(gateway: Partial<Record<keyof BillingGateway, unknown>>) {
  const observability = createCapturingObservability();
  const service = createBillingService({
    gateway: gateway as unknown as BillingGateway,
    logger: observability.logger,
    metrics: observability.metrics,
  });
  return { service, ...observability };
}

const fail = (kind: ConstructorParameters<typeof BillingGatewayError>[0]) =>
  vi.fn().mockRejectedValue(new BillingGatewayError(kind, 'boom'));

function saveGateway(overrides: Partial<Record<keyof BillingGateway, unknown>> = {}) {
  return {
    isRfcListed: vi.fn().mockResolvedValue(false),
    validateFiscalData: vi.fn().mockResolvedValue(VALID_CHECK),
    createBillingData: vi.fn().mockResolvedValue(undefined),
    updateBillingData: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('billing service list', () => {
  it('answers the records', async () => {
    const listBillingData = vi.fn().mockResolvedValue([RECORD]);
    const { service } = setup({ listBillingData });
    expect(await service.list({ token: TOKEN })).toEqual({ status: 'ok', records: [RECORD] });
    expect(listBillingData).toHaveBeenCalledWith(TOKEN);
  });

  it('reports a rejected token and other failures without logging the token', async () => {
    expect(
      await setup({ listBillingData: fail('not_authorized') }).service.list({ token: TOKEN }),
    ).toEqual({ status: 'not_authorized' });
    const { service, logLines } = setup({ listBillingData: fail('failure') });
    expect(await service.list({ token: TOKEN })).toEqual({ status: 'failed' });
    expect(JSON.stringify(logLines)).not.toContain(TOKEN);
  });
});

describe('billing service catalogs', () => {
  it('answers both catalogs', async () => {
    const getRegimenes = vi.fn().mockResolvedValue([{ code: '601' }]);
    const getUsosCfdi = vi.fn().mockResolvedValue([{ code: 'G03' }]);
    const { service } = setup({ getRegimenes, getUsosCfdi });
    expect(await service.catalogs({ token: null })).toEqual({
      status: 'ok',
      regimenes: [{ code: '601' }],
      usosCfdi: [{ code: 'G03' }],
    });
    expect(getRegimenes).toHaveBeenCalledWith(null);
  });

  it('fails when either catalog cannot be read', async () => {
    const { service } = setup({
      getRegimenes: vi.fn().mockResolvedValue([]),
      getUsosCfdi: fail('failure'),
    });
    expect(await service.catalogs({ token: TOKEN })).toEqual({ status: 'failed' });
  });
});

describe('billing service save', () => {
  it('checks the blacklist, then the SAT data without the regimen, then creates', async () => {
    const gateway = saveGateway();
    const { service, metricsNamed } = setup(gateway);

    expect(await service.save({ token: TOKEN, id: null, data: DATA })).toEqual({
      status: 'saved',
    });
    expect(gateway.isRfcListed).toHaveBeenCalledWith(TOKEN, 'ABC010101AB1');
    expect(gateway.validateFiscalData).toHaveBeenCalledWith(TOKEN, {
      rfc: 'ABC010101AB1',
      postcode: '22010',
      name: 'Chupaprecios SA de CV',
    });
    expect(gateway.createBillingData).toHaveBeenCalledWith(TOKEN, DATA);
    expect(gateway.updateBillingData).not.toHaveBeenCalled();
    const order = [gateway.isRfcListed, gateway.validateFiscalData, gateway.createBillingData].map(
      (mock) => (mock as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a = 0, b = 0) => a - b));
    expect(metricsNamed('BillingChange').map((metric) => metric.dimensions)).toEqual([
      { Operation: 'create', Outcome: 'saved' },
    ]);
  });

  it('updates the record when an id is given', async () => {
    const gateway = saveGateway();
    const { service } = setup(gateway);
    expect(await service.save({ token: TOKEN, id: 3, data: DATA })).toEqual({ status: 'saved' });
    expect(gateway.updateBillingData).toHaveBeenCalledWith(TOKEN, 3, DATA);
    expect(gateway.createBillingData).not.toHaveBeenCalled();
  });

  it('stops at a blacklisted RFC', async () => {
    const gateway = saveGateway({ isRfcListed: vi.fn().mockResolvedValue(true) });
    const { service } = setup(gateway);
    expect(await service.save({ token: TOKEN, id: null, data: DATA })).toEqual({
      status: 'rfc_blacklisted',
    });
    expect(gateway.validateFiscalData).not.toHaveBeenCalled();
    expect(gateway.createBillingData).not.toHaveBeenCalled();
  });

  it('stops at fiscal data the SAT rejects, with its status as the message', async () => {
    const gateway = saveGateway({
      validateFiscalData: vi
        .fn()
        .mockResolvedValue({ ...VALID_CHECK, valid: false, status: 'RFC no registrado' }),
    });
    const { service, logLines } = setup(gateway);
    expect(await service.save({ token: TOKEN, id: null, data: DATA })).toEqual({
      status: 'invalid_fiscal_data',
      message: 'RFC no registrado',
    });
    expect(gateway.createBillingData).not.toHaveBeenCalled();
    expect(JSON.stringify(logLines)).not.toContain(DATA.rfc);
  });

  it('uses the default message when the SAT gives no status', async () => {
    const gateway = saveGateway({
      validateFiscalData: vi.fn().mockResolvedValue({ ...VALID_CHECK, valid: false, status: '' }),
    });
    expect(await setup(gateway).service.save({ token: TOKEN, id: null, data: DATA })).toEqual({
      status: 'invalid_fiscal_data',
      message: 'Los datos fiscales no son válidos',
    });
  });

  it('maps a rejected token at any step and other failures', async () => {
    expect(
      await setup(saveGateway({ isRfcListed: fail('not_authorized') })).service.save({
        token: TOKEN,
        id: null,
        data: DATA,
      }),
    ).toEqual({ status: 'not_authorized' });
    expect(
      await setup(saveGateway({ updateBillingData: fail('not_authorized') })).service.save({
        token: TOKEN,
        id: 3,
        data: DATA,
      }),
    ).toEqual({ status: 'not_authorized' });
    const { service, logLines } = setup(saveGateway({ createBillingData: fail('failure') }));
    expect(await service.save({ token: TOKEN, id: null, data: DATA })).toEqual({
      status: 'failed',
    });
    expect(JSON.stringify(logLines)).not.toContain(TOKEN);
    expect(JSON.stringify(logLines)).not.toContain(DATA.rfc);
  });
});

describe('billing service validateFiscalData', () => {
  it('answers the SAT check for later reuse', async () => {
    const validateFiscalData = vi.fn().mockResolvedValue(VALID_CHECK);
    const { service } = setup({ validateFiscalData });
    const query = { rfc: DATA.rfc, postcode: '22010', name: 'X' };
    expect(await service.validateFiscalData({ token: TOKEN, query })).toEqual({
      status: 'ok',
      check: VALID_CHECK,
    });
    expect(
      await setup({ validateFiscalData: fail('failure') }).service.validateFiscalData({
        token: TOKEN,
        query,
      }),
    ).toEqual({ status: 'failed' });
  });
});

describe('billing service remove', () => {
  it('deletes by entity id', async () => {
    const deleteBillingData = vi.fn().mockResolvedValue(undefined);
    const { service } = setup({ deleteBillingData });
    expect(await service.remove({ token: TOKEN, id: 3 })).toEqual({ status: 'saved' });
    expect(deleteBillingData).toHaveBeenCalledWith(TOKEN, 3);
  });

  it('maps failures', async () => {
    expect(
      await setup({ deleteBillingData: fail('not_authorized') }).service.remove({
        token: TOKEN,
        id: 3,
      }),
    ).toEqual({ status: 'not_authorized' });
    expect(
      await setup({ deleteBillingData: fail('failure') }).service.remove({ token: TOKEN, id: 3 }),
    ).toEqual({ status: 'failed' });
  });
});

describe('billing input schemas', () => {
  it('accept a valid save and reject malformed fields', () => {
    expect(saveBillingInputSchema.safeParse({ token: 'a.b.c', id: null, data: DATA }).success).toBe(
      true,
    );
    for (const data of [
      { ...DATA, rfc: 'abc010101ab1' },
      { ...DATA, postcode: '2201' },
      { ...DATA, personType: 'otra' },
      { ...DATA, razonSocial: ' ' },
      { ...DATA, regimenFiscal: '' },
      { ...DATA, usoCfdi: 'x'.repeat(40) },
    ]) {
      expect(saveBillingInputSchema.safeParse({ token: 'a.b.c', id: null, data }).success).toBe(
        false,
      );
    }
    expect(billingIdInputSchema.safeParse(0).success).toBe(false);
    expect(deleteBillingInputSchema.safeParse({ token: 'a.b.c', id: 3 }).success).toBe(true);
    expect(catalogsInputSchema.safeParse({ token: null }).success).toBe(true);
  });
});
