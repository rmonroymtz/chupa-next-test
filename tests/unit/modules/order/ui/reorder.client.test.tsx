// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePersisted, encodePersisted } from '@/modules/cart/domain/browser-persistence';
import { cartCountStore } from '@/modules/cart/ui/cart-store';
import type { CustomerOrder, OrderItem } from '@/modules/order/domain/order';
import { Reorder } from '@/modules/order/ui/reorder.client';

const actions = vi.hoisted(() => ({
  confirmReorderAction: vi.fn(),
  addReorderItemsAction: vi.fn(),
}));
vi.mock('@/modules/order/ui/order-actions', () => actions);

const navigation = vi.hoisted(() => ({ navigateBrowser: vi.fn() }));
vi.mock('@/modules/order/ui/browser-navigation', () => navigation);

const CART_KEY = 'M2_VENIA_BROWSER_PERSISTENCE__cartId';

const item = (id: string, name: string, quantity = 2): OrderItem => ({
  id,
  name,
  sku: `SKU-${id}`,
  urlKey: `ebay-${id}-x`,
  salePrice: { value: 199.5, currency: 'MXN' },
  options: [],
  quantity,
});

const order = (overrides: Partial<CustomerOrder> = {}): CustomerOrder =>
  ({
    id: 'MTIz',
    number: '000000123',
    orderDate: '2026-08-02 10:30:00',
    status: 'Complete',
    items: [item('i1', 'Camisa'), item('i2', 'Lámpara', 1)],
    ...overrides,
  }) as CustomerOrder;

const confirmed = (id: string, price = 250.5, stock: number | null = null) => ({
  id,
  status: 'confirmed',
  price,
  stock,
});

const onUnauthorized = vi.fn();

function renderReorder(value: CustomerOrder = order()) {
  render(<Reorder order={value} token="a.b.c" onUnauthorized={onUnauthorized} />);
  fireEvent.click(screen.getByRole('button', { name: 'Volver a comprar' }));
  return screen.getByRole('dialog', { name: 'Vuelve a elegir lo que compraste' });
}

const rowOf = (name: string) =>
  within(screen.getByText(name).closest('[data-reorder-item]') as HTMLElement);

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  navigation.navigateBrowser.mockReset();
  onUnauthorized.mockReset();
  window.localStorage.clear();
  cartCountStore.reset();
});
afterEach(cleanup);

