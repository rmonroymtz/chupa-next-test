'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { REQUIRED } from '@/modules/billing/domain/billing-form';
import type { GuestLookupResult } from '@/modules/invoice/application/guest-invoice-service';
import {
  blockedOrderMessage,
  isGuestEmail,
  isGuestOrderNumber,
  orderNotFoundMessage,
} from '@/modules/invoice/domain/guest-invoice';
import { lookupGuestOrderAction } from '@/modules/invoice/ui/guest/guest-invoice-actions';
import { PANEL, PANEL_TITLE } from '@/modules/invoice/ui/guest/guest-panels.client';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export const INVALID_EMAIL =
  'Introduce una dirección de correo electrónico válida (ej., usuario@ejemplo.com).';
export const LOOKUP_ERROR = 'No pudimos buscar tu orden. Inténtalo de nuevo.';

export interface LookupDraft {
  readonly orderNumber: string;
  readonly email: string;
}

interface LookupFormProps {
  readonly initial: LookupDraft | null;
  /** The verdict of the order on screen: cancelled or pending payment orders get a line here. */
  readonly accessStatus: string | null;
  /** A new search starts: the previous order, its fiscal data and result are dropped. */
  onSearchStart(): void;
  onResult(result: GuestLookupResult, draft: LookupDraft): void;
}

type Errors = { -readonly [Field in keyof LookupDraft]?: string | undefined };

/** Legacy `OrderLookupForm`: "Orden de compra" + "Email" → "Buscar Ticket". */
export function GuestLookupForm({
  initial,
  accessStatus,
  onSearchStart,
  onResult,
}: LookupFormProps) {
  const [values, setValues] = useState<LookupDraft>(initial ?? { orderNumber: '', email: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  function validate(draft: LookupDraft): Errors {
    const next: Errors = {};
    if (draft.orderNumber === '') next.orderNumber = REQUIRED;
    if (draft.email === '') next.email = REQUIRED;
    else if (!isGuestEmail(draft.email)) next.email = INVALID_EMAIL;
    return next;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (searching) return;
    const draft = { orderNumber: values.orderNumber.trim(), email: values.email.trim() };
    const next = validate(draft);
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLookupError(null);
    onSearchStart();
    // A number that cannot be an increment id names no order: no need to ask Magento.
    if (!isGuestOrderNumber(draft.orderNumber)) {
      setLookupError(orderNotFoundMessage(draft.orderNumber));
      onResult({ status: 'not_found' }, draft);
      return;
    }
    setSearching(true);
    try {
      const result = await lookupGuestOrderAction(draft).catch(
        () => ({ status: 'failed' }) as const,
      );
      if (result.status === 'not_found') setLookupError(orderNotFoundMessage(draft.orderNumber));
      else if (result.status === 'failed') setLookupError(LOOKUP_ERROR);
      onResult(result, draft);
    } finally {
      setSearching(false);
    }
  }

  // A failed search wins over a verdict about an order (legacy precedence).
  const message = lookupError ?? blockedOrderMessage(accessStatus);

  return (
    <section className={PANEL} aria-labelledby="guest-lookup-title">
      <h2 id="guest-lookup-title" className={PANEL_TITLE}>
        Orden
      </h2>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ds-text-secondary">*Este campo es obligatorio</p>
        <Input
          label={required('Orden de compra')}
          aria-required
          autoComplete="off"
          maxLength={32}
          value={values.orderNumber}
          onChange={(event) => {
            setValues((current) => ({ ...current, orderNumber: event.target.value }));
            setErrors((current) => ({ ...current, orderNumber: undefined }));
          }}
          error={errors.orderNumber}
        />
        <Input
          label={required('Email')}
          aria-required
          type="email"
          autoComplete="email"
          maxLength={254}
          value={values.email}
          onChange={(event) => {
            setValues((current) => ({ ...current, email: event.target.value }));
            setErrors((current) => ({ ...current, email: undefined }));
          }}
          onBlur={() => {
            const email = values.email.trim();
            if (email !== '' && !isGuestEmail(email)) {
              setErrors((current) => ({ ...current, email: INVALID_EMAIL }));
            }
          }}
          error={errors.email}
        />
        {message ? (
          <p role="alert" className="text-sm text-ds-text-error">
            {message}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" loading={searching}>
            Buscar Ticket
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Label with the legacy red required marker. */
export function required(label: string): ReactNode {
  return (
    <>
      {label}
      <span aria-hidden="true" className="ml-0.5 text-ds-text-error">
        *
      </span>
    </>
  );
}
