import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const createSellerApplicationSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Business name must be at least 2 characters")
    .max(120),
  businessDescription: z
    .string()
    .trim()
    .min(10, "Business description must be at least 10 characters")
    .max(1000),
  nidOrDocument: z
    .string()
    .trim()
    .min(3, "NID or verification document is required")
    .max(500),
});

export const applicationIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listSellerApplicationsQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reviewSellerApplicationSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(500).optional(),
});

export const decisionReasonSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .optional();
