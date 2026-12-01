import { z } from 'zod';
import { signinTokenSchema } from '@/modules/cart/application/cart-input';
import { MIN_SAT_QUERY_LENGTH, PAYMENT_METHOD_CODES } from '@/modules/invoice/domain/invoice';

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
