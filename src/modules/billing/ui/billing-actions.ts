'use server';

import {
  catalogsInputSchema,
  deleteBillingInputSchema,
  listBillingInputSchema,
  saveBillingInputSchema,
} from '@/modules/billing/application/billing-input';
import type {
  CatalogsResult,
  ListBillingResult,
  RemoveBillingResult,
  SaveBillingResult,
} from '@/modules/billing/application/billing-service';
import { getBillingService } from '@/modules/billing/infrastructure/billing.composition';
import { getLogger } from '@/shared/observability/logger';

/**
 * Fiscal data Server Actions: the only way the browser reaches Magento for
 * "datos de facturación" (no `/api/*` route). Tokens, RFCs and names are never
 * logged. Nothing is cached.
 */

export async function listBillingDataAction(input: unknown): Promise<ListBillingResult> {
  const parsed = listBillingInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('list_billing_data');
    return { status: 'failed' };
  }
  try {
    return await getBillingService().list(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function getBillingCatalogsAction(input: unknown): Promise<CatalogsResult> {
  const parsed = catalogsInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('get_billing_catalogs');
    return { status: 'failed' };
  }
  try {
    return await getBillingService().catalogs(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function saveBillingDataAction(input: unknown): Promise<SaveBillingResult> {
  const parsed = saveBillingInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('save_billing_data');
    return { status: 'failed' };
  }
  try {
    return await getBillingService().save(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function deleteBillingDataAction(input: unknown): Promise<RemoveBillingResult> {
  const parsed = deleteBillingInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('delete_billing_data');
    return { status: 'failed' };
  }
  try {
    return await getBillingService().remove(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

/** Logs only the action name: the rejected input holds a token and fiscal data. */
function warnInvalidInput(action: string): void {
  try {
    getLogger().child({ component: 'billing' }).warn({ action }, 'invalid billing action input');
  } catch {
    // Logging is best effort.
  }
}
