'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type {
  BillingRecord,
  RegimenOption,
  UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { regimenesFor, usosCfdiFor, type PersonType } from '@/modules/billing/domain/billing';
import {
  BILLING_FORM_PATH,
  billingCallbackPath,
  billingToValues,
  blacklistedRfcMessage,
  emptyBillingValues,
  nameLabel,
  POSTCODE_DIGITS,
  RFC_MAX_LENGTH,
  sanitizePostcode,
  sanitizeRfc,
  submitLabel,
  toBillingInput,
  validateBillingForm,
  type BillingField,
  type BillingFormErrors,
  type BillingFormValues,
} from '@/modules/billing/domain/billing-form';
import {
  getBillingCatalogsAction,
  listBillingDataAction,
  saveBillingDataAction,
} from '@/modules/billing/ui/billing-actions';
import { useAccountProfile } from '@/modules/account/ui/account-profile';
import { redirectBrowser } from '@/modules/account/ui/browser-redirect';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import { authHref } from '@/modules/customer/domain/auth-forms';
import { FormError } from '@/modules/customer/ui/form-error';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';

const LOAD_ERROR = 'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.';
const SAVE_ERROR = 'No pudimos guardar los datos de facturación. Inténtalo de nuevo.';

/** A token Magento rejects: drop it and sign in again, coming back to this form. */
function dropSession(returnPath: string): void {
  browserCartStorage.clearSigninToken();
  redirectBrowser(authHref('/sign-in', returnPath));
}

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'ready';
      readonly regimenes: readonly RegimenOption[];
      readonly usosCfdi: readonly UsoCfdiOption[];
      readonly initial: BillingFormValues;
    };

interface BillingFormProps {
  /** The `entity_id` being edited; a new record when missing. */
  readonly entityId?: number | undefined;
  /** Raw `callbackUrl` query value; only a same-site path is followed. */
  readonly callbackUrl: string | null;
}

/**
 * Legacy `NewBillingAddressPage` + `InformationBillingForm`
 * (`/my-account/billing-address/:id?`). An edit reads the record by
 * `entity_id` from `customerBillingData` (the legacy looked the id up in the
 * shipping addresses). After saving it goes to the `callbackUrl` when it is a
 * path on this site, else to the address book.
 */
export function BillingForm({ entityId, callbackUrl }: BillingFormProps) {
  const { token } = useAccountProfile();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const editing = entityId !== undefined;
  const basePath = editing ? `${BILLING_FORM_PATH}/${entityId}` : BILLING_FORM_PATH;
  const returnPath = callbackUrl
    ? `${basePath}?callbackUrl=${encodeURIComponent(callbackUrl)}`
    : basePath;

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [catalogs, list] = await Promise.all([
          getBillingCatalogsAction({ token }),
          entityId === undefined ? Promise.resolve(null) : listBillingDataAction({ token }),
        ]);
        if (cancelled) return;
        if (list?.status === 'not_authorized') {
          dropSession(returnPath);
          return;
        }
        if (catalogs.status !== 'ok' || (list && list.status !== 'ok')) {
          setState({ kind: 'error' });
          return;
        }
        const original: BillingRecord | null =
          list?.status === 'ok'
            ? (list.records.find((entry) => entry.id === entityId) ?? null)
            : null;
        if (entityId !== undefined && !original) {
          setState({ kind: 'not_found' });
          return;
        }
        setState({
          kind: 'ready',
          regimenes: catalogs.regimenes,
          usosCfdi: catalogs.usosCfdi,
          initial: original ? billingToValues(original) : emptyBillingValues(),
        });
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, entityId, returnPath]);

  const content = (() => {
    switch (state.kind) {
      case 'loading':
        return (
          <p role="status" className="py-16 text-center text-ds-text-secondary">
            Cargando…
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="py-16 text-center text-ds-text-error">
            {LOAD_ERROR}
          </p>
        );
      case 'not_found':
        return (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-ds-text">No encontramos estos datos de facturación.</p>
            <a
              href={billingCallbackPath(null)}
              className="rounded-xs font-semibold text-ds-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
            >
              Volver a mis direcciones
            </a>
          </div>
        );
      case 'ready':
        return (
          <BillingFormBody
            token={token}
            entityId={entityId}
            callbackPath={billingCallbackPath(callbackUrl)}
            regimenes={state.regimenes}
            usosCfdi={state.usosCfdi}
            initial={state.initial}
            onUnauthorized={() => dropSession(returnPath)}
          />
        );
    }
  })();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold text-ds-text">Agregar o editar datos de facturación</h1>
      <div className="flex flex-col gap-3 text-sm text-ds-text-secondary">
        <p>
          Derivado de disposiciones fiscales, para la emisión de CFDI versión 4.0 solicitamos
          amablemente confirmar sus datos fiscales conforme a su{' '}
          <span className="underline">Constancia de Situación Fiscal</span> para generar sus
          facturas cuando usted lo solicite.
        </p>
        <p>
          Adicionalmente el SAT ha publicado que es una práctica indebida “Negar la factura
          argumentando que no se solicitó en el momento de la transacción. Se puede emitir con
          posterioridad, mientras sea en el mismo año en que se realizó la operación”, por lo que
          Chupaprecios se verá imposibilitado a emitir facturas de años anteriores. Lo anterior se
          vuelve obligatorio por disposiciones emitidas por el Servicio de Administración Tributaria
          (SAT), por lo que agradeceremos verificar los datos señalados anteriormente.
        </p>
      </div>
      {content}
    </div>
  );
}

