import type { ReactNode } from 'react';
import type {
  CustomerOrder,
  EstafetaTracking,
  Money,
  OrderAddress,
  OrderItem,
} from '@/modules/order/domain/order';
import {
  cleanSignedBy,
  formatTrackingDate,
  formatTrackingTime,
  productHref,
  trackingSteps,
} from '@/modules/order/domain/order-rules';
import { cx } from '@/shared/ui/class-names';
import { Icon } from '@/shared/ui/icon';
import { formatPrice } from '@/shared/ui/price';

interface OrderDetailsProps {
  readonly order: CustomerOrder;
  /** `'loading'` until Estafeta answers; `null` when it has nothing (or failed). */
  readonly tracking: EstafetaTracking | null | 'loading';
  readonly billing: ReactNode;
  /** "Volver a comprar", under the billing block as in the legacy. */
  readonly reorder?: ReactNode;
}

const HEADING = 'text-sm font-bold text-ds-text';
const CARD = 'flex flex-col gap-2 rounded-lg border border-ds-border-subtle p-4';

/**
 * Legacy `OrderDetails`: items and shipping on one side; shipping address,
 * payment method, totals, PO and billing on the other. The legacy "Print
 * Receipt" button (never implemented) is not ported; item thumbnails are not
 * read (placeholder glyph instead).
 */
