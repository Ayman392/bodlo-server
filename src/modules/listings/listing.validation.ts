import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const listingConditionValues = [
  "new",
  "like-new",
  "good",
  "fair",
  "used",
  "refurbished",
] as const;

export const listingStatusValues = [
  "pending",
  "approved",
  "rejected",
  "sold",
  "active",
] as const;

export const listingSortValues = [
  "price_asc",
  "price_desc",
  "newest",
  "oldest",
  "popular",
] as const;

export const adminListingSortValues = [
  "newest",
  "oldest",
  "price_asc",
  "price_desc",
  "views_desc",
  "status",
] as const;

export const listingIdParamSchema = z.object({
  id: objectIdSchema,
});

export const createListingSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(150),
    description: z
      .string()
      .trim()
      .min(10, "Description must be at least 10 characters")
      .max(5000),
    images: z
      .array(z.string().trim().url("Each image must be a valid URL"))
      .min(1, "At least one listing image URL is required")
      .max(10),
    price: z.coerce.number().positive("Price must be greater than 0"),
    categoryId: objectIdSchema.optional(),
    category: objectIdSchema.optional(),
    condition: z.enum(listingConditionValues),
    location: z
      .string()
      .trim()
      .min(2, "Location must be at least 2 characters")
      .max(150),
    specifications: z
      .record(z.string().trim().min(1), z.string().trim())
      .optional(),
    isNegotiable: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.categoryId || data.category), {
    message: "Category ID is required",
    path: ["categoryId"],
  });

export const updateListingSchema = z
  .object({
    title: z.string().trim().min(3).max(150).optional(),
    description: z.string().trim().min(10).max(5000).optional(),
    images: z
      .array(z.string().trim().url("Each image must be a valid URL"))
      .min(1)
      .max(10)
      .optional(),
    price: z.coerce.number().positive("Price must be greater than 0").optional(),
    categoryId: objectIdSchema.optional(),
    category: objectIdSchema.optional(),
    condition: z.enum(listingConditionValues).optional(),
    location: z.string().trim().min(2).max(150).optional(),
    specifications: z
      .record(z.string().trim().min(1), z.string().trim())
      .optional(),
    isNegotiable: z.boolean().optional(),
    status: z.enum(["active", "sold"]).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update the listing",
  });

export const listListingsQuerySchema = z
  .object({
    search: z.string().trim().optional(),
    category: z.string().trim().optional(),
    condition: z.string().trim().optional(),
    location: z.string().trim().optional(),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    featured: z.enum(["true", "false"]).optional(),
    sort: z.enum(listingSortValues).default("newest"),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
    sellerId: objectIdSchema.optional(),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    {
      message: "minPrice cannot be greater than maxPrice",
      path: ["minPrice"],
    }
  );

export const adminListListingsQuerySchema = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  status: z.enum(listingStatusValues).optional(),
  featured: z.enum(["true", "false"]).optional(),
  sort: z.enum(adminListingSortValues).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const moderateListingSchema = z
  .object({
    status: z.enum(["approved", "rejected", "pending"]).optional(),
    isFeatured: z.boolean().optional(),
    adminNote: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.isFeatured !== undefined,
    { message: "Provide status or isFeatured to moderate this listing" }
  );

export const listingReasonSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .optional();

export const featureListingSchema = z
  .object({
    isFeatured: z.boolean().optional(),
  })
  .optional();
