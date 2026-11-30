import 'server-only';
import { createOrderService, type OrderService } from '@/modules/order/application/order-service';
import { createMagentoOrderGateway } from '@/modules/order/infrastructure/magento-order-gateway';
import { getMagentoClient } from '@/shared/graphql/client';
import { defaultObservability } from '@/shared/http/observability';

let service: OrderService | undefined;

/** Process-wide order service. Every call reaches Magento: nothing is cached. */
export function getOrderService(): OrderService {
  service ??= createOrderService({
    gateway: createMagentoOrderGateway(getMagentoClient()),
    ...defaultObservability('order'),
  });
  return service;
}
