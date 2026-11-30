'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type {
  BillingRecord,
  RegimenOption,
  UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { regimenesFor } from '@/modules/billing/domain/billing';
import { REQUIRED } from '@/modules/billing/domain/billing-form';
import type { LoadRequestResult } from '@/modules/invoice/application/invoice-service';
import {
  addRfcHref,
  CFDI_NOT_ALLOWED_ERROR,
  cfdiOptionsFor,
  DEFAULT_PAYMENT_METHOD,
  editRfcHref,
  estimatedDelivery,
  formatAmount,
  initialBillingId,
  invoiceProcessingPath,
  invoiceReadyPath,
  itemsWithoutSatCode,
  missingSatCodesMessage,
  PAYMENT_METHODS,
  requestInvoicePath,
  satOptions,
  type InvoiceIssuer,
  type InvoiceItem,
  type PaymentMethod,
} from '@/modules/invoice/domain/invoice';
import {
  loadInvoiceRequestAction,
  requestInvoiceAction,
  updateSatCodeAction,
} from '@/modules/invoice/ui/invoice-actions';
import { SatAutocomplete } from '@/modules/invoice/ui/sat-autocomplete.client';
import { useAccountProfile } from '@/modules/account/ui/account-profile';
import { redirectBrowser } from '@/modules/account/ui/browser-redirect';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import { authHref } from '@/modules/customer/domain/auth-forms';
import { FormError } from '@/modules/customer/ui/form-error';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';

const LOAD_ERROR = 'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.';
const SUBMIT_ERROR = 'No pudimos generar tu factura. Inténtalo de nuevo.';
const SAT_UPDATE_ERROR = 'No pudimos actualizar la clave SAT. Inténtalo de nuevo.';
const CUSTOM_SAT = '__custom__';
const CARD = 'flex flex-col gap-3 rounded-lg border border-ds-border-subtle bg-ds-surface p-5';
const SECTION_LABEL = 'text-sm font-bold tracking-wide text-ds-text-secondary';
const LINK_BUTTON =
  'inline-flex h-10 items-center rounded-pill border border-ds-link px-5 text-sm font-semibold text-ds-link hover:bg-ds-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';

type Loaded = Extract<LoadRequestResult, { status: 'ok' }>;
type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'ready'; readonly data: Loaded };

interface RequestInvoiceProps {
  readonly incrementId: string;
  /** Raw `?entity_id=`: the fiscal data record to preselect. */
  readonly entityId: string | null;
}

/**
 * Legacy `RequestInvoicePage` (`/my-account/request-invoice/:id`): issuer,
 * receiver (saved fiscal data), the order lines with their SAT codes and
 * "Generar factura". An order already stamped, or one Magento refuses to
 * invoice, goes to the ready or processing page instead.
 */