describe('Reorder', () => {
  it('only Complete and Processing orders offer Volver a comprar', () => {
    for (const status of ['Pending', 'Canceled']) {
      render(<Reorder order={order({ status })} token="a.b.c" onUnauthorized={onUnauthorized} />);
      expect(screen.queryByRole('button', { name: 'Volver a comprar' })).toBeNull();
      cleanup();
    }
    for (const status of ['Complete', 'Processing']) {
      render(<Reorder order={order({ status })} token="a.b.c" onUnauthorized={onUnauthorized} />);
      expect(screen.getByRole('button', { name: 'Volver a comprar' })).toBeTruthy();
      cleanup();
    }
  });

  it('confirms the prices and shows each product state', async () => {
    actions.confirmReorderAction.mockResolvedValue({
      status: 'ok',
      items: [confirmed('i1'), { id: 'i2', status: 'unavailable', price: null, stock: null }],
    });
    const dialog = renderReorder();

    expect(within(dialog).getByText('Pedido N.º 000000123')).toBeTruthy();
    expect(within(dialog).getAllByText('Confirmando precio…')).toHaveLength(2);
    expect(await within(dialog).findByText('Total: $501.00')).toBeTruthy();
    expect(actions.confirmReorderAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      orderNumber: '000000123',
    });
    expect(rowOf('Lámpara').getByText('Hablar con soporte')).toBeTruthy();
    expect(
      rowOf('Lámpara')
        .getByRole('link', { name: /WhatsApp/ })
        .getAttribute('href'),
    ).toBe(
      `https://wa.me/526643119682?text=${encodeURIComponent(
        'Hola, quiero volver a comprar "Lámpara" de mi pedido 000000123.',
      )}`,
    );
    expect(within(dialog).getByRole('button', { name: 'Agregar (1)' })).toBeTruthy();
    expect(
      within(dialog).getByText(
        'El precio que ves vale 1 hora para agregarlo. Ya en el carrito, se respeta el resto del día.',
      ),
    ).toBeTruthy();
  });

  it('shows No disponible for a CHAPI failure and Sin confirmar with Reintentar for a timeout', async () => {
    actions.confirmReorderAction
      .mockResolvedValueOnce({
        status: 'ok',
        items: [
          { id: 'i1', status: 'chapi_unavailable', price: null, stock: null },
          { id: 'i2', status: 'unconfirmed', price: null, stock: null },
        ],
      })
      .mockResolvedValueOnce({ status: 'ok', items: [confirmed('i2', 80)] });
    renderReorder();

    expect(await screen.findByText('No disponible')).toBeTruthy();
    expect(rowOf('Lámpara').getByText('Sin confirmar')).toBeTruthy();
    fireEvent.click(rowOf('Lámpara').getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Total: $80.00')).toBeTruthy();
    expect(actions.confirmReorderAction).toHaveBeenLastCalledWith({
      token: 'a.b.c',
      orderNumber: '000000123',
      itemIds: ['i2'],
    });
  });

  it('adds the ticked products, keeps the cart id and count in sync and goes to the cart', async () => {
    actions.confirmReorderAction.mockResolvedValue({
      status: 'ok',
      items: [confirmed('i1', 250.5, 1), confirmed('i2', 80)],
    });
    actions.addReorderItemsAction.mockResolvedValue({
      status: 'ok',
      newCartId: 'NEWCART',
      totalQuantity: 7,
      generalError: false,
      results: [
        { id: 'i1', status: 'added', message: null },
        { id: 'i2', status: 'added', message: null },
      ],
    });
    renderReorder();

    // The stock caps the ordered quantity (2 → 1).
    expect(await screen.findByText('Total: $250.50')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar (2)' }));

    await vi.waitFor(() => expect(navigation.navigateBrowser).toHaveBeenCalledWith('/cart'));
    expect(actions.addReorderItemsAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      orderNumber: '000000123',
      cartId: null,
      items: [
        { id: 'i1', quantity: 1 },
        { id: 'i2', quantity: 1 },
      ],
    });
    expect(cartCountStore.get()).toBe(7);
    const stored = decodePersisted(window.localStorage.getItem(CART_KEY), Date.now());
    expect(stored).toMatchObject({ status: 'ok', value: 'NEWCART' });
  });

  it('sends the stored cart id and shows a partial result with the cart message', async () => {
    window.localStorage.setItem(CART_KEY, encodePersisted('OLDCART', Date.now()));
    actions.confirmReorderAction.mockResolvedValue({
      status: 'ok',
      items: [confirmed('i1'), confirmed('i2', 80)],
    });
    actions.addReorderItemsAction.mockResolvedValue({
      status: 'ok',
      newCartId: null,
      totalQuantity: 3,
      generalError: false,
      results: [
        { id: 'i1', status: 'added', message: null },
        { id: 'i2', status: 'cart_limit', message: 'Solo quedan 2.' },
      ],
    });
    renderReorder();
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar (2)' }));

    expect(await screen.findByText('1 de 2 productos entraron a tu carrito')).toBeTruthy();
    expect(actions.addReorderItemsAction.mock.calls[0]?.[0]).toMatchObject({ cartId: 'OLDCART' });
    expect(rowOf('Lámpara').getByText('Solo quedan 2.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ir al carrito' })).toBeTruthy();
    expect(navigation.navigateBrowser).not.toHaveBeenCalled();
    expect(cartCountStore.get()).toBe(3);
  });

  it('shows the general error when nothing could be added', async () => {
    actions.confirmReorderAction.mockResolvedValue({ status: 'ok', items: [confirmed('i1')] });
    actions.addReorderItemsAction.mockResolvedValue({ status: 'failed' });
    renderReorder(order({ items: [item('i1', 'Camisa')] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar (1)' }));

    expect(await screen.findByText('No pudimos agregar ningún producto')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar todo' })).toBeTruthy();
  });

  it('sends a rejected session to sign-in', async () => {
    actions.confirmReorderAction.mockResolvedValue({ status: 'not_authorized' });
    renderReorder();
    await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1));
  });

  it('closes with Cancelar and with Escape', async () => {
    actions.confirmReorderAction.mockResolvedValue({ status: 'ok', items: [] });
    renderReorder();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Volver a comprar' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
