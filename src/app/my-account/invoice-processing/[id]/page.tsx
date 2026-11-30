import type { Metadata } from 'next';
import { InvoiceProcessing } from '@/modules/invoice/ui/invoice-processing';

export const metadata: Metadata = { title: 'Factura en proceso' };

interface RouteProps {
  readonly params: Promise<{ id: string }>;
}

/** Legacy `/my-account/invoice-processing/:id`. */
export default async function InvoiceProcessingRoute({ params }: RouteProps) {
  const { id } = await params;
  return <InvoiceProcessing incrementId={id} />;
}
