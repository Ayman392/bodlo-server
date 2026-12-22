import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
    profileImage: z.string().trim().url("Profile image must be a valid URL").or(z.literal("")).optional(),
    image: z.string().trim().url("Image must be a valid URL").or(z.literal("")).optional(),
    phone: z.string().trim().max(30).optional(),
    location: z.string().trim().max(200).optional(),
    address: z.string().trim().max(300).optional(),
    businessName: z.string().trim().max(120).optional(),
    businessDescription: z.string().trim().max(1000).optional(),
  })
  .strict();

export const listingIdParamSchema = z.object({
  listingId: objectIdSchema,
});

export const userIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listUsersQuerySchema = z.object({
  search: z.string().trim().optional(),
  role: z.enum(["admin", "user", "seller"]).optional(),
  sellerStatus: z.enum(["pending", "approved", "rejected"]).optional(),
  isBanned: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const banUserSchema = z
  .object({
    isBanned: z.boolean().optional(),
  })
  .optional();

export const promoteUserSchema = z
  .object({
    businessName: z.string().trim().min(2).max(120).optional(),
    businessDescription: z.string().trim().max(1000).optional(),
  })
  .optional();

export const updateUserRoleSchema = z
  .object({
    role: z.enum(["admin", "user", "seller"]).optional(),
    isVerified: z.boolean().optional(),
  })
  .refine(
    (data) => data.role !== undefined || data.isVerified !== undefined,
    { message: "Provide at least role or isVerified to update" }
  );
