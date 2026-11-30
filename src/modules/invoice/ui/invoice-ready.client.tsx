'use client';

import { useEffect, useState } from 'react';
import type { InvoiceRecord } from '@/modules/invoice/domain/invoice';
import { invoiceReadyPath } from '@/modules/invoice/domain/invoice';
import { invoiceFilesAction } from '@/modules/invoice/ui/invoice-actions';
import { InvoiceResultFrame } from '@/modules/invoice/ui/invoice-processing';
import { useAccountProfile } from '@/modules/account/ui/account-profile';
import { redirectBrowser } from '@/modules/account/ui/browser-redirect';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import { authHref } from '@/modules/customer/domain/auth-forms';
import {
  downloadInvoicePdf,
  downloadInvoiceXml,
  downloadInvoiceZip,
} from '@/modules/order/ui/invoice-files';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';

const LOAD_ERROR = 'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.';
const FILE_BUTTON =
  'inline-flex items-center gap-1.5 rounded-xs border border-ds-border px-4 py-3 text-sm font-semibold text-ds-text hover:bg-ds-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus disabled:cursor-not-allowed disabled:text-ds-disabled';

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly record: InvoiceRecord | null };

/**
 * Legacy `InvoiceReadyPage` (`/my-account/invoice-ready/:id`): the PDF, the
 * XML and both in a zip, from the order's first `billing_data` record.
 */
export function InvoiceReady({ incrementId }: { readonly incrementId: string }) {
  const { token } = useAccountProfile();
  const [state, setState] = useState<State>({ kind: 'loading' });

  // Nothing sets state before the first await, so the mount effect never sets it synchronously.
  useEffect(() => {
    let cancelled = false;
    void invoiceFilesAction({ token, incrementId })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        if (result.status === 'ok') setState({ kind: 'ready', record: result.record });
        else if (result.status === 'not_authorized') {
          browserCartStorage.clearSigninToken();
          redirectBrowser(authHref('/sign-in', invoiceReadyPath(incrementId)));
        } else setState({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [token, incrementId]);

  if (state.kind === 'loading') {
    return (
      <p role="status" className="py-16 text-center text-ds-text-secondary">
        Cargando…
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="py-16 text-center text-ds-text-error">
        {LOAD_ERROR}
      </p>
    );
  }

  const record = state.record;
  const baseName = `factura-${incrementId}`;
  return (
    <InvoiceResultFrame incrementId={incrementId}>
      <h2 className="text-xl font-bold text-ds-text">¡Tu factura está lista!</h2>
      <p className="font-semibold text-ds-text">Gracias por facturar tu orden</p>
      <p className="max-w-md text-sm text-ds-text-secondary">
        Descarga tu factura individualmente o ambas al mismo tiempo en formato .zip
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          className={FILE_BUTTON}
          disabled={!record?.pdf}
          onClick={() => record && downloadInvoicePdf(record, `${baseName}.pdf`)}
        >
          <Icon name="file-text" size={16} />
          PDF
        </button>
        <button
          type="button"
          className={FILE_BUTTON}
          disabled={!record?.cfdiXml}
          onClick={() => record && downloadInvoiceXml(record, `${baseName}.xml`)}
        >
          <Icon name="file-text" size={16} />
          XML
        </button>
      </div>
      <Button
        disabled={!record?.pdf || !record.cfdiXml}
        onClick={() => record && downloadInvoiceZip(record, baseName)}
      >
        Descargar PDF y XML
      </Button>
    </InvoiceResultFrame>
  );
}
