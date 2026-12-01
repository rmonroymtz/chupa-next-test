import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderGatewayError } from '@/modules/order/application/ports';
import {
  createReorderService,
  type ReorderServiceDeps,
} from '@/modules/order/application/reorder-service';
import type { OrderItem } from '@/modules/order/domain/order';
import type { ScrapedProduct } from '@/modules/product/domain/product';
import type { StoreConfig } from '@/modules/store-config/domain/store-config';
import { createCapturingObservability } from '../../../../support/observability';

const TOKEN = 'secret.jwt.token';
const STORES = ['amazon', 'ebay', 'target', 'acme'];

const item = (id: string, urlKey: string, sku = `SKU-${id}`, quantity = 2): OrderItem => ({
  id,
  name: `Producto ${id}`,
  sku,
  urlKey,
  salePrice: { value: 100, currency: 'MXN' },
  options: [],
  quantity,
});

const ORDER = {
  number: '000000123',
  status: 'Complete',
  items: [item('e1', 'ebay-sku-e1-camisa', 'SKU-e1'), item('n1', 'lampara-de-casa', 'NATIVE')],
};

const STORE_CONFIG = {
  engineRouting: {
    engineSettings: { ebay: 'ebay-engine-7' },
    searchEngineSettings: {},
    serviceFallback: { ebay: 'ebay' },
  },
} as unknown as StoreConfig;

const scraped = (overrides: Partial<ScrapedProduct> = {}): ScrapedProduct =>
  ({
    sku: 'SKU-e1',
    price: { current: 250.5, currency: 'MXN', before: null },
    stock: 5,
    ...overrides,
  }) as ScrapedProduct;

