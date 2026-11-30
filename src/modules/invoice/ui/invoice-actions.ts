'use server';

import {
  orderInputSchema,
  requestInvoiceInputSchema,
  searchSatCodesInputSchema,
  updateSatCodeInputSchema,
} from '@/modules/invoice/application/invoice-input';
import type {
  InvoiceFilesResult,
  LoadRequestResult,
  RequestInvoiceResult,
  SearchSatCodesResult,
  UpdateSatCodeResult,
} from '@/modules/invoice/application/invoice-service';
import { getInvoiceService } from '@/modules/invoice/infrastructure/invoice.composition';
import { getLogger } from '@/shared/observability/logger';

/**
 * Signed-in invoice Server Actions: the only way the browser reaches Magento
 * for the request, processing and ready pages (no `/api/*` route). Tokens,
 * RFCs and order data are never logged. Nothing is cached.
 */

export async function loadInvoiceRequestAction(input: unknown): Promise<LoadRequestResult> {
  const parsed = orderInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('load_invoice_request');
    return { status: 'failed' };
  }
  try {
    return await getInvoiceService().loadRequest(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function invoiceFilesAction(input: unknown): Promise<InvoiceFilesResult> {
  const parsed = orderInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('invoice_files');
    return { status: 'failed' };
  }
  try {
    return await getInvoiceService().invoiceFiles(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function searchSatCodesAction(input: unknown): Promise<SearchSatCodesResult> {
  const parsed = searchSatCodesInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('search_sat_codes');
    return { status: 'failed' };
  }
  try {
    return await getInvoiceService().searchSatCodes(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function updateSatCodeAction(input: unknown): Promise<UpdateSatCodeResult> {
  const parsed = updateSatCodeInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('update_sat_code');
    return { status: 'failed' };
  }
  try {
    return await getInvoiceService().updateSatCode(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

export async function requestInvoiceAction(input: unknown): Promise<RequestInvoiceResult> {
  const parsed = requestInvoiceInputSchema.safeParse(input);
  if (!parsed.success) {
    warnInvalidInput('request_invoice');
    return { status: 'failed' };
  }
  try {
    return await getInvoiceService().requestInvoice(parsed.data);
  } catch {
    return { status: 'failed' };
  }
}

/** Logs only the action name: the rejected input holds a token and fiscal data. */
function warnInvalidInput(action: string): void {
  try {
    getLogger().child({ component: 'invoice' }).warn({ action }, 'invalid invoice action input');
  } catch {
    // Logging is best effort.
  }
}
