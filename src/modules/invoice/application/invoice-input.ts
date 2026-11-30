import { z } from 'zod';
import { signinTokenSchema } from '@/modules/cart/application/cart-input';
import { RFC_PATTERN } from '@/modules/billing/domain/billing-form';
import {
  EMAIL_MAX_LENGTH,
  GUEST_ORDER_NUMBER_PATTERN,
} from '@/modules/invoice/domain/guest-invoice';
import { MIN_SAT_QUERY_LENGTH, PAYMENT_METHOD_CODES } from '@/modules/invoice/domain/invoice';
import { validateEmail } from '@/modules/customer/domain/auth-forms';

/**
 * Validation of what the browser sends to the invoice Server Actions. They are
 * public endpoints: shape and size are checked before Magento is reached.
 */

/** Magento increment ids are digits (`000000123`), some stores prefix letters or dashes. */
const incrementId = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
const satCatalogCode = z.string().regex(/^[A-Za-z0-9]{1,10}$/);
const sku = z.string().trim().min(1).max(128);

export const orderInputSchema = z.object({ token: signinTokenSchema, incrementId });

export const searchSatCodesInputSchema = z.object({
  token: signinTokenSchema,
  query: z.string().trim().min(MIN_SAT_QUERY_LENGTH).max(100),
});

export const updateSatCodeInputSchema = z.object({
  token: signinTokenSchema,
  incrementId,
  sku,
  /** SAT product codes are 8 digits; letters allowed in case Magento keeps other keys. */
  code: z.string().regex(/^[A-Za-z0-9]{1,16}$/),
});

export const requestInvoiceInputSchema = z.object({
  token: signinTokenSchema,
  incrementId,
  billingDataId: z.number().int().positive(),
  regimenFiscal: satCatalogCode,
  usoCfdi: satCatalogCode,
  formaPago: z.enum(PAYMENT_METHOD_CODES),
});

/*
 * Guest `/facturacion` (no token): the order number and the email are the
 * proof of access Magento checks, so both are re-validated on every call.
 */

const satProductCode = z.string().regex(/^[A-Za-z0-9]{1,16}$/);
const postcode = z.string().regex(/^\d{5}$/);
const fiscalName = z.string().trim().min(1).max(255);

export const guestOrderKeySchema = z.object({
  orderNumber: z.string().trim().regex(GUEST_ORDER_NUMBER_PATTERN),
  email: z.string().trim().max(EMAIL_MAX_LENGTH).refine(validateEmail),
});

export const guestFiscalInputSchema = guestOrderKeySchema.extend({
  rfc: z.string().regex(RFC_PATTERN),
  name: fiscalName,
  postcode,
  regimenFiscal: satCatalogCode,
  usoCfdi: satCatalogCode,
});

export const guestSatCodeInputSchema = guestOrderKeySchema.extend({ sku, code: satProductCode });

export const guestRequestInputSchema = guestOrderKeySchema.extend({
  rfc: z.string().regex(RFC_PATTERN),
  razonSocial: fiscalName,
  postcode,
  regimenFiscal: satCatalogCode,
  usoCfdi: satCatalogCode,
  formaPago: z.enum(PAYMENT_METHOD_CODES),
});

export const guestSatSearchInputSchema = z.object({
  query: z.string().trim().min(MIN_SAT_QUERY_LENGTH).max(100),
});
