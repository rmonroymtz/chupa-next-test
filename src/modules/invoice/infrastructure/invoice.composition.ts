import 'server-only';
import { getBillingService } from '@/modules/billing/infrastructure/billing.composition';
import {
  createInvoiceService,
  type InvoiceService,
} from '@/modules/invoice/application/invoice-service';
import { createMagentoInvoiceGateway } from '@/modules/invoice/infrastructure/magento-invoice-gateway';
import { getMagentoClient } from '@/shared/graphql/client';
import { defaultObservability } from '@/shared/http/observability';

let service: InvoiceService | undefined;

/** Process-wide invoice service. Every call reaches Magento: nothing is cached. */
export function getInvoiceService(): InvoiceService {
  service ??= createInvoiceService({
    gateway: createMagentoInvoiceGateway(getMagentoClient()),
    billing: getBillingService(),
    ...defaultObservability('invoice'),
  });
  return service;
}
