'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useAnalytics } from '@/modules/analytics/ui/analytics-provider.client';
import { cartCountStore } from '@/modules/cart/ui/cart-store';
import { browserCartStorage } from '@/modules/cart/ui/pwa-cart-storage';
import type {
  AddReorderResult,
  ConfirmReorderResult,
} from '@/modules/order/application/reorder-service';
import type { CustomerOrder, OrderItem } from '@/modules/order/domain/order';
import {
  buildSupportUrl,
  formatReorderDate,
  initialQuantity,
  isReorderableOrder,
  isRetryable,
  isSelectable,
  summarizeReorder,
  type ReorderItemStatus,
} from '@/modules/order/domain/reorder';
import { navigateBrowser } from '@/modules/order/ui/browser-navigation';
import { addReorderItemsAction, confirmReorderAction } from '@/modules/order/ui/order-actions';
import { Button } from '@/shared/ui/button';
import { cx } from '@/shared/ui/class-names';
import { Icon } from '@/shared/ui/icon';
import { formatPrice } from '@/shared/ui/price';

interface ItemState {
  readonly status: ReorderItemStatus;
  readonly price: number | null;
  readonly stock: number | null;
  readonly quantity: number;
  readonly selected: boolean;
  readonly message: string | null;
}

type States = Readonly<Record<string, ItemState>>;

interface ReorderProps {
  readonly order: CustomerOrder;
  readonly token: string;
  onUnauthorized(): void;
}

const CART_PATH = '/cart';

const currencyOf = (item: OrderItem): string => item.salePrice?.currency || 'MXN';

/**
 * Legacy `ReorderButton` + `ReorderPanel` (`@chupaprecios/order-history/reorder`):
 * "Volver a comprar" on Complete and Processing orders opens a panel that
 * confirms each product's current price on the server (CHAPI) and adds the
 * ticked ones to the shopper's cart, keeping the PWA cart id and the header
 * count in sync like the product page.
 */
export function Reorder({ order, token, onUnauthorized }: ReorderProps) {
  const [active, setActive] = useState(false);
  if (!isReorderableOrder(order.status)) return null;
  return active ? (
    <ReorderPanel
      order={order}
      token={token}
      onUnauthorized={onUnauthorized}
      onClose={() => setActive(false)}
    />
  ) : (
    <Button variant="secondary" onClick={() => setActive(true)} className="self-start">
      Volver a comprar
    </Button>
  );
}

const initialStates = (items: readonly OrderItem[]): States =>
  Object.fromEntries(
    items.map((item) => [
      item.id,
      {
        status: 'confirming',
        price: null,
        stock: null,
        quantity: item.quantity,
        selected: false,
        message: null,
      } satisfies ItemState,
    ]),
  );

