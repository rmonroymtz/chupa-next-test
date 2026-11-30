'use client';

import { guestFileName, type GuestIssuedInvoice } from '@/modules/invoice/domain/guest-invoice';
import { InvoiceDownloads } from '@/modules/invoice/ui/guest/guest-panels.client';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';

/* The signed-in pages' wording: a guest who invoiced as a customer recognizes the screen. */
const COMPLETED_COPY = {
  title: '¡Tu factura está lista!',
  subtitle: 'Gracias por facturar tu orden',
  description: 'Descarga tu factura individualmente o\nambas al mismo tiempo en formato .zip',
};

const PROCESSING_COPY = {
  title: '¡Tu factura está en camino!',
  subtitle: 'Gracias por facturar tu orden',
  description:
    'Tu documento se ha generado y llegará a tu bandeja de entrada en las próximas horas.\nTambién podrás descargarlo en el detalle de tu orden.',
};

interface GuestInvoiceResultProps {
  readonly orderNumber: string;
  readonly invoice: GuestIssuedInvoice;
  /** "Facturar otra orden": back to a clean lookup. */
  onRestart(): void;
}

/** Legacy `GuestInvoiceResult`: lista (with the documents) or en camino. */
export function GuestInvoiceResult({ orderNumber, invoice, onRestart }: GuestInvoiceResultProps) {
  const copy = invoice.completed ? COMPLETED_COPY : PROCESSING_COPY;
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      {orderNumber ? (
        <p className="text-center text-xl font-bold text-ds-text">{`#${orderNumber}`}</p>
      ) : null}
      <div className="flex flex-col items-center gap-4 rounded-lg border border-ds-border-subtle bg-ds-surface p-6 text-center sm:p-8">
        <h2 className="text-xl font-bold text-ds-text">{copy.title}</h2>
        <p className="font-semibold text-ds-text">{copy.subtitle}</p>
        <p className="max-w-md text-sm whitespace-pre-line text-ds-text-secondary">
          {copy.description}
        </p>
        {invoice.completed ? (
          <InvoiceDownloads
            files={{ pdf: invoice.pdfBase64, xml: invoice.xmlBase64 }}
            baseName={guestFileName([invoice.invoiceId, orderNumber])}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="tertiary" onClick={onRestart}>
          <Icon name="arrow-left" size={16} />
          Facturar otra orden
        </Button>
        <Button href="/" variant="secondary" nativeAnchor>
          Continuar comprando
          <Icon name="chevron-right" size={16} />
        </Button>
      </div>
    </section>
  );
}
