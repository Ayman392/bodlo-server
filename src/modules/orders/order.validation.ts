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

const dateQuerySchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Invalid date format",
  });

export const listOrdersQuerySchema = z
  .object({
    status: z.enum(orderStatusValues).optional(),
    orderStatus: z.enum(orderStatusValues).optional(),
    paymentStatus: z.enum(["unpaid", "paid", "failed", "refunded"]).optional(),
    from: dateQuerySchema.optional(),
    to: dateQuerySchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine(
    (q) => {
      if (!q.from || !q.to) return true;
      const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(q.from)
        ? new Date(`${q.from}T00:00:00.000Z`)
        : new Date(q.from);
      const toDate = /^\d{4}-\d{2}-\d{2}$/.test(q.to)
        ? new Date(`${q.to}T23:59:59.999Z`)
        : new Date(q.to);
      return fromDate.getTime() <= toDate.getTime();
    },
    {
      message: "Start date cannot be after end date",
      path: ["from"],
    }
  );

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
