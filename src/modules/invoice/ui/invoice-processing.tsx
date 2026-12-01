import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';

const ORDER_HISTORY_PATH = '/my-account/order-history';

/** Title and card shared by the processing and ready pages (legacy layout). */
export function InvoiceResultFrame({
  incrementId,
  children,
}: {
  readonly incrementId: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <h1 className="text-center text-2xl font-bold text-ds-text">FACTURA #{incrementId}</h1>
      <div className="flex flex-col items-center gap-4 rounded-lg border border-ds-border-subtle bg-ds-surface p-6 text-center sm:p-8">
        {children}
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        <Button href={ORDER_HISTORY_PATH} variant="tertiary">
          <Icon name="arrow-left" size={16} />
          Ir a mi ordenes
        </Button>
        <Button href="/" variant="secondary" nativeAnchor>
          continuar comprando
          <Icon name="chevron-right" size={16} />
        </Button>
      </div>
    </div>
  );
}

/** Legacy `InvoiceProcessingPage` (`/my-account/invoice-processing/:id`). */
export function InvoiceProcessing({ incrementId }: { readonly incrementId: string }) {
  return (
    <InvoiceResultFrame incrementId={incrementId}>
      <h2 className="text-xl font-bold text-ds-text">¡Tu Factura está en camino!</h2>
      <p className="font-semibold text-ds-text">Gracias por facturar tu orden</p>
      <p className="max-w-md text-sm text-ds-text-secondary">
        Tu documento se ha generado y llegará a tu bandeja de entrada en las próximas horas.
        <br />
        También podrás descargarlo en el detalle de tu orden.
      </p>
    </InvoiceResultFrame>
  );
}
