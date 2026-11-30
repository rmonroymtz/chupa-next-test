'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccountProfile } from '@/modules/account/ui/account-profile';
import { redirectBrowser } from '@/modules/account/ui/browser-redirect';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import { authHref } from '@/modules/customer/domain/auth-forms';
import type { CustomerOrder } from '@/modules/order/domain/order';
import { ORDER_HISTORY_PATH, ORDER_PAGE_SIZE } from '@/modules/order/domain/order-rules';
import { fiscalDataAction, listOrdersAction } from '@/modules/order/ui/order-actions';
import { OrderRow } from '@/modules/order/ui/order-row.client';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';

const LOAD_ERROR = 'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.';

interface ListState {
  readonly orders: readonly CustomerOrder[];
  readonly loadedPage: number;
  readonly totalPages: number;
  readonly failed: boolean;
}

function appendOrders(
  current: readonly CustomerOrder[],
  next: readonly CustomerOrder[],
): CustomerOrder[] {
  const seen = new Set(current.map((order) => order.number));
  return [...current, ...next.filter((order) => !seen.has(order.number))];
}

/**
 * Legacy `OrderHistoryPage` (`/my-account/order-history`): "MIS ÓRDENES",
 * newest first, {@link ORDER_PAGE_SIZE} orders per page loaded by an infinite
 * scroll sentinel, placeholder rows while loading and the legacy empty state.
 * No search box (the legacy one was commented out).
 */
export function OrderHistory() {
  const { token } = useAccountProfile();
  const [requestedPage, setRequestedPage] = useState(1);
  const [list, setList] = useState<ListState>({
    orders: [],
    loadedPage: 0,
    totalPages: 1,
    failed: false,
  });
  const [hasFiscalData, setHasFiscalData] = useState<boolean | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const handleUnauthorized = useCallback((): void => {
    browserCartStorage.clearSigninToken();
    redirectBrowser(authHref('/sign-in', ORDER_HISTORY_PATH));
  }, []);

  // Nothing sets state before the first await, so the effects never set it synchronously.
  useEffect(() => {
    let cancelled = false;
    void listOrdersAction({ token, currentPage: requestedPage })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        if (result.status === 'ok') {
          setList((current) => ({
            orders:
              requestedPage === 1
                ? result.page.orders
                : appendOrders(current.orders, result.page.orders),
            loadedPage: requestedPage,
            totalPages: result.page.totalPages,
            failed: false,
          }));
        } else if (result.status === 'not_authorized') handleUnauthorized();
        else setList((current) => ({ ...current, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [token, requestedPage, handleUnauthorized]);

  useEffect(() => {
    let cancelled = false;
    void fiscalDataAction({ token })
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (cancelled) return;
        if (result.status === 'not_authorized') handleUnauthorized();
        // As the legacy: without an answer the customer is treated as having no fiscal data.
        else setHasFiscalData(result.status === 'ok' && result.hasFiscalData);
      });
    return () => {
      cancelled = true;
    };
  }, [token, handleUnauthorized]);

  const loading = !list.failed && list.loadedPage < requestedPage;
  const hasMore = list.loadedPage < list.totalPages;

  useEffect(() => {
    const target = sentinel.current;
    if (!target || loading || list.failed || !hasMore) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const nextPage = list.loadedPage + 1;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setRequestedPage(nextPage);
      },
      { rootMargin: '20px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [loading, hasMore, list.failed, list.loadedPage]);

  const empty = !loading && !list.failed && list.orders.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-sm font-bold tracking-wide text-ds-text-secondary">MIS ÓRDENES</h1>
      {empty ? (
        <EmptyHistory />
      ) : (
        <div className="flex flex-col gap-4">
          {list.orders.map((order) => (
            <OrderRow
              key={order.number}
              order={order}
              token={token}
              hasFiscalData={hasFiscalData}
              onUnauthorized={handleUnauthorized}
            />
          ))}
          {loading ? <LoadingRows /> : null}
        </div>
      )}
      {list.failed ? (
        <p role="alert" className="py-8 text-center text-ds-text-error">
          {LOAD_ERROR}
        </p>
      ) : null}
      <div ref={sentinel} aria-hidden="true" />
    </div>
  );
}

function EmptyHistory() {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <Icon name="package" size={48} className="text-ds-text" />
      <h2 className="text-xl font-bold text-ds-text">¡Tu historial de ordenes está esperando!</h2>
      <p className="max-w-md text-ds-text-secondary">
        Parece que aún no has realizado ninguna compra con nosotros. Una vez que hagas tu primer
        pedido, podrás hacer seguimiento de su estado y revisarlo aquí.
      </p>
      <Button href="/" nativeAnchor>
        Ir al inicio
      </Button>
    </div>
  );
}

function LoadingRows() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">Cargando…</span>
      {Array.from({ length: ORDER_PAGE_SIZE }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="h-28 animate-pulse rounded-lg border border-ds-border-subtle bg-ds-surface-subtle motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
