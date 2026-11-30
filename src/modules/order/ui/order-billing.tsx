import type { BillingRecord } from '@/modules/order/domain/order';
import {
  BILLING_ADDRESS_HREF,
  requestInvoiceHref,
  WHATSAPP_URL,
  whatsappFollowUpHref,
  type BillingBlockState,
} from '@/modules/order/domain/order-rules';
import {
  downloadInvoicePdf,
  downloadInvoiceXml,
  downloadInvoiceZip,
} from '@/modules/order/ui/invoice-files';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';

interface OrderBillingProps {
  readonly state: BillingBlockState;
  readonly orderNumber: string;
  /** Last `customerInvoices` record, for the downloads. */
  readonly invoice: BillingRecord | null;
  /** The CFDI records are being read. */
  readonly loading: boolean;
}

const SUBHEADING = 'text-sm font-bold text-ds-text';
const TEXT = 'text-sm text-ds-text-secondary';

function WhatsappLink({ href, label }: { readonly href: string; readonly label?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      {label ? <span className="text-ds-text-secondary">{label}</span> : null}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-xs font-semibold text-ds-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
      >
        <Icon name="send" size={16} />
        WhatsApp
      </a>
    </div>
  );
}

/** Legacy `billingInformation.js`: one block per {@link BillingBlockState}. */
export function OrderBilling({ state, orderNumber, invoice, loading }: OrderBillingProps) {
  if (state === 'canceled') {
    return (
      <section className="flex flex-col gap-1">
        <p className={SUBHEADING}>Pago no recibido</p>
        <p className={TEXT}>
          Esta orden fue cancelada porque no se recibió el pago dentro del período establecido.
        </p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3" aria-busy={loading || undefined}>
      <h3 className="text-sm font-bold text-ds-text">Facturación</h3>
      <BillingBody state={state} orderNumber={orderNumber} invoice={invoice} />
    </section>
  );
}

function BillingBody({ state, orderNumber, invoice }: Omit<OrderBillingProps, 'loading'>) {
  switch (state) {
    case 'pending_payment':
      return (
        <>
          <p className={SUBHEADING}>Pago en proceso de validación.</p>
          <p className={TEXT}>
            Para confirmar tu orden, necesitamos recibir tu comprobante de pago (transferencia o
            depósito).
          </p>
          <p className={TEXT}>
            Por favor, envíalo a: crm@chupaprecios.com.mx dentro de los 5 días hábiles siguientes
            para que tu pedido sea procesado sin demoras.
          </p>
          <WhatsappLink href={WHATSAPP_URL} label="Obtener ayuda online" />
        </>
      );
    case 'processing':
      return (
        <>
          <p className={SUBHEADING}>Tu factura está siendo procesada.</p>
          <p className={TEXT}>
            Tu documento se está generando y llegará a tu bandeja de entrada en las próximas horas.
            <br />
            Una vez generada tu factura podrás descargarla aquí.
          </p>
          <WhatsappLink href={whatsappFollowUpHref(orderNumber)} />
        </>
      );
    case 'needs_fiscal_data':
      return (
        <>
          <p className={SUBHEADING}>¿Qué necesito para facturar?</p>
          <ul className={`list-disc pl-5 ${TEXT}`}>
            <li>RFC (Registro Federal de Contribuyentes)</li>
            <li>Razón social</li>
            <li>Dirección (Código Postal)</li>
            <li>Régimen fiscal</li>
            <li>Uso de CFDI</li>
          </ul>
          <Button href={BILLING_ADDRESS_HREF} nativeAnchor variant="secondary" size="sm">
            Agregar datos de facturación
          </Button>
        </>
      );
    case 'ready_to_request':
      return (
        <>
          <p className={SUBHEADING}>Todo está en orden</p>
          <p className={TEXT}>
            Parece que tienes todo lo necesario para solicitar tu factura online
          </p>
          <Button href={requestInvoiceHref(orderNumber)} nativeAnchor size="sm">
            Generar factura
          </Button>
        </>
      );
    case 'completed':
      return invoice ? <CompletedInvoice invoice={invoice} orderNumber={orderNumber} /> : null;
    case 'window_expired':
      return (
        <>
          <p className={SUBHEADING}>El tiempo para facturar online venció</p>
          <p className={TEXT}>
            Comunícate con nuestro equipo lo antes posible para poder apoyarte con tu factura.
          </p>
          <WhatsappLink href={WHATSAPP_URL} label="Obtener ayuda online" />
        </>
      );
    default:
      return null;
  }
}

function CompletedInvoice({
  invoice,
  orderNumber,
}: {
  readonly invoice: BillingRecord;
  readonly orderNumber: string;
}) {
  const fileButton =
    'inline-flex items-center gap-1.5 rounded-xs border border-ds-border px-3 py-2 text-sm font-semibold text-ds-text hover:bg-ds-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';
  return (
    <>
      <p className={SUBHEADING}>Gracias por facturar tu orden</p>
      <p className={TEXT}>
        Descarga tu factura individualmente o ambas al mismo tiempo en formato .zip
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          className={fileButton}
          onClick={() => downloadInvoicePdf(invoice, `factura-${orderNumber}.pdf`)}
        >
          <Icon name="file-text" size={16} />
          PDF
        </button>
        <button
          type="button"
          className={fileButton}
          onClick={() => downloadInvoiceXml(invoice, `factura-${orderNumber}.xml`)}
        >
          <Icon name="file-text" size={16} />
          XML
        </button>
      </div>
      <Button
        size="sm"
        onClick={() =>
          downloadInvoiceZip(invoice, `factura_${invoice.orderIncrementId ?? orderNumber}`)
        }
      >
        Descargar PDF y XML
      </Button>
    </>
  );
}
