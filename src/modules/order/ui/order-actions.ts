'use server';

import {
  addReorderItemsInputSchema,
  confirmReorderInputSchema,
  fiscalDataInputSchema,
  incrementIdInputSchema,
  listOrdersInputSchema,
} from '@/modules/order/application/order-input';
import type {
  FiscalDataResult,
  InvoicesResult,
  ListOrdersResult,
  TrackingResult,
} from '@/modules/order/application/order-service';
import type {
  AddReorderResult,
  ConfirmReorderResult,
} from '@/modules/order/application/reorder-service';
import {
  getOrderService,
  getReorderService,
} from '@/modules/order/infrastructure/order.composition';
import { getLogger } from '@/shared/observability/logger';

/**
 * Order history Server Actions: the only way the browser reaches Magento for
 * its orders (no `/api/*` route; that prefix belongs to the scraper API at the
 * edge). Read-only, except "Volver a comprar", which adds to the cart. Tokens and order data are never logged. Nothing is cached.
 */

export async function listOrdersAction(input: unknown): Promise<ListOrdersResult> {
  const parsed = listOrdersInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('list_orders');
    return { status: 'failed' };
  }
  try {
    return await getOrderService().listOrders(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function customerInvoicesAction(input: unknown): Promise<InvoicesResult> {
  const parsed = incrementIdInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('customer_invoices');
    return { status: 'failed' };
  }
  try {
    return await getOrderService().invoices(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function estafetaTrackingAction(input: unknown): Promise<TrackingResult> {
  const parsed = incrementIdInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('estafeta_tracking');
    return { status: 'failed' };
  }
  try {
    return await getOrderService().tracking(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function fiscalDataAction(input: unknown): Promise<FiscalDataResult> {
  const parsed = fiscalDataInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('fiscal_data');
    return { status: 'failed' };
  }
  try {
    return await getOrderService().fiscalData(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

/** "Volver a comprar": current price and stock of the order's products. */
export async function confirmReorderAction(input: unknown): Promise<ConfirmReorderResult> {
  const parsed = confirmReorderInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('confirm_reorder');
    return { status: 'failed' };
  }
  try {
    return await getReorderService().confirm(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

/** "Volver a comprar": adds the chosen products to the shopper's cart. */
export async function addReorderItemsAction(input: unknown): Promise<AddReorderResult> {
  const parsed = addReorderItemsInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('add_reorder_items');
    return { status: 'failed' };
  }
  try {
    return await getReorderService().add(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

/** Logs only the action name: the rejected input holds a token. */
function warnInvalidInput(action: string): void {
  try {
    getLogger().child({ component: 'order' }).warn({ action }, 'invalid order action input');
  } catch {
    // Logging is best effort.
  }
}