export function OrderDetails({ order, tracking, billing, reorder }: OrderDetailsProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        {order.items.length > 0 ? <Items items={order.items} /> : null}
        <div className="flex flex-col gap-3">
          <span className={HEADING}>Seguimiento de la orden</span>
          {order.shippingMethod ? (
            <div className={CARD}>
              <span className="text-sm font-semibold text-ds-text">Método de envío</span>
              <Tracking tracking={tracking} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex flex-col gap-6">
        <ShippingAddress address={order.shippingAddress} />
        {order.paymentMethods.length > 0 ? (
          <section className="flex flex-col gap-1">
            <h3 className={HEADING}>Método de Pago</h3>
            <span className="text-sm text-ds-text-secondary">{order.paymentMethods[0]}</span>
          </section>
        ) : null}
        {order.totals.grandTotal?.currency ? <Totals order={order} /> : null}
        {order.purchaseOrder ? (
          <section className="flex flex-col gap-1">
            <h3 className={HEADING}>Orden de compra / PO</h3>
            <p className="text-sm text-ds-text-secondary">{order.purchaseOrder}</p>
          </section>
        ) : null}
        {billing}
        {reorder}
      </div>
    </div>
  );
}

function Items({ items }: { readonly items: readonly OrderItem[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className={HEADING}>Detalle de la orden</h3>
      <ul className="flex flex-col gap-4">
        {items.map((item) => (
          <li key={item.id || item.sku} className="flex gap-3">
            <a
              href={productHref(item.urlKey)}
              aria-hidden="true"
              tabIndex={-1}
              className="flex size-[50px] shrink-0 items-center justify-center rounded-xs bg-ds-surface-subtle text-ds-text-tertiary"
            >
              <Icon name="package" size={24} />
            </a>
            <div className="flex min-w-0 flex-col gap-0.5 text-sm">
              <a
                href={productHref(item.urlKey)}
                className="font-semibold text-ds-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
              >
                {item.name}
              </a>
              {item.options.map((option) => (
                <span key={`${option.label}-${option.value}`} className="text-ds-text-secondary">
                  {option.label}: {option.value}
                </span>
              ))}
              <span className="text-ds-text-secondary">Cantidad : {item.quantity}</span>
              {item.salePrice ? (
                <span className="font-semibold text-ds-text">
                  {formatPrice(item.salePrice.value, item.salePrice.currency)}
                </span>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tracking({ tracking }: { readonly tracking: EstafetaTracking | null | 'loading' }) {
  const data = tracking === 'loading' ? null : tracking;
  const status = data?.status ?? null;
  const date = data?.deliveryDate ? formatTrackingDate(data.deliveryDate) : '';
  const time = data?.deliveryTime ? formatTrackingTime(data.deliveryTime) : '';
  const location = data?.deliveryLocation?.trim() ?? '';
  const signedBy = cleanSignedBy(data?.signedBy ?? null);
  const place = [date, time && `a las ${time}`, location && `en ${location}`]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1">
        <p>
          <span className="font-semibold text-ds-text">Número de seguimiento:</span>{' '}
          <span className="font-semibold text-ds-link">
            {data?.trackingNumber || 'No disponible aún'}
          </span>
        </p>
        <p className="text-xs text-ds-text-secondary">
          Estás viendo la misma información sobre el estado de la orden a la que pueden acceder
          nuestros agentes del Servicio de atención al Cliente.
        </p>
      </div>
      {data?.trackingNumber && !status ? (
        <p className="rounded-xs bg-ds-warning-bg p-2 text-ds-text">
          Este número de seguimiento aún no tiene eventos registrados. Te recomendamos revisar más
          tarde.
        </p>
      ) : null}
      {status ? (
        <p>
          <span className="font-semibold text-ds-text">Estado:</span> <span>{status}</span>
        </p>
      ) : null}
      {place ? (
        <p>
          <span className="font-semibold text-ds-text">Fecha y lugar:</span> <span>{place}</span>
        </p>
      ) : (
        <p className="text-ds-text-secondary italic">
          El paquete aún no ha sido escaneado en el sistema de Estafeta.
        </p>
      )}
      {signedBy ? (
        <p>
          <span className="font-semibold text-ds-text">Firmado por:</span> <span>{signedBy}</span>
        </p>
      ) : null}
      <ol className="grid grid-cols-4 gap-2">
        {trackingSteps(status).map((step) => (
          <li key={step.label} className="flex flex-col items-center gap-1 text-center text-xs">
            <span
              className={cx(
                'flex size-6 items-center justify-center rounded-full border',
                step.completed
                  ? 'border-ds-green bg-ds-green text-ds-text-inverse'
                  : 'border-ds-border bg-ds-surface',
              )}
            >
              {step.completed ? <Icon name="check" size={14} strokeWidth={2} /> : null}
            </span>
            <span className={step.completed ? 'text-ds-text' : 'text-ds-text-tertiary'}>
              {step.label}
            </span>
          </li>
        ))}
      </ol>
      {tracking === 'loading' ? (
        <p role="status" className="text-ds-text-secondary">
          Cargando historial de seguimiento…
        </p>
      ) : data && data.progress.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {data.progress.map((event, index) => (
            <li key={index} className="flex gap-3">
              <div className="flex w-24 shrink-0 flex-col">
                {event.date ? (
                  <span className="font-semibold">{formatTrackingDate(event.date)}</span>
                ) : null}
                <span className="text-xs text-ds-text-secondary">
                  {event.time ? formatTrackingTime(event.time) : '-'}
                </span>
              </div>
              <div className="flex flex-col">
                <span>{event.activity.trim() || 'Sin actividad registrada'}</span>
                {event.location ? (
                  <span className="text-xs text-ds-text-secondary">{event.location.trim()}</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ShippingAddress({ address }: { readonly address: OrderAddress | null }) {
  return (
    <section className="flex flex-col gap-1 text-sm">
      <h3 className={HEADING}>Dirección de envío</h3>
      {address ? (
        <>
          <span className="text-ds-text">{`${address.firstName} ${address.lastName}`}</span>
          {address.street.map((line, index) => (
            <span key={index} className="text-ds-text-secondary">
              {line}
            </span>
          ))}
          <span className="text-ds-text-secondary">
            {`${address.city}, ${address.region} ${address.postcode} ${address.countryCode}`}
          </span>
        </>
      ) : (
        <span className="text-ds-text-secondary">No hay información de envío</span>
      )}
    </section>
  );
}

function TotalRow({
  label,
  money,
  strong = false,
}: {
  readonly label: string;
  readonly money: Money | null;
  readonly strong?: boolean;
}) {
  if (!money) return null;
  return (
    <div className={cx('flex justify-between gap-4', strong && 'font-bold text-ds-text')}>
      <span>{label}</span>
      <span>{formatPrice(money.value, money.currency)}</span>
    </div>
  );
}

function Totals({ order }: { readonly order: CustomerOrder }) {
  const { subtotal, discounts, tax, shipping, grandTotal } = order.totals;
  const discount =
    discounts.length > 0 && discounts[0]
      ? {
          currency: discounts[0].currency,
          value: discounts.reduce((sum, entry) => sum + entry.value, 0),
        }
      : null;
  return (
    <section className="flex flex-col gap-1 text-sm text-ds-text-secondary">
      <h3 className={HEADING}>Total del pedido</h3>
      <TotalRow label="Subtotal" money={subtotal} />
      <TotalRow label="Descuento" money={discount} />
      <TotalRow label="Impuesto" money={tax} />
      <TotalRow label="Envío" money={shipping} />
      <TotalRow label="Total" money={grandTotal} strong />
    </section>
  );
}
