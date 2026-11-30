import { z } from 'zod';
import { cartIdSchema, signinTokenSchema } from '@/modules/cart/application/cart-input';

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

// Magento order item ids are numeric strings or base64 uids.
const orderItemId = z.string().regex(/^[A-Za-z0-9+/=_-]{1,128}$/);

export const confirmReorderInputSchema = z.object({
  token: signinTokenSchema,
  orderNumber: incrementId,
  itemIds: z.array(orderItemId).min(1).max(100).optional(),
});
export const addReorderItemsInputSchema = z.object({
  token: signinTokenSchema,
  orderNumber: incrementId,
  cartId: cartIdSchema.nullable(),
  items: z
    .array(z.object({ id: orderItemId, quantity: z.number().int().positive().max(1_000_000) }))
    .min(1)
    .max(100),
});