function setup(overrides: Partial<ReorderServiceDeps> = {}) {
  const observability = createCapturingObservability();
  const orderForReorder = vi.fn().mockResolvedValue(ORDER);
  const getProduct = vi.fn().mockResolvedValue({ status: 'found', product: scraped() });
  const trigger = vi.fn().mockResolvedValue(undefined);
  const addToCart = vi
    .fn()
    .mockResolvedValue({ status: 'added', newCartId: null, totalQuantity: 3, userErrors: [] });
  const deps: ReorderServiceDeps = {
    orders: { orderForReorder },
    storeConfig: { get: vi.fn().mockResolvedValue(STORE_CONFIG) },
    chapi: { getProduct },
    copyTrigger: { trigger },
    cart: { addToCart },
    chapiStores: STORES,
    confirmTimeoutMs: 10_000,
    syncWaitMs: 5_000,
    logger: observability.logger,
    metrics: observability.metrics,
    ...overrides,
  };
  return {
    service: createReorderService(deps),
    orderForReorder,
    getProduct,
    trigger,
    addToCart,
    ...observability,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('reorder service: confirm', () => {
  it('a non-external product is unavailable and CHAPI is not asked', async () => {
    const { service, getProduct } = setup();
    const result = await service.confirm({
      token: TOKEN,
      orderNumber: '000000123',
      itemIds: ['n1'],
    });
    expect(result).toEqual({
      status: 'ok',
      items: [{ id: 'n1', status: 'unavailable', price: null, stock: null }],
    });
    expect(getProduct).not.toHaveBeenCalled();
  });

  it('an external product is confirmed with the CHAPI price and stock, and Magento is refreshed', async () => {
    const { service, getProduct, trigger, orderForReorder } = setup();
    const result = await service.confirm({ token: TOKEN, orderNumber: '000000123' });
    expect(result).toEqual({
      status: 'ok',
      items: [
        { id: 'e1', status: 'confirmed', price: 250.5, stock: 5 },
        { id: 'n1', status: 'unavailable', price: null, stock: null },
      ],
    });
    expect(orderForReorder).toHaveBeenCalledWith(TOKEN, '000000123');
    expect(getProduct).toHaveBeenCalledWith({
      sku: 'SKU-e1',
      store: 'ebay',
      engineId: 'ebay-engine-7',
    });
    expect(trigger).toHaveBeenCalledWith({ sku: 'SKU-e1', vendor: 'ebay' });
  });

  it('a CHAPI failure, a missing product or a missing price is chapi_unavailable', async () => {
    for (const answer of [
      { status: 'error', reason: 'http' },
      { status: 'not_found' },
      { status: 'found', product: scraped({ price: null }) },
      {
        status: 'found',
        product: scraped({ price: { current: 0, currency: 'MXN', before: null } }),
      },
    ]) {
      const { service, trigger } = setup({
        chapi: { getProduct: vi.fn().mockResolvedValue(answer) },
      });
      expect(
        await service.confirm({ token: TOKEN, orderNumber: '000000123', itemIds: ['e1'] }),
      ).toEqual({
        status: 'ok',
        items: [{ id: 'e1', status: 'chapi_unavailable', price: null, stock: null }],
      });
      expect(trigger).not.toHaveBeenCalled();
    }
  });

  it('a store without engine is chapi_unavailable without asking CHAPI', async () => {
    const { service, getProduct } = setup({
      storeConfig: {
        get: vi.fn().mockResolvedValue({
          engineRouting: { engineSettings: {}, searchEngineSettings: {}, serviceFallback: {} },
        }),
      },
    });
    const result = await service.confirm({
      token: TOKEN,
      orderNumber: '000000123',
      itemIds: ['e1'],
    });
    expect(result).toEqual({
      status: 'ok',
      items: [{ id: 'e1', status: 'chapi_unavailable', price: null, stock: null }],
    });
    expect(getProduct).not.toHaveBeenCalled();
  });

  it('CHAPI slower than the confirm timeout leaves the product unconfirmed', async () => {
    vi.useFakeTimers();
    const { service } = setup({
      chapi: { getProduct: vi.fn(() => new Promise<never>(() => {})) },
    });
    const pending = service.confirm({ token: TOKEN, orderNumber: '000000123', itemIds: ['e1'] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({
      status: 'ok',
      items: [{ id: 'e1', status: 'unconfirmed', price: null, stock: null }],
    });
  });

  it('a store config failure leaves the product unconfirmed', async () => {
    const { service } = setup({ storeConfig: { get: vi.fn().mockRejectedValue(new Error('x')) } });
    const result = await service.confirm({
      token: TOKEN,
      orderNumber: '000000123',
      itemIds: ['e1'],
    });
    expect(result).toEqual({
      status: 'ok',
      items: [{ id: 'e1', status: 'unconfirmed', price: null, stock: null }],
    });
  });

  it('answers not_authorized when Magento rejects the token, failed otherwise', async () => {
    const rejected = setup({
      orders: {
        orderForReorder: vi.fn().mockRejectedValue(new OrderGatewayError('not_authorized', 'no')),
      },
    });
    expect(await rejected.service.confirm({ token: TOKEN, orderNumber: '1' })).toEqual({
      status: 'not_authorized',
    });
    const failing = setup({
      orders: {
        orderForReorder: vi.fn().mockRejectedValue(new OrderGatewayError('failure', 'no')),
      },
    });
    expect(await failing.service.confirm({ token: TOKEN, orderNumber: '1' })).toEqual({
      status: 'failed',
    });
    expect(JSON.stringify(failing.logLines)).not.toContain(TOKEN);
  });

  it('a missing order or one that is not Complete or Processing fails', async () => {
    const missing = setup({ orders: { orderForReorder: vi.fn().mockResolvedValue(null) } });
    expect(await missing.service.confirm({ token: TOKEN, orderNumber: '1' })).toEqual({
      status: 'failed',
    });
    const pending = setup({
      orders: { orderForReorder: vi.fn().mockResolvedValue({ ...ORDER, status: 'Pending' }) },
    });
    expect(await pending.service.confirm({ token: TOKEN, orderNumber: '1' })).toEqual({
      status: 'failed',
    });
  });
});

describe('reorder service: add', () => {
  it('refreshes Magento, adds each product with its vendor and reports it added', async () => {
    const { service, trigger, addToCart } = setup();
    addToCart.mockResolvedValueOnce({
      status: 'added',
      newCartId: 'NEWCART',
      totalQuantity: 4,
      userErrors: [],
    });
    const result = await service.add({
      token: TOKEN,
      orderNumber: '000000123',
      cartId: null,
      items: [{ id: 'e1', quantity: 4 }],
    });
    expect(trigger).toHaveBeenCalledWith({ sku: 'SKU-e1', vendor: 'ebay' });
    expect(addToCart).toHaveBeenCalledWith({
      cartId: null,
      signinToken: TOKEN,
      item: { sku: 'SKU-e1', quantity: 4, vendor: 'ebay' },
    });
    expect(result).toEqual({
      status: 'ok',
      newCartId: 'NEWCART',
      totalQuantity: 4,
      generalError: false,
      results: [{ id: 'e1', status: 'added', message: null }],
    });
  });

  it('reuses the cart created by the first add for the next ones', async () => {
    const order = {
      ...ORDER,
      items: [item('e1', 'ebay-a-x', 'A'), item('e2', 'amazon-b-y', 'B')],
    };
    const { service, addToCart } = setup({
      orders: { orderForReorder: vi.fn().mockResolvedValue(order) },
    });
    addToCart
      .mockResolvedValueOnce({
        status: 'added',
        newCartId: 'NEW',
        totalQuantity: 1,
        userErrors: [],
      })
      .mockResolvedValueOnce({
        status: 'added',
        newCartId: null,
        totalQuantity: 2,
        userErrors: [],
      });
    const result = await service.add({
      token: TOKEN,
      orderNumber: '000000123',
      cartId: null,
      items: [
        { id: 'e1', quantity: 1 },
        { id: 'e2', quantity: 1 },
      ],
    });
    expect(addToCart.mock.calls[1]?.[0]).toMatchObject({ cartId: 'NEW' });
    expect(result).toMatchObject({ newCartId: 'NEW', totalQuantity: 2 });
  });

  it('maps the cart user_errors: unavailable codes, other messages as given', async () => {
    const order = {
      ...ORDER,
      items: [item('e1', 'ebay-a-x', 'A'), item('e2', 'amazon-b-y', 'B')],
    };
    const { service, addToCart } = setup({
      orders: { orderForReorder: vi.fn().mockResolvedValue(order) },
    });
    addToCart
      .mockResolvedValueOnce({
        status: 'added',
        newCartId: null,
        totalQuantity: 0,
        userErrors: [{ code: 'NOT_SALABLE', message: 'Product is not salable' }],
      })
      .mockResolvedValueOnce({
        status: 'added',
        newCartId: null,
        totalQuantity: 0,
        userErrors: [{ code: 'INSUFFICIENT_STOCK', message: 'Solo quedan 2.' }],
      });
    const result = await service.add({
      token: TOKEN,
      orderNumber: '000000123',
      cartId: 'CART',
      items: [
        { id: 'e1', quantity: 1 },
        { id: 'e2', quantity: 3 },
      ],
    });
    expect(result).toMatchObject({
      generalError: false,
      results: [
        { id: 'e1', status: 'unavailable', message: 'Product is not salable' },
        { id: 'e2', status: 'cart_limit', message: 'Solo quedan 2.' },
      ],
    });
  });

  it('every add failing is a general error', async () => {
    const { service, addToCart } = setup();
    addToCart.mockResolvedValue({ status: 'failed', newCartId: null });
    expect(
      await service.add({
        token: TOKEN,
        orderNumber: '000000123',
        cartId: 'CART',
        items: [{ id: 'e1', quantity: 1 }],
      }),
    ).toEqual({
      status: 'ok',
      newCartId: null,
      totalQuantity: null,
      generalError: true,
      results: [{ id: 'e1', status: 'add_failed', message: null }],
    });
  });

  it('does not wait for a slow Magento refresh past the sync wait', async () => {
    vi.useFakeTimers();
    const { service, addToCart } = setup({
      copyTrigger: { trigger: vi.fn(() => new Promise<void>(() => {})) },
    });
    const pending = service.add({
      token: TOKEN,
      orderNumber: '000000123',
      cartId: 'CART',
      items: [{ id: 'e1', quantity: 1 }],
    });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(addToCart).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(addToCart).toHaveBeenCalledTimes(1);
  });

  it('a non-external product is reported unavailable and never sent to the cart', async () => {
    const { service, addToCart } = setup();
    const result = await service.add({
      token: TOKEN,
      orderNumber: '000000123',
      cartId: 'CART',
      items: [{ id: 'n1', quantity: 1 }],
    });
    expect(addToCart).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      results: [{ id: 'n1', status: 'unavailable', message: null }],
    });
  });

  it('answers not_authorized when Magento rejects the token', async () => {
    const { service, addToCart } = setup({
      orders: {
        orderForReorder: vi.fn().mockRejectedValue(new OrderGatewayError('not_authorized', 'no')),
      },
    });
    expect(
      await service.add({
        token: TOKEN,
        orderNumber: '1',
        cartId: null,
        items: [{ id: 'e1', quantity: 1 }],
      }),
    ).toEqual({ status: 'not_authorized' });
    expect(addToCart).not.toHaveBeenCalled();
  });
});
