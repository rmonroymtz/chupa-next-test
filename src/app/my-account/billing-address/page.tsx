import type { Metadata } from 'next';
import { BillingForm } from '@/modules/billing/ui/billing-form.client';
import { firstQueryValue } from '@/modules/billing/ui/billing-route';

export const metadata: Metadata = { title: 'Datos de facturación' };

interface RouteProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** New fiscal data (legacy `/my-account/billing-address`); `callbackUrl` is checked by the form. */
export default async function NewBillingAddressRoute({ searchParams }: RouteProps) {
  const { callbackUrl } = await searchParams;
  return <BillingForm callbackUrl={firstQueryValue(callbackUrl)} />;
}