interface BodyProps {
  readonly token: string;
  readonly entityId: number | undefined;
  readonly callbackPath: string;
  readonly regimenes: readonly RegimenOption[];
  readonly usosCfdi: readonly UsoCfdiOption[];
  readonly initial: BillingFormValues;
  onUnauthorized(): void;
}

function BillingFormBody({
  token,
  entityId,
  callbackPath,
  regimenes,
  usosCfdi,
  initial,
  onUnauthorized,
}: BodyProps) {
  const [values, setValues] = useState<BillingFormValues>(initial);
  const [errors, setErrors] = useState<BillingFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const personType = values.personType;
  const regimenOptions = regimenesFor(regimenes, personType);
  const cfdiOptions = usosCfdiFor(usosCfdi, personType);

  function patch(change: Partial<BillingFormValues>, fields: readonly BillingField[]): void {
    setValues((current) => ({ ...current, ...change }));
    setErrors((current) => {
      if (!fields.some((field) => field in current)) return current;
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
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
    if (submitting) return;
    const next = validateBillingForm(values);
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const data = toBillingInput(values);
      const result = await saveBillingDataAction({ token, id: entityId ?? null, data });
      switch (result.status) {
        case 'saved':
          redirectBrowser(callbackPath);
          return;
        case 'not_authorized':
          onUnauthorized();
          return;
        case 'rfc_blacklisted':
          setFormError(blacklistedRfcMessage(data.rfc));
          return;
        case 'invalid_fiscal_data':
          setFormError(result.message);
          return;
        default:
          setFormError(SAVE_ERROR);
      }
    } catch {
      setFormError(SAVE_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <p className="text-sm text-ds-text-secondary">*Este campo es obligatorio</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label={required('Tipo de persona')}
          aria-required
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
        <Input
          label={required('RFC')}
          aria-required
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
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={POSTCODE_DIGITS}
          value={values.postcode}
          onChange={(event) =>
            patch({ postcode: sanitizePostcode(event.target.value) }, ['postcode'])
          }
          error={errors.postcode}
        />
        <Input
          label={required(nameLabel(personType))}
          aria-required
          disabled={personType === ''}
          value={values.name}
          onChange={(event) => patch({ name: event.target.value }, ['name'])}
          error={errors.name}
        />
        <Select
          label={required('Régimen fiscal')}
          aria-required
          disabled={personType === ''}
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
          disabled={values.regimenFiscal === ''}
          value={values.usoCfdi}
          onChange={(event) => patch({ usoCfdi: event.target.value }, ['usoCfdi'])}
          error={errors.usoCfdi}
        >
          <option value="">
            {values.regimenFiscal === ''
              ? 'Selecciona un uso de Regimen'
              : 'Selecciona un uso de CFDI'}
          </option>
          {values.regimenFiscal === ''
            ? null
            : cfdiOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
        </Select>
      </div>
      <FormError message={formError} />
      <div className="flex flex-wrap gap-3">
        <Button href={callbackPath} variant="tertiary" nativeAnchor>
          Cancelar
        </Button>
        <Button type="submit" loading={submitting}>
          {submitLabel({ editing: entityId !== undefined, callbackPath })}
        </Button>
      </div>
    </form>
  );
}

function toPersonType(value: string): PersonType | '' {
  return value === 'moral' || value === 'fisica' ? value : '';
}

/** Label with the legacy red required marker. */
function required(label: string): ReactNode {
  return (
    <>
      {label}
      <span aria-hidden="true" className="ml-0.5 text-ds-text-error">
        *
      </span>
    </>
  );
}
