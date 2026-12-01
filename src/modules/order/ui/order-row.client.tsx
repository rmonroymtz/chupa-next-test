'use client';

import { useEffect, useId, useState } from 'react';
import type { BillingRecord, CustomerOrder, EstafetaTracking } from '@/modules/order/domain/order';
import {
  billingBlockState,
  formatOrderPlacedDate,
  invoiceAction,
  invoiceBadge,
  isInInvoiceWindow,
  orderStatusLabel,
  statusTone,
  type InvoiceAction,
  type StatusTone,
} from '@/modules/order/domain/order-rules';
import { customerInvoicesAction, estafetaTrackingAction } from '@/modules/order/ui/order-actions';
import { OrderBilling } from '@/modules/order/ui/order-billing';
import { OrderDetails } from '@/modules/order/ui/order-details';
import { downloadInvoiceZip } from '@/modules/order/ui/invoice-files';
import { Reorder } from '@/modules/order/ui/reorder.client';
import { cx } from '@/shared/ui/class-names';
import { Icon } from '@/shared/ui/icon';

/** A read the row starts on demand: `null` until it answers. */
type Remote<T> = { readonly kind: 'ready'; readonly value: T } | { readonly kind: 'failed' } | null;

/** Legacy `orderTopInfo_{status}`: the card header is tinted by the order status. */
const TONE_HEADER: Record<StatusTone, string> = {
  canceled: 'bg-ds-error-bg',
  pending: 'bg-ds-warning-bg',
  complete: 'bg-ds-success-bg',
};
const TONE_DOT: Record<StatusTone, string> = {
  canceled: 'bg-ds-accent',
  pending: 'bg-ds-amber',
  complete: 'bg-ds-green',
};

interface OrderRowProps {
  readonly order: CustomerOrder;
  readonly token: string;
  readonly hasFiscalData: boolean | null;
  onUnauthorized(): void;
}

/**
 * Legacy `orderRow.js`: number, "Pedido realizado", invoice badge, status
 * label, invoice action and the expandable details. Estafeta is read for a
 * complete order with a tracking number (status label) or on expand
 * (details); the CFDI records only on expand, inside the invoicing window.
 */
