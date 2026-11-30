'use client';

import {
  GUEST_TABS,
  guestFileName,
  helpCopyFor,
  SUPPORT_EMAIL,
  WHATSAPP_URL,
  type GuestInvoiceDocument,
  type GuestInvoiceTab,
  type GuestOrder,
  type Money,
} from '@/modules/invoice/domain/guest-invoice';
import { formatAmount } from '@/modules/invoice/domain/invoice';
import {
  canDownloadBoth,
  downloadGuestPdf,
  downloadGuestXml,
  downloadGuestZip,
  type GuestFiles,
} from '@/modules/invoice/ui/guest/guest-files';
import { cx } from '@/shared/ui/class-names';
import { Icon } from '@/shared/ui/icon';

export const PANEL =
  'flex flex-col gap-4 rounded-lg border border-ds-border-subtle bg-ds-surface p-5';
export const PANEL_TITLE = 'text-sm font-bold tracking-wide text-ds-text-secondary';
const FILE_BUTTON =
  'inline-flex items-center gap-1.5 rounded-xs border border-ds-border px-4 py-3 text-sm font-semibold text-ds-text hover:bg-ds-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';
const ACTION_BUTTON =
  'inline-flex h-10 items-center justify-center rounded-pill border border-ds-link px-5 text-sm font-semibold text-ds-link hover:bg-ds-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';
const LINK =
  'rounded-xs font-semibold text-ds-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';

