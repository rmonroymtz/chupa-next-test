'use client';

import { useState, type FormEvent } from 'react';
import type { RegimenOption, UsoCfdiOption } from '@/modules/billing/application/ports';
import {
  regimenesFor,
  usosCfdiFor,
  PERSON_TYPES,
  type PersonType,
} from '@/modules/billing/domain/billing';
import {
  emptyBillingValues,
  nameLabel,
  POSTCODE_DIGITS,
  REQUIRED,
  RFC_MAX_LENGTH,
  sanitizePostcode,
  sanitizeRfc,
  validateBillingForm,
  type BillingFormErrors,
  type BillingFormValues,
} from '@/modules/billing/domain/billing-form';
import {
  FISCAL_VALIDATION_ERROR,
  isGuestEmail,
  PRIVACY_URL,
  TERMS_URL,
  type SavedFiscalData,
} from '@/modules/invoice/domain/guest-invoice';
import {
  CFDI_NOT_ALLOWED_ERROR,
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHODS,
  type PaymentMethod,
} from '@/modules/invoice/domain/invoice';
import { validateGuestFiscalDataAction } from '@/modules/invoice/ui/guest/guest-invoice-actions';
import { INVALID_EMAIL, required } from '@/modules/invoice/ui/guest/guest-lookup-form.client';
import { PANEL } from '@/modules/invoice/ui/guest/guest-panels.client';
import { FormError } from '@/modules/customer/ui/form-error';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';

/** What the guest typed: the billing form values plus the email and the forma de pago. */
export interface GuestFiscalValues extends BillingFormValues {
  readonly email: string;
  readonly formaPago: PaymentMethod;
}

type Errors = BillingFormErrors & { email?: string };

const toPaymentMethod = (value: string): PaymentMethod =>
  PAYMENT_METHODS.find((method) => method.value === value)?.value ?? DEFAULT_PAYMENT_METHOD;

const toPersonType = (value: string): PersonType | '' =>
  PERSON_TYPES.find((type) => type === value) ?? '';

/** The form's first values: what the guest typed before, else what this email used last time. */
export function initialFiscalValues({
  draft,
  saved,
  email,
}: {
  readonly draft: GuestFiscalValues | null;
  readonly saved: SavedFiscalData | null;
  readonly email: string;
}): GuestFiscalValues {
  if (draft) return draft;
  if (!saved) return { ...emptyBillingValues(), email, formaPago: DEFAULT_PAYMENT_METHOD };
  return {
    personType: saved.personType,
    rfc: sanitizeRfc(saved.rfc),
    postcode: sanitizePostcode(saved.postcode),
    name: saved.razonSocial,
    regimenFiscal: saved.regimenFiscal,
    usoCfdi: saved.usoCfdi,
    // Not part of the saved data: the address the invoice belongs to placed the order.
    email,
    formaPago: toPaymentMethod(saved.formaPago),
  };
}

interface GuestFiscalFormProps {
  /** Null while no order is looked up: the form shows, locked. */
  readonly order: { readonly number: string; readonly email: string } | null;
  /** No order, an order without an access token or a verdict other than ELIGIBLE. */
  readonly disabled: boolean;
  readonly initial: GuestFiscalValues;
  readonly regimenes: readonly RegimenOption[];
  readonly usosCfdi: readonly UsoCfdiOption[];
  onValidated(values: GuestFiscalValues): void;
}

/**
 * Legacy `GuestFiscalDataForm`: the billing form rules (RFC, postal code,
 * person type cascade) plus the email and the forma de pago, checked against
 * the SAT by `validateGuestFiscalData` before the detail step.
 */