function ReorderPanel({
  order,
  token,
  onUnauthorized,
  onClose,
}: ReorderProps & { onClose(): void }) {
  const titleId = useId();
  const analytics = useAnalytics();
  const [states, setStates] = useState<States>(() => initialStates(order.items));
  const [adding, setAdding] = useState(false);
  const [generalError, setGeneralError] = useState(false);
  const mounted = useRef(true);
  const closeRef = useRef<HTMLButtonElement>(null);

  const patch = (ids: readonly string[], next: (state: ItemState, id: string) => ItemState) =>
    setStates((current) => {
      const updated: Record<string, ItemState> = { ...current };
      for (const id of ids) {
        const state = current[id];
        if (state) updated[id] = next(state, id);
      }
      return updated;
    });

  async function confirm(ids: readonly string[], all: boolean): Promise<void> {
    let result: ConfirmReorderResult;
    try {
      result = await confirmReorderAction(
        all
          ? { token, orderNumber: order.number }
          : { token, orderNumber: order.number, itemIds: ids },
      );
    } catch {
      result = { status: 'failed' };
    }
    if (!mounted.current) return;
    if (result.status === 'not_authorized') {
      onUnauthorized();
      return;
    }
    const answers = result.status === 'ok' ? result.items : [];
    patch(ids, (state, id) => {
      const answer = answers.find((entry) => entry.id === id);
      if (!answer) return { ...state, status: 'unconfirmed', price: null };
      const ordered = order.items.find((item) => item.id === id)?.quantity ?? 1;
      return {
        ...state,
        status: answer.status,
        price: answer.price,
        stock: answer.stock,
        quantity: initialQuantity(ordered, answer.stock),
        selected: isSelectable(answer.status),
        message: null,
      };
    });
  }

  // Confirms every product once, on open; nothing sets state before the await.
  const started = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (!started.current) {
      started.current = true;
      void confirm(
        order.items.map((item) => item.id),
        true,
      );
    }
    return () => {
      mounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opening
  }, []);

  // Legacy `useScrollLock` while open.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  // Legacy `history.push('/cart')`; the cart is a PWA Studio page.
  const goToCart = (): void => navigateBrowser(CART_PATH);

  function close(): void {
    if (!adding) onClose();
  }

  function retry(id: string): void {
    patch([id], (state) => ({ ...state, status: 'confirming', message: null }));
    void confirm([id], false);
  }

  function toggle(id: string): void {
    patch([id], (state) =>
      isSelectable(state.status) ? { ...state, selected: !state.selected } : state,
    );
  }

  const selectableIds = order.items
    .map((item) => item.id)
    .filter((id) => states[id] && isSelectable(states[id].status));
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => states[id]?.selected);

  function toggleAll(): void {
    patch(selectableIds, (state) => ({ ...state, selected: !allSelected }));
  }

  function setQuantity(id: string, quantity: number): void {
    patch([id], (state) => ({
      ...state,
      quantity: Math.min(state.stock ?? Infinity, Math.max(1, Math.floor(quantity) || 1)),
    }));
  }

  async function add(): Promise<void> {
    const chosen = order.items.filter((item) => {
      const state = states[item.id];
      return state && isSelectable(state.status) && state.selected;
    });
    if (chosen.length === 0 || adding) return;
    setAdding(true);
    setGeneralError(false);

    let result: AddReorderResult;
    try {
      result = await addReorderItemsAction({
        token,
        orderNumber: order.number,
        cartId: browserCartStorage.readCartId(),
        items: chosen.map((item) => ({ id: item.id, quantity: states[item.id]?.quantity ?? 1 })),
      });
    } catch {
      result = { status: 'failed' };
    }
    if (!mounted.current) return;
    if (result.status === 'not_authorized') {
      onUnauthorized();
      return;
    }
    if (result.status === 'failed') {
      setGeneralError(true);
      setAdding(false);
      return;
    }
    if (result.newCartId) browserCartStorage.writeCartId(result.newCartId);
    if (result.totalQuantity !== null) cartCountStore.set(result.totalQuantity);
    if (result.generalError) {
      setGeneralError(true);
      setAdding(false);
      return;
    }

    const statusOf = (id: string) => result.results.find((entry) => entry.id === id);
    const added = chosen.filter((item) => statusOf(item.id)?.status === 'added');
    for (const item of added) {
      const state = states[item.id];
      if (state?.price == null) continue;
      analytics.dispatch({
        type: 'ProductAddedToCart',
        sku: item.sku,
        name: item.name,
        unitPrice: { amount: state.price, currency: currencyOf(item) },
        quantity: state.quantity,
      });
    }
    if (added.length === chosen.length) {
      goToCart();
      return;
    }
    patch(
      chosen.map((item) => item.id),
      (state, id) => {
        const answer = statusOf(id);
        return {
          ...state,
          status: answer?.status ?? 'add_failed',
          message: answer?.message ?? null,
          selected: false,
        };
      },
    );
    setAdding(false);
  }

  const summary = summarizeReorder(states);
  const confirming = Object.values(states).some((state) => state.status === 'confirming');
  const addedCount = Object.values(states).filter((state) => state.status === 'added').length;
  const partial = addedCount > 0;
  const subtotal = formatPrice(summary.subtotal, 'MXN');

  let toolbarStatus;
  if (adding) {
    toolbarStatus = (
      <span className="text-sm text-ds-text-secondary">Agregando lo que elegiste…</span>
    );
  } else if (partial) {
    toolbarStatus = (
      <span role="status" className="text-sm font-semibold text-ds-text">
        {`${addedCount} de ${order.items.length} productos entraron a tu carrito`}
      </span>
    );
  } else {
    toolbarStatus = (
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ds-text">
        <input
          type="checkbox"
          checked={allSelected}
          disabled={selectableIds.length === 0}
          onChange={toggleAll}
          className="size-5 accent-ds-cta"
        />
        Seleccionar todo
      </label>
    );
  }

  const note = adding
    ? 'No lo puedes tocar otra vez hasta que termine.'
    : partial
      ? 'Lo que falta se quedó marcado a la izquierda para que lo resuelvas cuando quieras.'
      : 'El precio que ves vale 1 hora para agregarlo. Ya en el carrito, se respeta el resto del día.';

  let cta = null;
  if (!generalError) {
    cta =
      partial && !adding ? (
        <Button onClick={goToCart} className="w-full">
          Ir al carrito
        </Button>
      ) : (
        <Button
          onClick={() => void add()}
          disabled={summary.count === 0 || adding || confirming}
          className="w-full"
        >
          {adding ? 'Agregando…' : `Agregar (${summary.count})`}
        </Button>
      );
  }

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close();
        }}
        className="flex max-h-full w-full max-w-4xl flex-col overflow-y-auto rounded-lg bg-ds-surface shadow-elevation-3 lg:flex-row lg:overflow-hidden"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-4 p-5 lg:overflow-y-auto">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-lg font-bold text-ds-text">
                Vuelve a elegir lo que compraste
              </h2>
              <p className="text-sm text-ds-text-secondary">{`Pedido N.º ${order.number}`}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              disabled={adding}
              aria-label="Cerrar"
              className="grid size-11 shrink-0 place-items-center rounded-full text-ds-text-secondary hover:bg-ds-surface-subtle disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
            >
              <Icon name="x" size={20} />
            </button>
          </div>

          {generalError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-sm bg-ds-error-bg p-3"
            >
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-semibold text-ds-text">No pudimos agregar ningún producto</p>
                <span className="text-ds-text-secondary">
                  Fue un problema general, no de un producto en especial. No se agregó nada.
                </span>
              </div>
              <Button size="sm" onClick={() => void add()} disabled={adding}>
                Reintentar todo
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ds-border-subtle pb-3">
              {toolbarStatus}
              <Button variant="tertiary" size="sm" onClick={close} disabled={adding}>
                Cancelar
              </Button>
            </div>
          )}

          <ul
            className={cx(
              'flex flex-col divide-y divide-ds-border-subtle',
              (adding || generalError) && 'opacity-60',
            )}
          >
            {order.items.map((item) => {
              const state = states[item.id];
              return state ? (
                <ReorderItemRow
                  key={item.id}
                  item={item}
                  state={state}
                  orderNumber={order.number}
                  orderDate={order.orderDate}
                  onToggle={() => toggle(item.id)}
                  onQuantity={(quantity) => setQuantity(item.id, quantity)}
                  onRetry={() => retry(item.id)}
                />
              ) : null;
            })}
          </ul>
        </div>

        <aside className="flex shrink-0 flex-col gap-4 border-t border-ds-border-subtle bg-ds-surface-subtle p-5 lg:w-72 lg:border-t-0 lg:border-l">
          <h3 className="text-base font-bold text-ds-text">Resumen de la orden</h3>
          <dl className="flex flex-col gap-2 text-sm text-ds-text-secondary">
            <SummaryRow label="Productos:" value={subtotal} />
            <SummaryRow label="Envío:" value="en el carrito" />
            <SummaryRow label="Subtotal:" value={subtotal} />
            <SummaryRow label="Total" value={subtotal} strong />
          </dl>
          {cta}
          {generalError ? null : <p className="text-xs text-ds-text-secondary">{note}</p>}
        </aside>
      </div>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <div
      className={cx(
        'flex justify-between gap-4',
        strong && 'border-t border-ds-border-subtle pt-2 text-base font-bold text-ds-text',
      )}
    >
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

