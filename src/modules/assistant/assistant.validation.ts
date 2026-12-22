import { z } from "zod";

const chatHistoryItemSchema = z
  .object({
    role: z.enum(["user", "assistant", "model"]),
    content: z.string().trim().min(1).max(2000).optional(),
    text: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((item) => Boolean(item.content || item.text), {
    message: "Each history item must include text or content",
  });

export const assistantChatSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "Message cannot be empty")
      .max(2000, "Message is too long"),
    history: z.array(chatHistoryItemSchema).max(12).optional().default([]),
  })
  .strict();
