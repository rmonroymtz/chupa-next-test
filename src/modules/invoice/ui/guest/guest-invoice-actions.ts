'use server';

import {
  guestFiscalInputSchema,
  guestOrderKeySchema,
  guestRequestInputSchema,
  guestSatCodeInputSchema,
  guestSatSearchInputSchema,
} from '@/modules/invoice/application/invoice-input';
import type {
  GuestFiscalResult,
  GuestInvoiceRequestResult,
  GuestIssuerResult,
  GuestLookupResult,
  GuestSatCodeResult,
  GuestSatSearchResult,
} from '@/modules/invoice/application/guest-invoice-service';
import { getGuestInvoiceService } from '@/modules/invoice/infrastructure/invoice.composition';
import { getLogger } from '@/shared/observability/logger';

/**
 * Guest `/facturacion` Server Actions: public endpoints without a token. The
 * order number and the email are validated on every call and re-sent by the
 * server to Magento, which is what checks them. Emails, RFCs and order data
 * are never logged. Nothing is cached.
 */

const FAILED = { status: 'failed' } as const;

export async function lookupGuestOrderAction(input: unknown): Promise<GuestLookupResult> {
  const parsed = guestOrderKeySchema.safeParse(input);
  if (!parsed.success) return invalidInput('lookup_guest_order');
  try {
    return await getGuestInvoiceService().lookup(parsed.data);
  } catch {
    return FAILED;
  }
}

export async function validateGuestFiscalDataAction(input: unknown): Promise<GuestFiscalResult> {
  const parsed = guestFiscalInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput('validate_guest_fiscal_data');
  try {
    return await getGuestInvoiceService().validateFiscalData(parsed.data);
  } catch {
    return FAILED;
  }
}

export async function updateGuestSatCodeAction(input: unknown): Promise<GuestSatCodeResult> {
  const parsed = guestSatCodeInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput('update_guest_sat_code');
  try {
    return await getGuestInvoiceService().updateSatCode(parsed.data);
  } catch {
    return FAILED;
  }
}

export async function requestGuestInvoiceAction(
  input: unknown,
): Promise<GuestInvoiceRequestResult> {
  const parsed = guestRequestInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput('request_guest_invoice');
  try {
    return await getGuestInvoiceService().requestInvoice(parsed.data);
  } catch {
    return FAILED;
  }
}

export async function guestInvoiceIssuerAction(): Promise<GuestIssuerResult> {
  try {
    return await getGuestInvoiceService().issuer();
  } catch {
    return FAILED;
  }
}

export async function searchGuestSatCodesAction(input: unknown): Promise<GuestSatSearchResult> {
  const parsed = guestSatSearchInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput('search_guest_sat_codes');
  try {
    return await getGuestInvoiceService().searchSatCodes(parsed.data);
  } catch {
    return FAILED;
  }
}

/** Logs only the action name: the rejected input holds an email and fiscal data. */
function invalidInput(action: string): typeof FAILED {
  try {
    getLogger()
      .child({ component: 'guest-invoice' })
      .warn({ action }, 'invalid guest invoice input');
  } catch {
    // Logging is best effort.
  }
  return FAILED;
}
