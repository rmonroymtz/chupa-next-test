'use client';

import { useEffect, useState } from 'react';
import type {
  BillingRecord,
  RegimenOption,
  UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { catalogDisplay, personTypeLabel } from '@/modules/billing/domain/billing';
import { ADDRESS_BOOK_PATH, BILLING_FORM_PATH } from '@/modules/billing/domain/billing-form';
import {
  deleteBillingDataAction,
  getBillingCatalogsAction,
  listBillingDataAction,
} from '@/modules/billing/ui/billing-actions';
import { useAccountProfile } from '@/modules/account/ui/account-profile';
import { redirectBrowser } from '@/modules/account/ui/browser-redirect';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import { authHref } from '@/modules/customer/domain/auth-forms';
import { Button } from '@/shared/ui/button';
import { cx } from '@/shared/ui/class-names';

const LOAD_ERROR = 'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.';
const DELETE_ERROR = 'No pudimos eliminar los datos de facturación. Inténtalo de nuevo.';
const SAT_CONSTANCIA_URL =
  'https://www.sat.gob.mx/aplicacion/login/43824/genera-tu-constancia-de-situacion-fiscal';
const editPath = (id: number): string =>
  `${BILLING_FORM_PATH}/${id}?callbackUrl=${encodeURIComponent(ADDRESS_BOOK_PATH)}`;

interface Catalogs {
  readonly regimenes: readonly RegimenOption[];
  readonly usosCfdi: readonly UsoCfdiOption[];
}

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly records: readonly BillingRecord[];
      readonly catalogs: Catalogs;
    };

/**
 * Legacy "DIRECCIONES DE FACTURACIÓN" of the address book (`BillingInformation`,
 * `CardInformation`): one card per `customerBillingData` record with its
 * catalog labels, an edit link and a delete that asks to confirm. The catalogs
 * only label the codes: without them the card shows the codes alone.
 */
export function BillingAddresses() {
  const { token } = useAccountProfile();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);

  function handleUnauthorized(): void {
    browserCartStorage.clearSigninToken();
    redirectBrowser(authHref('/sign-in', ADDRESS_BOOK_PATH));
  }

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listBillingDataAction({ token }).catch(() => ({ status: 'failed' }) as const),
      getBillingCatalogsAction({ token }).catch(() => ({ status: 'failed' }) as const),
    ]).then(([list, catalogs]) => {
      if (cancelled) return;
      if (list.status === 'not_authorized') {
        handleUnauthorized();
        return;
      }
      if (list.status !== 'ok') {
        setState({ kind: 'error' });
        return;
      }
      setState({
        kind: 'ready',
        records: list.records,
        catalogs:
          catalogs.status === 'ok'
            ? { regimenes: catalogs.regimenes, usosCfdi: catalogs.usosCfdi }
            : { regimenes: [], usosCfdi: [] },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function remove(record: BillingRecord): Promise<void> {
    setDeletingId(record.id);
    setDeleteFailed(false);
    try {
      const result = await deleteBillingDataAction({ token, id: record.id });
      if (result.status === 'not_authorized') {
        handleUnauthorized();
        return;
      }
      if (result.status === 'failed') {
        setDeleteFailed(true);
        return;
      }
      setConfirmingId(null);
      // Magento confirmed the delete: drop the card instead of reading the whole list again.
      setState((current) =>
        current.kind === 'ready'
          ? { ...current, records: current.records.filter((entry) => entry.id !== record.id) }
          : current,
      );
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-labelledby="billing-addresses-title" className="flex flex-col gap-4">
      <h2
        id="billing-addresses-title"
        className="text-sm font-bold tracking-wide text-ds-text-secondary"
      >
        DIRECCIONES DE FACTURACIÓN
      </h2>
      {state.kind === 'loading' ? (
        <p role="status" className="text-sm text-ds-text-secondary">
          Cargando…
        </p>
      ) : state.kind === 'error' ? (
        <p role="alert" className="text-sm text-ds-text-error">
          {LOAD_ERROR}
        </p>
      ) : (
        <>
          {deleteFailed ? (
            <p role="alert" className="text-sm text-ds-text-error">
              {DELETE_ERROR}
            </p>
          ) : null}
          {state.records.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {state.records.map((record) => (
                <BillingCard
                  key={record.id}
                  record={record}
                  catalogs={state.catalogs}
                  confirming={confirmingId === record.id}
                  deleting={deletingId === record.id}
                  onAskDelete={() => {
                    setDeleteFailed(false);
                    setConfirmingId(record.id);
                  }}
                  onCancelDelete={() => setConfirmingId(null)}
                  onDelete={() => void remove(record)}
                />
              ))}
            </ul>
          ) : (
            <p className="max-w-2xl text-sm text-ds-text-secondary">
              Derivado disposiciones fiscales, para la emisión de CFDI versión 4.0 solicitamos
              amablemente confirmar sus datos fiscales conforme a su{' '}
              <a
                href={SAT_CONSTANCIA_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-xs font-semibold text-ds-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
              >
                Constancia de Situación Fiscal
              </a>{' '}
              para generar sus facturas cuando usted lo solicite.
            </p>
          )}
          <div>
            <Button href={BILLING_FORM_PATH} nativeAnchor>
              Agregar RFC
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

interface BillingCardProps {
  readonly record: BillingRecord;
  readonly catalogs: Catalogs;
  readonly confirming: boolean;
  readonly deleting: boolean;
  onAskDelete(): void;
  onCancelDelete(): void;
  onDelete(): void;
}

function BillingCard({
  record,
  catalogs,
  confirming,
  deleting,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: BillingCardProps) {
  const details: readonly (readonly [string, string])[] = [
    ['Razón social:', record.razonSocial],
    ['Tipo de persona:', personTypeLabel(record.personType)],
    ['CP:', record.postcode],
    ['Régimen fiscal:', catalogDisplay(record.regimenFiscal, catalogs.regimenes)],
    ['Uso de CFDI:', catalogDisplay(record.usoCfdi, catalogs.usosCfdi)],
  ];

  return (
    <li
      aria-label={record.rfc}
      aria-busy={deleting || undefined}
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-ds-border-subtle bg-ds-surface p-5',
        deleting && 'opacity-50',
      )}
    >
      {record.isDefault ? (
        <span className="self-start rounded-pill bg-ds-surface-subtle px-2 py-0.5 text-xs font-semibold text-ds-text">
          Principal
        </span>
      ) : null}
      <p className="font-semibold text-ds-text">{record.rfc}</p>
      <dl className="flex flex-col gap-0.5 text-sm text-ds-text-secondary">
        {details.map(([title, value]) => (
          <div key={title} className="flex flex-wrap gap-1">
            <dt className="font-semibold text-ds-text">{title}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {confirming ? (
        <div className="mt-auto flex gap-3">
          <Button type="button" size="sm" loading={deleting} onClick={onDelete}>
            Eliminar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="tertiary"
            disabled={deleting}
            onClick={onCancelDelete}
          >
            Cancelar
          </Button>
        </div>
      ) : (
        <div className="mt-auto flex items-center gap-4 text-sm">
          <a
            href={editPath(record.id)}
            aria-label={`Editar RFC ${record.rfc}`}
            className="rounded-xs font-semibold text-ds-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
          >
            Editar
          </a>
          <button
            type="button"
            aria-label={`Eliminar RFC ${record.rfc}`}
            onClick={onAskDelete}
            className="rounded-xs text-ds-text-secondary hover:text-ds-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
          >
            Eliminar
          </button>
        </div>
      )}
    </li>
  );
}
