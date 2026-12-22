import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

const orderStatusValues = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;

export const orderIdParamSchema = z.object({
  id: objectIdSchema,
});

export const createOrderSchema = z
  .object({
    listingId: objectIdSchema,
    shippingAddress: z.string().trim().max(500).optional(),
    deliveryAddress: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) =>
      (data.shippingAddress || data.deliveryAddress || "").trim().length >= 5,
    {
      message: "Delivery/shipping address must be at least 5 characters",
      path: ["deliveryAddress"],
    }
  );

export const listOrdersQuerySchema = z.object({
  status: z.enum(orderStatusValues).optional(),
  orderStatus: z.enum(orderStatusValues).optional(),
  paymentStatus: z.enum(["unpaid", "paid", "failed", "refunded"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminOrderStatusSchema = z.object({
  status: z.enum(["cancelled", "refunded"]),
  reason: z.string().trim().max(500).optional(),
});

export const updateOrderStatusSchema = z
  .object({
    status: z
      .enum(["confirmed", "shipped", "delivered", "cancelled", "refunded"])
      .optional(),
    orderStatus: z
      .enum(["confirmed", "shipped", "delivered", "cancelled", "refunded"])
      .optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((data) => Boolean(data.status || data.orderStatus), {
    message: "Provide status or orderStatus to update",
    path: ["orderStatus"],
  });
