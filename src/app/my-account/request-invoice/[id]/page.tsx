import type { Metadata } from 'next';
import { firstQueryValue } from '@/modules/billing/ui/billing-route';
import { RequestInvoice } from '@/modules/invoice/ui/request-invoice.client';

export const metadata: Metadata = { title: 'Generar factura' };

interface RouteProps {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Legacy `/my-account/request-invoice/:id`; `?entity_id=` preselects a saved
 * fiscal data record. The order number is checked by the Server Actions.
 */
export default async function RequestInvoiceRoute({ params, searchParams }: RouteProps) {
  const [{ id }, { entity_id: entityId }] = await Promise.all([params, searchParams]);
  return <RequestInvoice incrementId={id} entityId={firstQueryValue(entityId)} />;
}