export function RequestInvoice({ incrementId, entityId }: RequestInvoiceProps) {
  const { token } = useAccountProfile();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const returnPath =
    requestInvoicePath(incrementId) +
    (entityId ? `?entity_id=${encodeURIComponent(entityId)}` : '');

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void loadInvoiceRequestAction({ token, incrementId })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        switch (result.status) {
          case 'ok':
            setState({ kind: 'ready', data: result });
            return;
          case 'redirect':
            redirectBrowser(
              result.to === 'ready'
                ? invoiceReadyPath(incrementId)
                : invoiceProcessingPath(incrementId),
            );
            return;
          case 'not_authorized':
            dropSession(returnPath);
            return;
          case 'not_found':
            setState({ kind: 'not_found' });
            return;
          default:
            setState({ kind: 'error' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, incrementId, returnPath]);

  switch (state.kind) {
    case 'loading':
      return (
        <p role="status" className="py-16 text-center text-ds-text-secondary">
          Cargando…
        </p>
      );
    case 'error':
    case 'not_found':
      return (
        <p role="alert" className="py-16 text-center text-ds-text-error">
          {LOAD_ERROR}
        </p>
      );
    case 'ready':
      return (
        <RequestInvoiceBody
          token={token}
          incrementId={incrementId}
          entityId={entityId}
          data={state.data}
          onUnauthorized={() => dropSession(returnPath)}
        />
      );
  }
}

/** A token Magento rejects: drop it and sign in again, coming back to this request. */
function dropSession(returnPath: string): void {
  browserCartStorage.clearSigninToken();
  redirectBrowser(authHref('/sign-in', returnPath));
}

interface BodyProps {
  readonly token: string;
  readonly incrementId: string;
  readonly entityId: string | null;
  readonly data: Loaded;
  onUnauthorized(): void;
}

/** Usos de CFDI the receiver may pick for a record and regimen code. */
function cfdiChoices(
  record: BillingRecord | undefined,
  regimenCode: string,
  regimenes: readonly RegimenOption[],
  usosCfdi: readonly UsoCfdiOption[],
): UsoCfdiOption[] {
  const personType = record?.personType ?? '';
  const regimen = regimenesFor(regimenes, personType).find((entry) => entry.code === regimenCode);
  return cfdiOptionsFor(usosCfdi, regimen, personType);
}

/** The record's own uso de CFDI when it is among the choices (legacy preselection). */
function initialCfdi(record: BillingRecord | undefined, regimenCode: string, data: Loaded): string {
  const usoCfdi = record?.usoCfdi ?? '';
  return cfdiChoices(record, regimenCode, data.regimenes, data.usosCfdi).some(
    (option) => option.code === usoCfdi,
  )
    ? usoCfdi
    : '';
}

function RequestInvoiceBody({ token, incrementId, entityId, data, onUnauthorized }: BodyProps) {
  const records = data.records;
  const [billingId, setBillingId] = useState<number | null>(() =>
    initialBillingId(records, entityId),
  );
  const selected = records.find((entry) => entry.id === billingId);
  const [regimen, setRegimen] = useState(() => selected?.regimenFiscal ?? '');
  const [cfdi, setCfdi] = useState(() =>
    initialCfdi(selected, selected?.regimenFiscal ?? '', data),
  );
  const [payment, setPayment] = useState<PaymentMethod>(DEFAULT_PAYMENT_METHOD);
  const [items, setItems] = useState<readonly InvoiceItem[]>(data.order.items);
  const [regimenError, setRegimenError] = useState<string | null>(null);
  const [cfdiError, setCfdiError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [satError, setSatError] = useState<string | null>(null);
  const [updatingSat, setUpdatingSat] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const regimenOptions = regimenesFor(data.regimenes, selected?.personType ?? '');
  const cfdiOptions = cfdiChoices(selected, regimen, data.regimenes, data.usosCfdi);

  function clearErrors(): void {
    setRegimenError(null);
    setCfdiError(null);
    setFormError(null);
  }

  function changeRecord(id: number): void {
    const next = records.find((entry) => entry.id === id);
    setBillingId(id);
    setRegimen(next?.regimenFiscal ?? '');
    setCfdi(initialCfdi(next, next?.regimenFiscal ?? '', data));
    clearErrors();
  }

  function changeRegimen(code: string): void {
    setRegimen(code);
    if (!cfdiChoices(selected, code, data.regimenes, data.usosCfdi).some((o) => o.code === cfdi)) {
      setCfdi('');
    }
    clearErrors();
  }

  async function changeSatCode(sku: string, code: string): Promise<boolean> {
    setUpdatingSat(true);
    setSatError(null);
    try {
      const result = await updateSatCodeAction({ token, incrementId, sku, code });
      switch (result.status) {
        case 'ok':
          setItems(result.items);
          return true;
        case 'not_authorized':
          onUnauthorized();
          return false;
        case 'rejected':
          setSatError(result.message.trim() || SAT_UPDATE_ERROR);
          return false;
        default:
          setSatError(SAT_UPDATE_ERROR);
          return false;
      }
    } catch {
      setSatError(SAT_UPDATE_ERROR);
      return false;
    } finally {
      setUpdatingSat(false);
    }
  }

  async function submit(): Promise<void> {
    if (submitting || !selected) return;
    clearErrors();
    const missing = itemsWithoutSatCode(items).length;
    if (missing > 0) {
      setFormError(missingSatCodesMessage(missing));
      return;
    }
    if (regimen === '') {
      setRegimenError(REQUIRED);
      return;
    }
    if (cfdi === '') {
      setCfdiError(REQUIRED);
      return;
    }
    setSubmitting(true);
    try {
      const result = await requestInvoiceAction({
        token,
        incrementId,
        billingDataId: selected.id,
        regimenFiscal: regimen,
        usoCfdi: cfdi,
        formaPago: payment,
      });
      switch (result.status) {
        case 'ready':
          redirectBrowser(invoiceReadyPath(incrementId));
          return;
        case 'processing':
          redirectBrowser(invoiceProcessingPath(incrementId));
          return;
        case 'invalid_fiscal_data':
          setRegimenError(result.message);
          return;
        case 'cfdi_not_allowed':
          setCfdiError(CFDI_NOT_ALLOWED_ERROR);
          return;
        case 'stamp_failed':
          setFormError(result.message);
          return;
        case 'not_authorized':
          onUnauthorized();
          return;
        default:
          setFormError(SUBMIT_ERROR);
      }
    } catch {
      setFormError(SUBMIT_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  const hasProducts = items.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-sm font-bold tracking-wide text-ds-text-secondary">GENERAR FACTURA</h1>
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-ds-surface-subtle px-5 py-3">
        <span className="font-bold text-ds-text">{incrementId}</span>
        <span className="text-sm font-semibold text-ds-text-secondary">
          ENTREGA ESTIMADA: {estimatedDelivery(data.order.orderDate)}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <IssuerCard issuer={data.issuer} />
        {selected ? (
          <section className={CARD} aria-labelledby="receptor-title">
            <h2 id="receptor-title" className={SECTION_LABEL}>
              RECEPTOR
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label={required('RFC')}
                aria-required
                value={String(selected.id)}
                onChange={(event) => changeRecord(Number(event.target.value))}
              >
                <option value="" disabled>
                  Seleccione un RFC
                </option>
                {records.map((entry) => (
                  <option key={entry.id} value={String(entry.id)}>
                    {entry.rfc}
                  </option>
                ))}
              </Select>
              <Input label={required('Código postal')} value={selected.postcode} readOnly />
            </div>
            <Select
              label={required('Régimen fiscal')}
              aria-required
              value={regimen}
              onChange={(event) => changeRegimen(event.target.value)}
              error={regimenError ?? undefined}
            >
              <option value="">Seleccione un régimen</option>
              {regimenOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              label={required('Uso de CFDI')}
              aria-required
              value={cfdi}
              onChange={(event) => {
                setCfdi(event.target.value);
                clearErrors();
              }}
              error={cfdiError ?? undefined}
            >
              <option value="">Seleccione un uso CFDI</option>
              {cfdiOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              label={required('Forma de pago')}
              aria-required
              value={payment}
              onChange={(event) => setPayment(toPaymentMethod(event.target.value))}
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap gap-3">
              <a href={addRfcHref(incrementId)} className={LINK_BUTTON}>
                Agregar RFC
              </a>
              <a href={editRfcHref(selected.id, incrementId)} className={LINK_BUTTON}>
                Editar RFC
              </a>
            </div>
          </section>
        ) : (
          <section className={CARD}>
            <p className="text-sm text-ds-text">
              Derivado disposiciones fiscales, para la emisión de CFDI versión 4.0 solicitamos
              amablemente confirmar sus datos fiscales conforme a su{' '}
              <b>
                <u>Constancia de Situación Fiscal</u>
              </b>{' '}
              para generar sus facturas cuando usted lo solicite.
            </p>
            <div>
              <a href={addRfcHref(incrementId)} className={LINK_BUTTON}>
                Agregar RFC
              </a>
            </div>
          </section>
        )}
      </div>
      <h2 className={SECTION_LABEL}>DETALLE DE LA ORDEN</h2>
      {hasProducts ? (
        <ProductTable
          token={token}
          items={items}
          updating={updatingSat}
          onChange={changeSatCode}
          onUnauthorized={onUnauthorized}
        />
      ) : (
        <p className="text-ds-text-secondary">No hay productos disponibles</p>
      )}
      <FormError message={satError} />
      {hasProducts ? (
        <div className="flex flex-col items-end gap-3">
          <FormError message={formError} />
          <Button
            onClick={() => void submit()}
            loading={submitting}
            disabled={!selected || updatingSat}
          >
            Generar factura
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function IssuerCard({ issuer }: { readonly issuer: InvoiceIssuer | null }) {
  if (!issuer) return <div />;
  return (
    <section className={`${CARD} sm:flex-row sm:items-start`} aria-labelledby="emisor-title">
      <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-md bg-ds-surface-subtle">
        {issuer.logoBase64 ? (
          // A base64 logo from Magento: next/image adds nothing for a data url.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`data:image/png;base64,${issuer.logoBase64}`}
            alt="Logo"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <span className="text-xs font-bold tracking-wide text-ds-text">CHUPAPRECIOS</span>
        )}
      </div>
      <div className="flex flex-col gap-1 text-sm text-ds-text">
        <h2 id="emisor-title" className={SECTION_LABEL}>
          EMISOR
        </h2>
        {issuer.name ? <p className="font-bold">{issuer.name}</p> : null}
        {issuer.rfc ? <p>{issuer.rfc}</p> : null}
        {issuer.address ? <p>{issuer.address}</p> : null}
        {issuer.city ? <p>{issuer.city}</p> : null}
        {issuer.lugarExpedicion ? <p>Lugar de Expedición: {issuer.lugarExpedicion}</p> : null}
        {issuer.regimenFiscal ? <p>Régimen Fiscal: {issuer.regimenFiscal}</p> : null}
      </div>
    </section>
  );
}

interface ProductTableProps {
  readonly token: string;
  readonly items: readonly InvoiceItem[];
  readonly updating: boolean;
  onChange(sku: string, code: string): Promise<boolean>;
  onUnauthorized(): void;
}

/** Lines start in search mode without suggestions or without a code (legacy `ProductTable`). */
const startsCustom = (item: InvoiceItem): boolean =>
  item.satSuggestions.length === 0 || item.selectedSatCode === '';

function ProductTable({ token, items, updating, onChange, onUnauthorized }: ProductTableProps) {
  const [custom, setCustom] = useState<Readonly<Record<string, boolean>>>(() =>
    Object.fromEntries(items.map((item) => [item.sku, startsCustom(item)])),
  );

  async function select(item: InvoiceItem, code: string, fromSearch: boolean): Promise<void> {
    const saved = await onChange(item.sku, code);
    // After a searched code is saved the line goes back to its list, now holding the code.
    if (saved && fromSearch) setCustom((current) => ({ ...current, [item.sku]: false }));
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-ds-border-subtle">
      <table className="w-full min-w-[640px] text-left text-sm text-ds-text">
        <thead className="bg-ds-surface-subtle text-ds-text-secondary">
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              Cant.
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Clave SAT
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Descripción SAT
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Descripción
            </th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const options = satOptions(item);
            const searching = custom[item.sku] ?? startsCustom(item);
            const selectedOption = options.find((option) => option.code === item.selectedSatCode);
            return (
              <tr key={item.id} className="border-t border-ds-border-subtle align-top">
                <td className="px-4 py-3">{item.quantity}</td>
                <td className="min-w-56 px-4 py-3">
                  <div className="flex flex-col gap-2">
                    {searching ? (
                      <>
                        <SatAutocomplete
                          token={token}
                          label={`Clave SAT de ${item.name}`}
                          initialValue=""
                          disabled={updating}
                          onSelect={(code) => void select(item, code, true)}
                          onUnauthorized={onUnauthorized}
                        />
                        <p className="text-xs text-ds-text-secondary">
                          Puedes ingresar un código SAT o buscarlo por texto
                        </p>
                      </>
                    ) : (
                      <select
                        aria-label={`Clave SAT de ${item.name}`}
                        disabled={updating}
                        value={item.selectedSatCode}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === CUSTOM_SAT) {
                            setCustom((current) => ({ ...current, [item.sku]: true }));
                          } else if (value !== '') {
                            void select(item, value, false);
                          }
                        }}
                        className="h-10 w-full cursor-pointer rounded-md border border-ds-border bg-ds-surface px-3 text-sm text-ds-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus disabled:bg-ds-surface-subtle"
                      >
                        <option value="">Seleccionar</option>
                        <option value={CUSTOM_SAT}>+ Agregar nueva clave SAT</option>
                        {options.map((option) => (
                          <option key={option.code} value={option.code}>
                            {option.code}
                          </option>
                        ))}
                      </select>
                    )}
                    <Checkbox
                      label="Otra clave SAT"
                      checked={searching}
                      disabled={item.selectedSatCode === ''}
                      onChange={(event) =>
                        setCustom((current) => ({ ...current, [item.sku]: event.target.checked }))
                      }
                    />
                  </div>
                </td>
                <td className="px-4 py-3">{selectedOption ? selectedOption.description : '-'}</td>
                <td className="px-4 py-3">{item.name}</td>
                <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                  {formatAmount(item.rowTotal)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function toPaymentMethod(value: string): PaymentMethod {
  return PAYMENT_METHODS.find((method) => method.value === value)?.value ?? DEFAULT_PAYMENT_METHOD;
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
