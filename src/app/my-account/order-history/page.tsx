import type { Metadata } from 'next';
import { OrderHistory } from '@/modules/order/ui/order-history.client';

export const metadata: Metadata = { title: 'Historial de pedidos' };

export default function OrderHistoryRoute() {
  return <OrderHistory />;
}
