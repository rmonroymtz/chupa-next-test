'use client';

import { useEffect, useState } from 'react';
import type { RegimenOption, UsoCfdiOption } from '@/modules/billing/application/ports';
import { catalogDisplay } from '@/modules/billing/domain/billing';
import {
  GUEST_SAT_CODE_ERROR,
  REQUEST_GUEST_INVOICE_ERROR,
  type GuestIssuedInvoice,
  type GuestOrder,
  type GuestOrderItem,
} from '@/modules/invoice/domain/guest-invoice';
import {
  estimatedDelivery,
  itemsWithoutSatCode,
  missingSatCodesMessage,
  PAYMENT_METHODS,
  type InvoiceIssuer,
} from '@/modules/invoice/domain/invoice';
import {
  guestInvoiceIssuerAction,
  requestGuestInvoiceAction,
  searchGuestSatCodesAction,
  updateGuestSatCodeAction,
} from '@/modules/invoice/ui/guest/guest-invoice-actions';
import type { GuestFiscalValues } from '@/modules/invoice/ui/guest/guest-fiscal-form.client';
import {
  CARD,
  IssuerCard,
  ProductTable,
  SECTION_LABEL,
} from '@/modules/invoice/ui/invoice-sections.client';
import { FormError } from '@/modules/customer/ui/form-error';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

interface GuestInvoiceDetailProps {
  readonly order: GuestOrder;
  /** The email of the lookup: with the order number, the proof of access Magento checks. */
  readonly email: string;
  readonly fiscal: GuestFiscalValues;
  readonly regimenes: readonly RegimenOption[];
  readonly usosCfdi: readonly UsoCfdiOption[];
  onItemsChange(items: readonly GuestOrderItem[]): void;
  onEdit(): void;
  onRequested(invoice: GuestIssuedInvoice): void;
}

const searchSatCodes = (query: string) => searchGuestSatCodesAction({ query });

/**
 * Legacy `GuestInvoiceDetail`: issuer, the validated fiscal data (read only,
 * "Editar datos fiscales" goes back), the order lines with their SAT codes and
 * "Generar factura" (`requestGuestInvoice`).
 */
export function GuestInvoiceDetail({
  order,
  email,
  fiscal,
  regimenes,
  usosCfdi,
  onItemsChange,
  onEdit,
  onRequested,
}: GuestInvoiceDetailProps) {
  const [issuer, setIssuer] = useState<InvoiceIssuer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatingSat, setUpdatingSat] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const items = order.items;

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void guestInvoiceIssuerAction()
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (!cancelled && result.status === 'ok') setIssuer(result.issuer);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function changeSatCode(sku: string, code: string): Promise<boolean> {
    setUpdatingSat(true);
    setError(null);
    try {
      const result = await updateGuestSatCodeAction({
        orderNumber: order.number,
        email,
        sku,
        code,
      });
      if (result.status === 'ok') {
        // The guest order is not re-read: the confirmed code is written onto its line (legacy).
        onItemsChange(
          items.map((item) =>
            item.sku === result.sku
              ? {
                  ...item,
                  selectedSatCode: result.code,
                  selectedSatDescription: result.description,
                }
              : item,
          ),
        );
        return true;
      }
      setError(result.status === 'rejected' ? result.message : GUEST_SAT_CODE_ERROR);
      return false;
    } catch {
      setError(GUEST_SAT_CODE_ERROR);
      return false;
    } finally {
      setUpdatingSat(false);
    }
  }

  async function submit(): Promise<void> {
    if (submitting) return;
    setError(null);
    const missing = itemsWithoutSatCode(items).length;
    if (missing > 0) {
      setError(missingSatCodesMessage(missing));
      return;
    }
    setSubmitting(true);
    try {
      const result = await requestGuestInvoiceAction({
        orderNumber: order.number,
        email,
        rfc: fiscal.rfc.trim(),
        razonSocial: fiscal.name.trim(),
        postcode: fiscal.postcode.trim(),
        regimenFiscal: fiscal.regimenFiscal,
        usoCfdi: fiscal.usoCfdi,
        formaPago: fiscal.formaPago,
      });
      if (result.status === 'requested') {
        onRequested(result.invoice);
        return;
      }
      setError(result.status === 'rejected' ? result.message : REQUEST_GUEST_INVOICE_ERROR);
    } catch {
      setError(REQUEST_GUEST_INVOICE_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  const paymentLabel =
    PAYMENT_METHODS.find((method) => method.value === fiscal.formaPago)?.label ?? fiscal.formaPago;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-ds-surface-subtle px-5 py-3">
        <span className="font-bold text-ds-text">{order.number}</span>
        <span className="text-sm font-semibold text-ds-text-secondary">
          ENTREGA ESTIMADA: {estimatedDelivery(order.orderDate)}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <IssuerCard issuer={issuer} />
        <section className={CARD} aria-labelledby="guest-receptor-title">
          <h2 id="guest-receptor-title" className={SECTION_LABEL}>
            RECEPTOR
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="RFC" value={fiscal.rfc} readOnly />
            <Input label="Código postal" value={fiscal.postcode} readOnly />
          </div>
          <Input label="Nombre / Razón social" value={fiscal.name} readOnly />
          <Input label="Email" value={fiscal.email || email} readOnly />
          <Input
            label="Régimen fiscal"
            value={catalogDisplay(fiscal.regimenFiscal, regimenes)}
            readOnly
          />
          <Input label="Uso de CFDI" value={catalogDisplay(fiscal.usoCfdi, usosCfdi)} readOnly />
          <Input label="Forma de pago" value={paymentLabel} readOnly />
          <div>
            <Button variant="secondary" onClick={onEdit}>
              Editar datos fiscales
            </Button>
          </div>
        </section>
      </div>
      <h2 className={SECTION_LABEL}>DETALLE DE LA ORDEN</h2>
      {items.length > 0 ? (
        <ProductTable
          search={searchSatCodes}
          items={items}
          updating={updatingSat}
          totalLabel="Precio"
          onChange={changeSatCode}
        />
      ) : (
        <p className="text-ds-text-secondary">No hay productos disponibles</p>
      )}
      <div className="flex flex-col items-end gap-3">
        <FormError message={error} />
        <Button onClick={() => void submit()} loading={submitting} disabled={updatingSat}>
          Generar factura
        </Button>
      </div>
    </div>
  );
}
