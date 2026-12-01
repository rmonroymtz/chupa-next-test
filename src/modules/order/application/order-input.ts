import { z } from 'zod';
import { signinTokenSchema } from '@/modules/cart/application/cart-input';

/**
 * Validation of what the browser sends to the order Server Actions. They are
 * public endpoints: shape and size are checked before Magento is reached.
 */

/** Magento increment ids are digits (`000000123`), some stores prefix letters or dashes. */
const incrementId = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);

export const listOrdersInputSchema = z.object({
  token: signinTokenSchema,
  currentPage: z.number().int().min(1).max(1000),
});
export const incrementIdInputSchema = z.object({ token: signinTokenSchema, incrementId });
export const fiscalDataInputSchema = z.object({ token: signinTokenSchema });
