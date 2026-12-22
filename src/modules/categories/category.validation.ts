import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const createCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Category name must be at least 2 characters")
    .max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case")
    .max(120)
    .optional(),
  icon: z.string().trim().max(100).optional(),
  description: z.string().trim().max(500).optional(),
  image: z
    .string()
    .trim()
    .url("Category image must be a valid URL")
    .or(z.literal(""))
    .optional(),
  isActive: z.boolean().optional(),
});

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update the category",
  });

export const categoryIdParamSchema = z.object({
  id: objectIdSchema,
});
