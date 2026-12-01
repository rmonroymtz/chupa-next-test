'use client';

import { Fragment, useEffect, useState } from 'react';
import type { RegimenOption, UsoCfdiOption } from '@/modules/billing/application/ports';
import { getBillingCatalogsAction } from '@/modules/billing/ui/billing-actions';
import type { GuestLookupResult } from '@/modules/invoice/application/guest-invoice-service';
import {
  GUEST_ACCESS,
  GUEST_PAGE_TITLES,
  hidesOrderSummary,
  isOrderBlocked,
  type GuestInvoiceAccess,
  type GuestInvoiceTab,
  type GuestIssuedInvoice,
  type GuestOrder,
  type GuestOrderItem,
} from '@/modules/invoice/domain/guest-invoice';
import {
  GuestFiscalForm,
  initialFiscalValues,
  type GuestFiscalValues,
} from '@/modules/invoice/ui/guest/guest-fiscal-form.client';
import { GuestInvoiceDetail } from '@/modules/invoice/ui/guest/guest-invoice-detail.client';
import { GuestInvoiceResult } from '@/modules/invoice/ui/guest/guest-invoice-result.client';
import {
  GuestLookupForm,
  type LookupDraft,
} from '@/modules/invoice/ui/guest/guest-lookup-form.client';
import {
  InvoiceAccessPanel,
  InvoiceHelpPanel,
  InvoiceTabs,
  OrderFoundView,
} from '@/modules/invoice/ui/guest/guest-panels.client';

/**
 * The guest flow, in memory only (legacy `context/guestInvoice`): a refresh
 * drops it and the guest starts again from the lookup.
 */
interface Flow {
  readonly lookupDraft: LookupDraft | null;
  readonly found: {
    readonly order: GuestOrder;
    readonly access: GuestInvoiceAccess | null;
    readonly email: string;
  } | null;
  /** The last search found no order for the pair. */
  readonly notFound: boolean;
  /** What the guest typed in the fiscal form, kept so going back re-fills it. */
  readonly fiscalDraft: GuestFiscalValues | null;
  /** The same data once the SAT accepted it: this is what opens the detail step. */
  readonly fiscal: GuestFiscalValues | null;
  readonly result: GuestIssuedInvoice | null;
}

const EMPTY_FLOW: Flow = {
  lookupDraft: null,
  found: null,
  notFound: false,
  fiscalDraft: null,
  fiscal: null,
  result: null,
};

interface Catalogs {
  readonly regimenes: readonly RegimenOption[];
  readonly usosCfdi: readonly UsoCfdiOption[];
}

/**
 * Legacy `GuestRequestInvoicePage` (`/facturacion`): tabs "Generar Factura" /
 * "Consultar Factura", then lookup → fiscal data → detail → result. The step
 * is derived from what each step produced, never stored apart.
 */
export function GuestInvoicePage() {
  const [tab, setTab] = useState<GuestInvoiceTab>('generate');
  const [flow, setFlow] = useState<Flow>(EMPTY_FLOW);
  const [catalogs, setCatalogs] = useState<Catalogs>({ regimenes: [], usosCfdi: [] });

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void getBillingCatalogsAction({ token: null })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (!cancelled && result.status === 'ok') {
          setCatalogs({ regimenes: result.regimenes, usosCfdi: result.usosCfdi });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const title = GUEST_PAGE_TITLES[tab];

  function changeTab(next: GuestInvoiceTab): void {
    if (next === tab) return;
    // Each tab is a flow of its own: nothing looked up here leaks into the other.
    setFlow(EMPTY_FLOW);
    setTab(next);
  }

  function onLookupResult(result: GuestLookupResult, draft: LookupDraft): void {
    if (result.status === 'found') {
      setFlow({
        ...EMPTY_FLOW,
        lookupDraft: draft,
        found: { order: result.order, access: result.access, email: draft.email },
      });
    } else {
      setFlow({ ...EMPTY_FLOW, lookupDraft: draft, notFound: result.status === 'not_found' });
    }
  }

  function setItems(items: readonly GuestOrderItem[]): void {
    setFlow((current) =>
      current.found
        ? { ...current, found: { ...current.found, order: { ...current.found.order, items } } }
        : current,
    );
  }

  const content = (() => {
    const found = flow.found;
    if (found && flow.result) {
      return (
        <GuestInvoiceResult
          orderNumber={found.order.number}
          invoice={flow.result}
          onRestart={() => setFlow(EMPTY_FLOW)}
        />
      );
    }
    if (found && flow.fiscal) {
      const fiscal = flow.fiscal;
      return (
        <GuestInvoiceDetail
          order={found.order}
          email={found.email}
          fiscal={fiscal}
          regimenes={catalogs.regimenes}
          usosCfdi={catalogs.usosCfdi}
          onItemsChange={setItems}
          onEdit={() => setFlow((current) => ({ ...current, fiscal: null, result: null }))}
          onRequested={(invoice) => setFlow((current) => ({ ...current, result: invoice }))}
        />
      );
    }

    const status = found?.access?.status ?? null;
    const isCheck = tab === 'check';
    const helpPanel = <InvoiceHelpPanel notFound={flow.notFound} status={status} />;
    const orderColumn =
      found && !hidesOrderSummary(tab, status) ? (
        <OrderFoundView order={found.order} />
      ) : isCheck ? null : (
        helpPanel
      );

    let fiscalColumn;
    if (found && status === GUEST_ACCESS.ALREADY_INVOICED) {
      fiscalColumn = (
        <InvoiceAccessPanel
          invoices={found.access?.invoices ?? []}
          orderNumber={found.order.number}
        />
      );
    } else if (isCheck) {
      fiscalColumn = helpPanel;
    } else {
      fiscalColumn = (
        <GuestFiscalForm
          // Remounted per order: the values the backend remembers arrive with the lookup.
          key={found ? found.order.number : 'no-order'}
          order={found ? { number: found.order.number, email: found.email } : null}
          disabled={!found || !found.order.hasAccessToken || isOrderBlocked(status)}
          initial={initialFiscalValues({
            draft: flow.fiscalDraft,
            saved: found?.access?.savedFiscalData ?? null,
            email: found?.email ?? '',
          })}
          regimenes={catalogs.regimenes}
          usosCfdi={catalogs.usosCfdi}
          onValidated={(values) =>
            setFlow((current) => ({ ...current, fiscal: values, fiscalDraft: values }))
          }
        />
      );
    }

    return (
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <InvoiceTabs activeTab={tab} onTabChange={changeTab} />
        </div>
        {/* Keyed on the tab so switching remounts the forms. */}
        <Fragment key={tab}>
          <div className="flex flex-col gap-6">
            <GuestLookupForm
              initial={flow.lookupDraft}
              accessStatus={status}
              onSearchStart={() => setFlow(EMPTY_FLOW)}
              onResult={onLookupResult}
            />
            {orderColumn}
          </div>
          <div className="flex flex-col gap-6">{fiscalColumn}</div>
        </Fragment>
      </div>
    );
  })();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ds-text">{title}</h1>
      {content}
    </div>
  );
}
