import type { Logger } from 'pino';
import type { CartService } from '@/modules/cart/application/cart-service';
import { OrderGatewayError, type OrderGateway } from '@/modules/order/application/ports';
import type { OrderItem, ReorderOrder } from '@/modules/order/domain/order';
import {
  isReorderableOrder,
  reorderTarget,
  userErrorsOutcome,
  type AddStatus,
  type ConfirmStatus,
  type ReorderTarget,
} from '@/modules/order/domain/reorder';
import type {
  ProductCopyTrigger,
  ScrapedProductGateway,
} from '@/modules/product/application/ports';
import type { StoreConfigRepository } from '@/modules/store-config/application/ports';
import { resolveEngineId } from '@/modules/store-config/domain/store-config';
import type { MetricsEmitter } from '@/shared/observability/metrics';

type Failure = { readonly status: 'not_authorized' } | { readonly status: 'failed' };

export interface ConfirmedItem {
  readonly id: string;
  readonly status: ConfirmStatus;
  /** Current CHAPI price of a confirmed product; null otherwise. */
  readonly price: number | null;
  /** CHAPI stock (quantity cap); null when unknown. */
  readonly stock: number | null;
}

export type ConfirmReorderResult =
  { readonly status: 'ok'; readonly items: readonly ConfirmedItem[] } | Failure;

export interface AddedItem {
  readonly id: string;
  readonly status: AddStatus;
  /** The cart's own message for a refused product. */
  readonly message: string | null;
}

export type AddReorderResult =
  | {
      readonly status: 'ok';
      /** Set when a cart was created: the browser must store it (PWA format). */
      readonly newCartId: string | null;
      /** Cart count after the last add that reached Magento; null when none did. */
      readonly totalQuantity: number | null;
      /** No product reached the cart because of a general failure (legacy general error). */
      readonly generalError: boolean;
      readonly results: readonly AddedItem[];
    }
  | Failure;

export interface ReorderService {
  /** Current price and stock of the order's products (all, or `itemIds`). */
  confirm(command: {
    readonly token: string;
    readonly orderNumber: string;
    readonly itemIds?: readonly string[] | undefined;
  }): Promise<ConfirmReorderResult>;
  /** Adds the chosen products to the shopper's cart. */
  add(command: {
    readonly token: string;
    readonly orderNumber: string;
    readonly cartId: string | null;
    readonly items: readonly { readonly id: string; readonly quantity: number }[];
  }): Promise<AddReorderResult>;
}

export interface ReorderServiceDeps {
  readonly orders: Pick<OrderGateway, 'orderForReorder'>;
  readonly storeConfig: StoreConfigRepository;
  readonly chapi: Pick<ScrapedProductGateway, 'getProduct'>;
  readonly copyTrigger: ProductCopyTrigger;
  readonly cart: Pick<CartService, 'addToCart'>;
  /** Stores CHAPI serves (legacy `CHAPI_STORES_AVAILABLE`). */
  readonly chapiStores: readonly string[];
  readonly confirmTimeoutMs: number;
  readonly syncWaitMs: number;
  readonly logger: Logger;
  readonly metrics: MetricsEmitter;
}

const TIMED_OUT = Symbol('timed out');

/** Resolves {@link TIMED_OUT} after `ms`; the work itself is left to its own timeout. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * "Volver a comprar" (legacy `reorderService.js` + `useReorder`), on the
 * server: CHAPI and Magento are only reached from here. The order is read
 * again with the shopper's token, so the products, their store and the
 * order status come from Magento and not from the browser. Tokens, cart ids
 * and order data are never logged: only the operation and outcome counts.
 */