export function OrderRow({ order, token, hasFiscalData, onUnauthorized }: OrderRowProps) {
  const [open, setOpen] = useState(false);
  const [tracking, setTracking] = useState<Remote<EstafetaTracking | null>>(null);
  const [invoices, setInvoices] = useState<Remote<readonly BillingRecord[]>>(null);
  const detailsId = useId();
  // Read once at render: the window only matters to the day.
  const [now] = useState(() => new Date());
  const inWindow = isInInvoiceWindow(order.orderDate, now);

  const wantsTracking = open || (order.status === 'Complete' && order.trackingNumber !== null);
  const wantsInvoices = open && inWindow;
  const trackingRead = tracking !== null;
  const invoicesRead = invoices !== null;

  useEffect(() => {
    if (!wantsTracking || trackingRead) return;
    let cancelled = false;
    void estafetaTrackingAction({ token, incrementId: order.number })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        if (result.status === 'ok') setTracking({ kind: 'ready', value: result.tracking });
        else if (result.status === 'not_authorized') onUnauthorized();
        else setTracking({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [wantsTracking, trackingRead, token, order.number, onUnauthorized]);

  useEffect(() => {
    if (!wantsInvoices || invoicesRead) return;
    let cancelled = false;
    void customerInvoicesAction({ token, incrementId: order.number })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        if (result.status === 'ok') setInvoices({ kind: 'ready', value: result.invoices });
        else if (result.status === 'not_authorized') onUnauthorized();
        else setInvoices({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [wantsInvoices, invoicesRead, token, order.number, onUnauthorized]);

  const trackingValue = tracking?.kind === 'ready' ? tracking.value : null;
  const tone = statusTone(order.status);
  const badge = invoiceBadge(order);
  const status = orderStatusLabel(order, trackingValue);
  const action = invoiceAction(order, now);
  const lastInvoice =
    invoices?.kind === 'ready' ? (invoices.value[invoices.value.length - 1] ?? null) : null;
  const billingState = billingBlockState({
    status: order.status,
    invoiceStatus: lastInvoice?.status ?? null,
    hasFiscalData,
    inWindow,
  });

  return (
    <article
      aria-label={`Pedido ${order.number}`}
      className="overflow-hidden rounded-lg border border-ds-border-subtle bg-ds-surface"
    >
      <div className={cx('flex flex-col gap-3 p-4 sm:p-5', tone && TONE_HEADER[tone])}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-base font-bold text-ds-text">{order.number}</span>
            <span className="text-xs text-ds-text-secondary">
              Pedido realizado: {formatOrderPlacedDate(order.orderDate)}
            </span>
          </div>
          <span
            className={cx(
              'inline-flex items-center gap-2 rounded-xs px-2.5 py-1 text-[11px] font-bold tracking-[0.04em]',
              badge.label === 'SIN FACTURAR'
                ? 'bg-ds-surface-muted text-ds-text-secondary'
                : 'bg-ds-success-bg text-ds-text-success',
            )}
          >
            <span>{badge.label}</span>
            {badge.rfc ? <span className="font-semibold">{badge.rfc}</span> : null}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-xs font-bold tracking-wide text-ds-text">
            {tone ? (
              <span aria-hidden="true" className={cx('size-2 rounded-full', TONE_DOT[tone])} />
            ) : null}
            {status.text}
          </span>
          {action ? <InvoiceActionBadge action={action} number={order.number} /> : null}
        </div>
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={`Detalles del pedido ${order.number}`}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-center border-t border-ds-border-subtle py-2 text-ds-text-secondary hover:bg-ds-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ds-focus"
      >
        <Icon
          name="chevron-down"
          size={24}
          className={cx('transition-transform motion-reduce:transition-none', open && 'rotate-180')}
        />
      </button>
      <div id={detailsId} hidden={!open} className="border-t border-ds-border-subtle p-4 sm:p-5">
        {open ? (
          <OrderDetails
            order={order}
            tracking={
              tracking === null ? 'loading' : tracking.kind === 'failed' ? null : tracking.value
            }
            billing={
              <OrderBilling
                state={billingState}
                orderNumber={order.number}
                invoice={lastInvoice}
                loading={wantsInvoices && invoices === null}
              />
            }
            reorder={<Reorder order={order} token={token} onUnauthorized={onUnauthorized} />}
          />
        ) : null}
      </div>
    </article>
  );
}

const ACTION_CLASS =
  'inline-flex items-center gap-1.5 rounded-xs text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';

/** Legacy `InvoiceActionsBadge`. */
function InvoiceActionBadge({
  action,
  number,
}: {
  readonly action: InvoiceAction;
  readonly number: string;
}) {
  switch (action.kind) {
    case 'awaiting_payment':
      return (
        <span className="inline-flex items-center gap-1.5 text-sm text-ds-text-secondary">
          <Icon name="loader" size={16} />
          {action.label}
        </span>
      );
    case 'payment_not_received':
    case 'in_process':
      return <span className="text-sm text-ds-text-secondary">{action.label}</span>;
    case 'download':
      return (
        <button
          type="button"
          onClick={() => downloadInvoiceZip(action.record, `factura_${number}`)}
          className={cx(ACTION_CLASS, 'text-ds-link hover:underline')}
        >
          <Icon name="file-text" size={16} />
          {action.label}
        </button>
      );
    case 'request':
      return (
        <a href={action.href} className={cx(ACTION_CLASS, 'text-ds-link hover:underline')}>
          <Icon name="receipt" size={16} />
          {action.label}
        </a>
      );
    case 'contact':
      return (
        <a
          href={action.href}
          target="_blank"
          rel="noopener noreferrer"
          className={cx(ACTION_CLASS, 'text-ds-link hover:underline')}
        >
          {action.label}
        </a>
      );
  }
}
