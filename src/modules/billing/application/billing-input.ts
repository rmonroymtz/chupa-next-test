import { z } from 'zod';
import { signinTokenSchema } from '@/modules/cart/application/cart-input';
import { PERSON_TYPES } from '@/modules/billing/domain/billing';
import { RFC_PATTERN } from '@/modules/billing/domain/billing-form';

/**
 * Validation of what the browser sends to the billing Server Actions. They are
 * public endpoints: shape and size are checked before Magento is reached; the
 * SAT validity of the data stays with Magento.
 */

const satCode = z.string().regex(/^[A-Za-z0-9]{1,10}$/);

export const billingDataSchema = z.object({
  rfc: z.string().regex(RFC_PATTERN),
  razonSocial: z.string().trim().min(1).max(255),
  personType: z.enum(PERSON_TYPES),
  regimenFiscal: satCode,
  postcode: z.string().regex(/^\d{5}$/),
  usoCfdi: satCode,
});

export const billingIdInputSchema = z.number().int().positive();

export const listBillingInputSchema = z.object({ token: signinTokenSchema });
/** Catalogs answer guests too (the guest invoice flow reuses them). */
export const catalogsInputSchema = z.object({ token: signinTokenSchema.nullable() });
export const saveBillingInputSchema = z.object({
  token: signinTokenSchema,
  /** Null creates a record; an id updates it. */
  id: billingIdInputSchema.nullable(),
  data: billingDataSchema,
});
export const deleteBillingInputSchema = z.object({
  token: signinTokenSchema,
  id: billingIdInputSchema,
});
