import 'server-only';
import {
  createBillingService,
  type BillingService,
} from '@/modules/billing/application/billing-service';
import { createMagentoBillingGateway } from '@/modules/billing/infrastructure/magento-billing-gateway';
import { getMagentoClient } from '@/shared/graphql/client';
import { defaultObservability } from '@/shared/http/observability';

let service: BillingService | undefined;

/** Process-wide billing service. Every call reaches Magento: nothing is cached. */
export function getBillingService(): BillingService {
  service ??= createBillingService({
    gateway: createMagentoBillingGateway(getMagentoClient()),
    ...defaultObservability('billing'),
  });
  return service;
}
