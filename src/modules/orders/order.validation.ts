import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const orderIdParamSchema = z.object({
  id: objectIdSchema,
});

export const createOrderSchema = z
  .object({
    listingId: objectIdSchema,
    shippingAddress: z
      .string()
      .trim()
      .min(5, "Shipping address must be at least 5 characters")
      .max(500),
  })
  .strict();

export const listOrdersQuerySchema = z.object({
  status: z
    .enum([
      "pending",
      "confirmed",
      "shipped",
      "delivered",
      "cancelled",
      "refunded",
    ])
    .optional(),
  paymentStatus: z.enum(["unpaid", "paid", "failed", "refunded"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminOrderStatusSchema = z.object({
  status: z.enum(["cancelled", "refunded"]),
  reason: z.string().trim().max(500).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(["shipped", "delivered", "cancelled", "refunded"]),
  reason: z.string().trim().max(500).optional(),
});
