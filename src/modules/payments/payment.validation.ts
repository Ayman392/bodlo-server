import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const createCheckoutSessionSchema = z.object({
  orderId: objectIdSchema,
});

export const initSSLCommerzPaymentSchema = z.object({
  orderId: objectIdSchema,
});

export const verifyPaymentSessionSchema = z.object({
  sessionId: z.string().trim().min(5, "Valid Stripe sessionId is required"),
});

export const paymentIdParamSchema = z.object({
  id: z.string().trim().min(3, "Valid payment ID or transaction ID is required"),
});

export const listPaymentsQuerySchema = z.object({
  status: z
    .enum([
      "pending",
      "paid",
      "succeeded",
      "failed",
      "cancelled",
      "refund_required",
      "refunded",
    ])
    .optional(),
  method: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
