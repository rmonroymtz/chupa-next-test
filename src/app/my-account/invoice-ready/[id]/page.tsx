import type { Metadata } from 'next';
import { InvoiceReady } from '@/modules/invoice/ui/invoice-ready.client';

export const metadata: Metadata = { title: 'Factura lista' };

interface RouteProps {
  readonly params: Promise<{ id: string }>;
}

/** Legacy `/my-account/invoice-ready/:id`. */
export default async function InvoiceReadyRoute({ params }: RouteProps) {
  const { id } = await params;
  return <InvoiceReady incrementId={id} />;
}
