import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const adminUserIdParamSchema = z.object({
  id: objectIdSchema,
});

export const adminSellerIdParamSchema = z.object({
  id: objectIdSchema,
});

export const adminReviewIdParamSchema = z.object({
  id: objectIdSchema,
});

export const adminListUsersQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z.enum(["all", "active", "banned"]).optional(),
  role: z.enum(["admin", "user", "seller"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const adminListSellersQuerySchema = z.object({
  search: z.string().trim().optional(),
  sellerStatus: z
    .enum(["all", "pending", "approved", "rejected"])
    .optional(),
  status: z.enum(["all", "active", "banned"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const adminSellerDetailsQuerySchema = z.object({
  listingsLimit: z.coerce.number().int().min(1).max(100).default(50),
  salesLimit: z.coerce.number().int().min(1).max(100).default(50),
});

export const adminBanUserBodySchema = z
  .object({
    isBanned: z.boolean().optional(),
  })
  .optional();

export const adminPromoteUserBodySchema = z
  .object({
    businessName: z.string().trim().min(2).max(120).optional(),
    businessDescription: z.string().trim().max(1000).optional(),
  })
  .optional();

export const adminListTransactionsQuerySchema = z.object({
  status: z
    .enum([
      "all",
      "paid",
      "succeeded",
      "pending",
      "failed",
      "cancelled",
      "refund_required",
      "refunded",
    ])
    .optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const adminListReviewsQuerySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
