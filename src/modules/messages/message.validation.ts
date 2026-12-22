import { z } from "zod";
import { objectIdSchema } from "../../middlewares/validateRequest.js";

export const chatHistoryParamsSchema = z.object({
  listingId: objectIdSchema,
  otherUserId: objectIdSchema,
});

export const conversationIdParamSchema = z.object({
  conversationId: z
    .string()
    .trim()
    .min(10, "Valid conversationId is required"),
});

export const sendMessageSchema = z
  .object({
    listingId: objectIdSchema,
    receiverId: objectIdSchema,
    text: z
      .string()
      .trim()
      .min(1, "Message text cannot be empty")
      .max(2000, "Message text cannot exceed 2000 characters"),
  })
  .strict();

export const chatHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