export function createReorderService(deps: ReorderServiceDeps): ReorderService {
  async function readOrder(
    operation: string,
    token: string,
    orderNumber: string,
  ): Promise<{ readonly status: 'found'; readonly order: ReorderOrder } | Failure> {
    try {
      const order = await deps.orders.orderForReorder(token, orderNumber);
      if (order && isReorderableOrder(order.status)) return { status: 'found', order };
      deps.logger.warn({ operation, found: order !== null }, 'order cannot be bought again');
      return { status: 'failed' };
    } catch (caught) {
      const kind = caught instanceof OrderGatewayError ? caught.kind : 'failure';
      if (kind === 'not_authorized') return { status: 'not_authorized' };
      deps.logger.warn({ operation, kind }, 'reorder order read failed');
      return { status: 'failed' };
    }
  }

  const targetOf = (item: OrderItem): ReorderTarget => reorderTarget(item.urlKey, deps.chapiStores);

  async function askChapi(item: OrderItem, store: string): Promise<ConfirmedItem> {
    const none = { id: item.id, price: null, stock: null };
    let engineId: string | null;
    try {
      engineId = resolveEngineId(store, (await deps.storeConfig.get()).engineRouting);
    } catch {
      // Legacy: the engine settings failing is not a CHAPI failure, it can be retried.
      return { ...none, status: 'unconfirmed' };
    }
    if (engineId === null) return { ...none, status: 'chapi_unavailable' };

    const result = await deps.chapi.getProduct({ sku: item.sku, store, engineId });
    const price = result.status === 'found' ? (result.product.price?.current ?? 0) : 0;
    if (result.status !== 'found' || !price) return { ...none, status: 'chapi_unavailable' };

    // Magento is refreshed while the shopper chooses; adding waits for it again.
    void deps.copyTrigger.trigger({ sku: item.sku, vendor: store });
    return { id: item.id, status: 'confirmed', price, stock: result.product.stock };
  }

  async function confirmItem(item: OrderItem): Promise<ConfirmedItem> {
    const { isExternal, store } = targetOf(item);
    // A non-external product comes from a quote only customer service can price.
    if (!isExternal || store === null) {
      return { id: item.id, status: 'unavailable', price: null, stock: null };
    }
    try {
      const answer = await within(askChapi(item, store), deps.confirmTimeoutMs);
      if (answer !== TIMED_OUT) return answer;
    } catch {
      // Falls through to unconfirmed.
    }
    return { id: item.id, status: 'unconfirmed', price: null, stock: null };
  }

  async function confirm({
    token,
    orderNumber,
    itemIds,
  }: Parameters<ReorderService['confirm']>[0]): Promise<ConfirmReorderResult> {
    const read = await readOrder('confirm', token, orderNumber);
    if (read.status !== 'found') return read;
    const { order } = read;
    const wanted = itemIds ? order.items.filter((item) => itemIds.includes(item.id)) : order.items;
    const items = await Promise.all(wanted.map(confirmItem));
    for (const item of items) {
      deps.metrics.emitMetric({
        name: 'ReorderConfirm',
        value: 1,
        dimensions: { Outcome: item.status },
      });
    }
    return { status: 'ok', items };
  }

  /** A bounded moment for Magento to refresh the product; never throws. */
  async function waitForSync(sku: string, vendor: string): Promise<void> {
    try {
      await within(deps.copyTrigger.trigger({ sku, vendor }), deps.syncWaitMs);
    } catch {
      // The trigger never rejects; a slow refresh must not stop the purchase.
    }
  }

  async function add({
    token,
    orderNumber,
    cartId,
    items,
  }: Parameters<ReorderService['add']>[0]): Promise<AddReorderResult> {
    const read = await readOrder('add', token, orderNumber);
    if (read.status !== 'found') return read;
    const { order } = read;

    const chosen = items.flatMap((request) => {
      const item = order.items.find((candidate) => candidate.id === request.id);
      return item ? [{ item, quantity: request.quantity, target: targetOf(item) }] : [];
    });
    const external = chosen.filter((entry) => entry.target.store !== null);
    await Promise.all(
      external.map((entry) => waitForSync(entry.item.sku, entry.target.store as string)),
    );

    // One add per product, in order: each answer says what happened to that
    // product (the legacy single request had to guess from the cart counts).
    let currentCartId = cartId;
    let newCartId: string | null = null;
    let totalQuantity: number | null = null;
    let failures = 0;
    const results: AddedItem[] = [];
    for (const { item, quantity, target } of chosen) {
      if (target.store === null) {
        results.push({ id: item.id, status: 'unavailable', message: null });
        continue;
      }
      const answer = await deps.cart.addToCart({
        cartId: currentCartId,
        signinToken: token,
        item: { sku: item.sku, quantity, vendor: target.store },
      });
      if (answer.newCartId) {
        currentCartId = answer.newCartId;
        newCartId = answer.newCartId;
      }
      if (answer.status === 'failed') {
        failures += 1;
        results.push({ id: item.id, status: 'add_failed', message: null });
        continue;
      }
      totalQuantity = answer.totalQuantity;
      results.push(
        answer.userErrors.length > 0
          ? { id: item.id, ...userErrorsOutcome(answer.userErrors) }
          : { id: item.id, status: 'added', message: null },
      );
    }

    const generalError = external.length > 0 && failures === external.length;
    for (const result of results) {
      deps.metrics.emitMetric({
        name: 'ReorderAdd',
        value: 1,
        dimensions: { Outcome: result.status },
      });
    }
    return { status: 'ok', newCartId, totalQuantity, generalError, results };
  }

  return { confirm, add };
}
