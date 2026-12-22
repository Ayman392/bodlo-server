import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const createReviewSchema = z
  .object({
    orderId: objectIdSchema,
    rating: z.coerce
      .number()
      .int("Rating must be a whole number")
      .min(1, "Rating must be between 1 and 5")
      .max(5, "Rating must be between 1 and 5"),
    comment: z
      .string()
      .trim()
      .min(3, "Review comment must be at least 3 characters")
      .max(1000),
  })
  .strict();

export const sellerIdParamSchema = z.object({
  sellerId: objectIdSchema,
});

export const listingIdParamSchema = z.object({
  listingId: objectIdSchema,
});

export const reviewIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listReviewsQuerySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  sellerId: objectIdSchema.optional(),
  scope: z.enum(["written", "received"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