interface ReorderItemRowProps {
  readonly item: OrderItem;
  readonly state: ItemState;
  readonly orderNumber: string;
  readonly orderDate: string;
  onToggle(): void;
  onQuantity(quantity: number): void;
  onRetry(): void;
}

const PILL = 'inline-flex rounded-xs px-2 py-0.5 text-xs font-semibold';
const STEP =
  'grid size-8 place-items-center rounded-full border border-ds-neutral-400 text-base disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus';

/** Legacy `ReorderItemRow`. */
function ReorderItemRow({
  item,
  state,
  orderNumber,
  orderDate,
  onToggle,
  onQuantity,
  onRetry,
}: ReorderItemRowProps) {
  const { status } = state;
  const selectable = isSelectable(status);
  const added = status === 'added';
  const currency = currencyOf(item);

  const retryButton = (
    <Button variant="tertiary" size="xs" onClick={onRetry}>
      Reintentar
    </Button>
  );

  let content;
  if (status === 'confirming') {
    content = (
      <div aria-busy="true" className="flex flex-col gap-1.5">
        <p className="text-sm text-ds-text-secondary">Confirmando precio…</p>
        <span className="h-4 w-36 animate-pulse rounded-xs bg-ds-surface-muted motion-reduce:animate-none" />
        <span className="h-5 w-24 animate-pulse rounded-xs bg-ds-surface-muted motion-reduce:animate-none" />
      </div>
    );
  } else if (selectable || added) {
    content = (
      <div className="flex flex-col gap-2">
        <p className="text-sm font-bold text-ds-text">
          {`Total: ${formatPrice((state.price ?? 0) * state.quantity, currency)}`}
        </p>
        {added ? null : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Disminuir cantidad"
              className={STEP}
              disabled={state.quantity <= 1}
              onClick={() => onQuantity(state.quantity - 1)}
            >
              <span aria-hidden="true">−</span>
            </button>
            <span className="min-w-6 text-center text-sm font-semibold">{state.quantity}</span>
            <button
              type="button"
              aria-label="Aumentar cantidad"
              className={STEP}
              disabled={state.stock !== null && state.quantity >= state.stock}
              onClick={() => onQuantity(state.quantity + 1)}
            >
              <span aria-hidden="true">+</span>
            </button>
          </div>
        )}
        {item.salePrice ? (
          <p className="text-xs text-ds-text-secondary">
            {`Pagaste ${formatPrice(item.salePrice.value, currency)} · ${formatReorderDate(orderDate)}`}
          </p>
        ) : null}
      </div>
    );
  } else if (status === 'unconfirmed') {
    content = (
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx(PILL, 'bg-ds-warning-bg text-ds-text')}>Sin confirmar</span>
        {retryButton}
      </div>
    );
  } else if (status === 'chapi_unavailable') {
    content = <span className={cx(PILL, 'bg-ds-error-bg text-ds-text')}>No disponible</span>;
  } else if (status === 'unavailable') {
    content = (
      <div className="flex flex-col items-start gap-1">
        <p className="text-sm font-semibold text-ds-text">Hablar con soporte</p>
        <a
          href={buildSupportUrl({ productName: item.name, orderNumber })}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-9 items-center gap-2 rounded-pill bg-ds-green px-4 text-sm font-semibold text-ds-text-inverse focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus"
        >
          WhatsApp
        </a>
        <span className="text-xs text-ds-text-secondary">Click para ir a Whatsapp</span>
      </div>
    );
  } else {
    content = (
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx(PILL, 'bg-ds-error-bg text-ds-text')}>
          {state.message || 'No se agregó'}
        </span>
        {isRetryable(status) ? retryButton : null}
      </div>
    );
  }

  return (
    <li data-reorder-item className="flex gap-3 py-4">
      <div className="w-5 shrink-0 pt-1">
        {added ? null : (
          <input
            type="checkbox"
            checked={state.selected}
            disabled={!selectable}
            onChange={onToggle}
            aria-label={item.name}
            className="size-5 accent-ds-cta"
          />
        )}
      </div>
      <span
        aria-hidden="true"
        className="flex size-[70px] shrink-0 items-center justify-center rounded-xs bg-ds-surface-subtle text-ds-text-tertiary"
      >
        <Icon name="package" size={28} />
      </span>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-sm font-semibold text-ds-text">{item.name}</p>
        {content}
      </div>
    </li>
  );
}