export function GuestFiscalForm({
  order,
  disabled,
  initial,
  regimenes,
  usosCfdi,
  onValidated,
}: GuestFiscalFormProps) {
  const [values, setValues] = useState<GuestFiscalValues>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [cfdiError, setCfdiError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);

  const personType = values.personType;
  const regimenOptions = regimenesFor(regimenes, personType);
  const cfdiOptions = values.regimenFiscal === '' ? [] : usosCfdiFor(usosCfdi, personType);

  function patch(change: Partial<GuestFiscalValues>, fields: readonly (keyof Errors)[]): void {
    setValues((current) => ({ ...current, ...change }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    setCfdiError(null);
  }

  /** A new person type clears the regimen and the uso de CFDI (legacy `formValueChange`). */
  function changePersonType(next: PersonType | ''): void {
    if (next === values.personType) return;
    patch({ personType: next, regimenFiscal: '', usoCfdi: '' }, [
      'personType',
      'regimenFiscal',
      'usoCfdi',
    ]);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    // Disabled inputs are only a hint: the lock is checked again here (legacy).
    if (validating || disabled || !order) return;
    const next: Errors = validateBillingForm(values);
    const email = values.email.trim();
    if (email === '') next.email = REQUIRED;
    else if (!isGuestEmail(email)) next.email = INVALID_EMAIL;
    setErrors(next);
    setValidationError(null);
    setCfdiError(null);
    if (Object.keys(next).length > 0) return;

    setValidating(true);
    try {
      const result = await validateGuestFiscalDataAction({
        orderNumber: order.number,
        email: order.email,
        rfc: values.rfc.trim(),
        name: values.name.trim(),
        postcode: values.postcode.trim(),
        regimenFiscal: values.regimenFiscal,
        usoCfdi: values.usoCfdi,
      });
      switch (result.status) {
        case 'valid':
          onValidated({ ...values, email });
          return;
        case 'invalid':
          setValidationError(result.message);
          return;
        case 'cfdi_not_allowed':
          setCfdiError(CFDI_NOT_ALLOWED_ERROR);
          return;
        default:
          setValidationError(FISCAL_VALIDATION_ERROR);
      }
    } catch {
      setValidationError(FISCAL_VALIDATION_ERROR);
    } finally {
      setValidating(false);
    }
  }

  return (
    <section className={PANEL} aria-label="Datos de facturación">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ds-text-secondary">*Este campo es obligatorio</p>
        <h3 className="font-semibold text-ds-text">Datos personales</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={required('RFC')}
            aria-required
            disabled={disabled}
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={RFC_MAX_LENGTH}
            value={values.rfc}
            onChange={(event) => patch({ rfc: sanitizeRfc(event.target.value) }, ['rfc'])}
            error={errors.rfc}
          />
          <Input
            label={required('Código postal')}
            aria-required
            disabled={disabled}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={POSTCODE_DIGITS}
            value={values.postcode}
            onChange={(event) =>
              patch({ postcode: sanitizePostcode(event.target.value) }, ['postcode'])
            }
            error={errors.postcode}
          />
          <Select
            label={required('Persona')}
            aria-required
            disabled={disabled}
            value={values.personType}
            onChange={(event) => changePersonType(toPersonType(event.target.value))}
            error={errors.personType}
          >
            <option value="" disabled>
              Selecciona
            </option>
            <option value="moral">Moral</option>
            <option value="fisica">Fisica</option>
          </Select>
        </div>
        <Input
          label={required(nameLabel(personType))}
          aria-required
          disabled={disabled || personType === ''}
          maxLength={255}
          value={values.name}
          onChange={(event) => patch({ name: event.target.value }, ['name'])}
          error={errors.name}
        />
        <Input
          label={required('Email')}
          aria-required
          type="email"
          disabled={disabled}
          autoComplete="email"
          maxLength={254}
          value={values.email}
          onChange={(event) => patch({ email: event.target.value }, ['email'])}
          error={errors.email}
        />
        <h3 className="font-semibold text-ds-text">Datos fiscales</h3>
        <Select
          label={required('Régimen fiscal')}
          aria-required
          disabled={disabled || personType === ''}
          value={values.regimenFiscal}
          onChange={(event) => patch({ regimenFiscal: event.target.value }, ['regimenFiscal'])}
          error={errors.regimenFiscal}
        >
          <option value="">
            {personType === '' ? 'Selecciona un tipo de persona' : 'Selecciona un regimen'}
          </option>
          {regimenOptions.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          label={required('Uso de CFDI')}
          aria-required
          disabled={disabled || values.regimenFiscal === ''}
          value={values.usoCfdi}
          onChange={(event) => patch({ usoCfdi: event.target.value }, ['usoCfdi'])}
          error={errors.usoCfdi ?? cfdiError ?? undefined}
        >
          <option value="">
            {values.regimenFiscal === ''
              ? 'Selecciona un uso de Regimen'
              : 'Selecciona un uso de CFDI'}
          </option>
          {cfdiOptions.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          label={required('Forma de pago')}
          aria-required
          disabled={disabled}
          value={values.formaPago}
          onChange={(event) => patch({ formaPago: toPaymentMethod(event.target.value) }, [])}
        >
          {PAYMENT_METHODS.map((method) => (
            <option key={method.value} value={method.value}>
              {method.label}
            </option>
          ))}
        </Select>
        <p className="text-sm text-ds-text-secondary">
          Al continuar estás aceptando nuestros{' '}
          <a
            className="font-semibold text-ds-link hover:underline"
            href={TERMS_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            Términos, condiciones
          </a>{' '}
          y{' '}
          <a
            className="font-semibold text-ds-link hover:underline"
            href={PRIVACY_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            Aviso de privacidad
          </a>
          .
        </p>
        <FormError message={validationError} />
        <div className="flex justify-end">
          <Button type="submit" disabled={disabled} loading={validating}>
            Continuar
          </Button>
        </div>
      </form>
    </section>
  );
}
