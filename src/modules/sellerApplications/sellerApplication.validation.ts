import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const createSellerApplicationSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(2, "Business name must be at least 2 characters")
      .max(120),
    businessDescription: z.string().trim().max(1000).optional(),
    reason: z.string().trim().max(1000).optional(),
    nidOrDocument: z.string().trim().max(500).optional(),
    nidNumber: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    address: z.string().trim().max(300).optional(),
  })
  .refine(
    (data) => Boolean((data.nidOrDocument || data.nidNumber || "").trim().length >= 3),
    {
      message: "NID or verification document is required",
      path: ["nidNumber"],
    }
  )
  .refine(
    (data) =>
      Boolean((data.businessDescription || data.reason || "").trim().length >= 10),
    {
      message: "Please provide at least 10 characters describing your business or reason",
      path: ["reason"],
    }
  );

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
  adminNote: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const decisionReasonSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .optional();