/** Legacy `InvoiceTabs`. */
export function InvoiceTabs({
  activeTab,
  onTabChange,
}: {
  readonly activeTab: GuestInvoiceTab;
  onTabChange(tab: GuestInvoiceTab): void;
}) {
  return (
    <nav aria-label="Opciones de facturación">
      <ul className="flex gap-2 lg:flex-col">
        {GUEST_TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <li key={tab.id} className="flex-1">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onTabChange(tab.id)}
                className={cx(
                  'flex w-full items-center gap-2 rounded-lg border px-4 py-3 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus',
                  active
                    ? 'border-ds-link bg-ds-primary-50 text-ds-link'
                    : 'border-ds-border-subtle bg-ds-surface text-ds-text hover:bg-ds-surface-subtle',
                )}
              >
                <Icon name={tab.id === 'generate' ? 'file-text' : 'check-circle'} size={18} />
                {tab.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const money = (amount: Money | null): string => formatAmount(amount?.value ?? null);

/** Legacy `OrderFoundView`: the order summary under the lookup. */
export function OrderFoundView({ order }: { readonly order: GuestOrder }) {
  const { subtotal, shipping, grandTotal, discounts } = order.totals;
  return (
    <section className={PANEL} aria-labelledby="guest-order-title">
      <h2 id="guest-order-title" className={PANEL_TITLE}>
        ORDEN ENCONTRADA
      </h2>
      <h3 className="font-semibold text-ds-text">Resumen de la orden</h3>
      {order.items.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {order.items.map((item) => (
            <li key={item.sku} className="flex items-center gap-3">
              {item.imageUrl ? (
                // A Magento media url: next/image would need the media host configured.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="size-14 shrink-0 rounded-md object-contain"
                />
              ) : (
                <span className="size-14 shrink-0 rounded-md bg-ds-surface-subtle" />
              )}
              <div className="flex min-w-0 flex-1 flex-col text-sm">
                <span className="text-ds-text">{item.name}</span>
                <span className="text-ds-text-secondary">{`Cantidad: ${item.quantity}`}</span>
              </div>
              {item.price ? (
                <span className="text-sm font-semibold whitespace-nowrap text-ds-text">
                  {money(item.price)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {discounts.length > 0 ? (
        <div className="flex flex-col gap-1 text-sm text-ds-text">
          {discounts.map((discount) => (
            <p key={discount.label} className="flex justify-between gap-3">
              <span>{discount.label}</span>
              <span>-{money(discount.amount)}</span>
            </p>
          ))}
        </div>
      ) : null}
      <div className="flex flex-col gap-1 border-t border-ds-border-subtle pt-3 text-sm text-ds-text">
        {subtotal ? (
          <p className="flex justify-between gap-3">
            <span>Subtotal</span>
            <span>{money(subtotal)}</span>
          </p>
        ) : null}
        {shipping ? (
          <p className="flex justify-between gap-3">
            <span>Envío</span>
            <span>{money(shipping)}</span>
          </p>
        ) : null}
        {grandTotal ? (
          <p className="flex justify-between gap-3 text-base font-bold">
            <span>Total</span>
            <span>{money(grandTotal)}</span>
          </p>
        ) : null}
        <p className="text-xs text-ds-text-secondary">IVA incluido</p>
      </div>
    </section>
  );
}

/** Legacy `InvoiceHelpPanel`: where the order number lives, or what a verdict means, and support. */
export function InvoiceHelpPanel({
  notFound,
  status,
}: {
  readonly notFound: boolean;
  readonly status: string | null;
}) {
  const help = helpCopyFor({ notFound, status });
  return (
    <section className={PANEL} aria-labelledby="guest-help-title">
      {/* Always mounted so the swap to the failure copy is announced. */}
      <p aria-live="polite" className="font-bold text-ds-link">
        {help.headline}
      </p>
      <h2 id="guest-help-title" className="text-lg font-bold text-ds-text">
        {help.title}
      </h2>
      <p className="text-sm text-ds-text-secondary">{help.text}</p>
      <h3 className="font-semibold text-ds-text">Atención al cliente</h3>
      <p className="text-sm text-ds-text-secondary">
        En nuestro departamento de atención a clientes vamos a estar felices de asistirte en todas
        tus consultas. Si tienes preguntas sobre tu pedido, puedes enviarnos un correo electrónico a{' '}
        <a className={LINK} href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>
        .
      </p>
      <div className="flex flex-col gap-3 rounded-md bg-ds-surface-subtle p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="font-semibold text-ds-text">También puedes comunicarte vía</p>
          <p className="font-semibold text-ds-text">Whatsapp</p>
          <p className="text-ds-text-secondary">Atención telefónica: (+52) 664 311 9682</p>
          <p className="text-ds-text-secondary">Lunes a Sábados de 09:00hs a 18:00hs</p>
          <p className="text-ds-text-secondary">Domingos de 10:00hs a 16:00hs</p>
        </div>
        <a className={ACTION_BUTTON} href={WHATSAPP_URL} rel="noopener noreferrer" target="_blank">
          Click para ir a Whatsapp
        </a>
      </div>
    </section>
  );
}

/** The single documents and the zip of one invoice, as buttons (shared by the access panel and the result). */
export function InvoiceDownloads({
  files,
  baseName,
}: {
  readonly files: GuestFiles;
  readonly baseName: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3">
      {files.pdf || files.xml ? (
        <div className="flex gap-3">
          {files.pdf ? (
            <button
              type="button"
              aria-label="Descargar PDF"
              className={FILE_BUTTON}
              onClick={() => downloadGuestPdf(files, baseName)}
            >
              <Icon name="file-text" size={16} />
              PDF
            </button>
          ) : null}
          {files.xml ? (
            <button
              type="button"
              aria-label="Descargar XML"
              className={FILE_BUTTON}
              onClick={() => downloadGuestXml(files, baseName)}
            >
              <Icon name="file-text" size={16} />
              XML
            </button>
          ) : null}
        </div>
      ) : null}
      {canDownloadBoth(files) ? (
        <button
          type="button"
          className={ACTION_BUTTON}
          onClick={() => downloadGuestZip(files, baseName)}
        >
          Descargar PDF y XML
        </button>
      ) : null}
    </div>
  );
}

/** Legacy `InvoiceAccessPanel` (ALREADY_INVOICED): the documents the lookup brought back inline. */
export function InvoiceAccessPanel({
  invoices,
  orderNumber,
}: {
  readonly invoices: readonly GuestInvoiceDocument[];
  readonly orderNumber: string;
}) {
  return (
    <section className={cx(PANEL, 'items-center text-center')}>
      <p className="text-xl font-bold text-ds-text">¡Descarga tu factura!</p>
      <p className="font-semibold text-ds-text">Gracias por facturar tu orden</p>
      <p className="text-sm whitespace-pre-line text-ds-text-secondary">
        {'Descarga tu factura individualmente o\nambas al mismo tiempo en formato .zip'}
      </p>
      {invoices.map((invoice, index) => (
        <InvoiceDownloads
          key={`${index}-${invoice.uuid ?? ''}`}
          files={{
            pdf: invoice.pdf,
            // Some invoices only carry the stamped copy (legacy).
            xml: invoice.cfdiXml ?? invoice.timbreXml,
            zip: invoice.zip,
          }}
          baseName={guestFileName([invoice.uuid, invoice.invoiceId, orderNumber])}
        />
      ))}
    </section>
  );
}
