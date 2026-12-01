import 'server-only';
import { getCartService } from '@/modules/cart/infrastructure/cart.composition';
import { createOrderService, type OrderService } from '@/modules/order/application/order-service';
import {
  createReorderService,
  type ReorderService,
} from '@/modules/order/application/reorder-service';
import { CONFIRM_TIMEOUT_MS, SYNC_WAIT_MS } from '@/modules/order/domain/reorder';
import { createMagentoOrderGateway } from '@/modules/order/infrastructure/magento-order-gateway';
import { getChapiGateway } from '@/modules/product/infrastructure/chapi-gateway';
import { getMagentoCopyTrigger } from '@/modules/product/infrastructure/magento-copy-trigger';
import { getStoreConfig } from '@/modules/store-config/infrastructure/magento-store-config-repository';
import { getServerEnv } from '@/shared/config/env';
import { getMagentoClient } from '@/shared/graphql/client';
import { defaultObservability } from '@/shared/http/observability';

let service: OrderService | undefined;
let reorderService: ReorderService | undefined;

/** Process-wide order service. Every call reaches Magento: nothing is cached. */
export function getOrderService(): OrderService {
  service ??= createOrderService({
    gateway: createMagentoOrderGateway(getMagentoClient()),
    ...defaultObservability('order'),
  });
  return service;
}

/**
 * Process-wide "Volver a comprar" service: the same CHAPI gateway, engine
 * settings, `processSku` trigger and cart service the product page uses.
 */
export function getReorderService(): ReorderService {
  reorderService ??= createReorderService({
    orders: createMagentoOrderGateway(getMagentoClient()),
    storeConfig: { get: getStoreConfig },
    chapi: getChapiGateway(),
    copyTrigger: getMagentoCopyTrigger(),
    cart: getCartService(),
    chapiStores: getServerEnv().PRODUCT_VENDORS,
    confirmTimeoutMs: CONFIRM_TIMEOUT_MS,
    syncWaitMs: SYNC_WAIT_MS,
    ...defaultObservability('reorder'),
  });
  return reorderService;
}
