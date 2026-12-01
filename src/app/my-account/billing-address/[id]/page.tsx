import type { Metadata } from 'next';
import { BillingForm } from '@/modules/billing/ui/billing-form.client';
import { firstQueryValue, parseEntityId } from '@/modules/billing/ui/billing-route';

export const metadata: Metadata = { title: 'Datos de facturación' };

interface RouteProps {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Edit fiscal data by `entity_id` (legacy `/my-account/billing-address/:id`).
 * A non-numeric id is passed as 0, which no record has, so the form shows its
 * not found message (as the address edit page, a real 404 is not possible
 * under the account layout).
 */
export default async function EditBillingAddressRoute({ params, searchParams }: RouteProps) {
  const [{ id }, { callbackUrl }] = await Promise.all([params, searchParams]);
  return <BillingForm entityId={parseEntityId(id)} callbackUrl={firstQueryValue(callbackUrl)} />;
}
